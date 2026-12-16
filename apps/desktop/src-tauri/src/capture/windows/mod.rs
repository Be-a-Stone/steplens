//! Windows 采集后端。
//!
//! 只做平台相关的事，产出的数据接入共享事件管线（`super::handle_event`）：
//!   - 全局事件：`SetWindowsHookEx` 的 `WH_MOUSE_LL` / `WH_KEYBOARD_LL`
//!   - 控件信息：UI Automation `ElementFromPoint`
//!   - 截帧：GDI `BitBlt` 抓取点击所在显示器一帧
//!
//! 坐标约定：进程设为 Per-Monitor V2 DPI 感知，钩子坐标、UIA 外框、
//! 显示器边界均为**物理像素**的虚拟屏坐标（左上原点、允许负值），与核心一致。

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

use windows::core::{BOOL, BSTR, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    GetMonitorInfoW, MonitorFromPoint, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, HDC,
    HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};
use windows::Win32::UI::HiDpi::{
    GetDpiForMonitor, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    MDT_EFFECTIVE_DPI,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetDoubleClickTime};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, FindWindowW, GetAncestor, GetClassNameW, GetCursorPos,
    GetForegroundWindow, GetMessageW, GetSystemMetrics, GetWindowRect, GetWindowTextLengthW,
    GetWindowTextW, GetWindowThreadProcessId, IsWindow, IsWindowVisible, PostThreadMessageW,
    SetWindowDisplayAffinity, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
    WindowFromPoint, GA_ROOT, HHOOK, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, SM_CXDOUBLECLK,
    SM_CYDOUBLECLK, WDA_EXCLUDEFROMCAPTURE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN,
    WM_LBUTTONDOWN, WM_MOUSEWHEEL, WM_QUIT, WM_RBUTTONDOWN, WM_SYSKEYDOWN,
};

use steplens_core::Rect;

use crate::state::AppState;
use super::{HelperEvent, HelperRect, HelperScreen, HelperTarget};

// ---------------------------------------------------------------------------
// 全局状态
// ---------------------------------------------------------------------------

struct Backend {
    app: AppHandle,
    project_id: String,
    shots_dir: PathBuf,
    running: Arc<AtomicBool>,
    hook_thread: Arc<AtomicU32>,
}

static BACKEND: Mutex<Option<Backend>> = Mutex::new(None);
static HOOKS: Mutex<Vec<isize>> = Mutex::new(Vec::new());
static FRAME_COUNTER: AtomicU64 = AtomicU64::new(0);
/// 双击判定：上次点击的 (time, x, y, 连击计数)。
static LAST_CLICK: Mutex<(u32, i32, i32, u32)> = Mutex::new((0, 0, 0, 0));
/// 滚轮去抖：一次滚动手势会产生大量高频 wheel 消息，窗口内的直接丢弃，
/// 避免为每个消息都做一次截图与步骤写入。
const WHEEL_COALESCE_MS: u32 = 700;
static LAST_WHEEL_MS: AtomicU32 = AtomicU32::new(0);
/// 屏幕标注期间暂停录制钩子事件。
static INPUT_SUPPRESSED: AtomicBool = AtomicBool::new(false);
/// 录制暂停期间忽略钩子事件。
static RECORDING_PAUSED: AtomicBool = AtomicBool::new(false);

pub fn set_input_suppressed(suppressed: bool) {
    INPUT_SUPPRESSED.store(suppressed, Ordering::SeqCst);
}

pub fn set_paused(paused: bool) {
    RECORDING_PAUSED.store(paused, Ordering::SeqCst);
}

// ---------------------------------------------------------------------------
// 平台接口
// ---------------------------------------------------------------------------

/// Windows 没有外部助手，采集后端始终就绪。
pub fn helper_path(_app: &AppHandle) -> Option<PathBuf> {
    None
}

pub fn backend_available(_app: &AppHandle) -> bool {
    true
}

/// Windows 没有 macOS 式的 TCC，三权限视为已授权。
pub fn permission_status() -> (bool, bool, bool) {
    (true, true, true)
}

pub fn request_permissions() {}

/// 把指定标题的窗口排除出屏幕捕获与截图（Windows 10 2004+）。
pub fn exclude_overlay_from_capture(title: &str) {
    let wide: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        if let Ok(hwnd) = FindWindowW(PCWSTR::null(), PCWSTR(wide.as_ptr())) {
            let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
        }
    }
}

/// 某点是否落在本进程的窗口上（用于跳过对自身悬浮窗/主窗的录制）。
unsafe fn is_self_point(pt: POINT) -> bool {
    let hwnd = WindowFromPoint(pt);
    if hwnd.is_invalid() {
        return false;
    }
    let mut pid: u32 = 0;
    let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
    pid == GetCurrentProcessId()
}

/// 进程级 DPI 感知：必须在创建任何窗口之前调用。非 Windows 目标为空操作。
pub fn init_process() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

// ---------------------------------------------------------------------------
// 启动 / 停止
// ---------------------------------------------------------------------------

pub fn start(app: AppHandle, project_id: String) -> Result<(), String> {
    RECORDING_PAUSED.store(false, Ordering::SeqCst);
    let shots_dir = {
        let state = app.state::<AppState>();
        state.store.shots_dir(&project_id).map_err(|e| e.to_string())?
    };
    std::fs::create_dir_all(&shots_dir).map_err(|e| e.to_string())?;

    let running = Arc::new(AtomicBool::new(true));
    let hook_thread = Arc::new(AtomicU32::new(0));

    {
        let state = app.state::<AppState>();
        let mut session = state.session.lock().unwrap();
        session.reader_alive.store(true, Ordering::SeqCst);
        session.project_id = project_id.clone();
    }

    // 先登记显示器信息，让文档拿到 screens（后续坐标换算依赖它）。
    let screens = monitors()
        .into_iter()
        .enumerate()
        .map(|(i, m)| HelperScreen {
            index: i as u32,
            scale: m.scale,
            x: m.x as f64,
            y: m.y as f64,
            w: m.w as f64,
            h: m.h as f64,
        })
        .collect();
    super::handle_event(
        &app,
        &project_id,
        HelperEvent::Started { ax_trusted: true, screen_trusted: true, screens },
    );

    *BACKEND.lock().unwrap() = Some(Backend {
        app: app.clone(),
        project_id,
        shots_dir,
        running: running.clone(),
        hook_thread: hook_thread.clone(),
    });

    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let tid = GetCurrentThreadId();
        hook_thread.store(tid, Ordering::SeqCst);

        let hinst = GetModuleHandleW(None).map(|h| HINSTANCE(h.0)).unwrap_or_default();
        let mut hooks = Vec::new();
        if let Ok(h) = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), Some(hinst), 0) {
            hooks.push(h.0 as isize);
        }
        if let Ok(h) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), Some(hinst), 0) {
            hooks.push(h.0 as isize);
        }
        *HOOKS.lock().unwrap() = hooks;

        // 低级钩子需要消息循环才能持续收到回调。
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        for p in HOOKS.lock().unwrap().drain(..) {
            let _ = UnhookWindowsHookEx(HHOOK(p as *mut _));
        }
    });

    Ok(())
}

pub fn stop(app: &AppHandle) {
    let tid = {
        let mut guard = BACKEND.lock().unwrap();
        match guard.take() {
            Some(b) => {
                b.running.store(false, Ordering::SeqCst);
                b.hook_thread.load(Ordering::SeqCst)
            }
            None => 0,
        }
    };
    if tid != 0 {
        unsafe {
            let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
    let state = app.state::<AppState>();
    state.session.lock().unwrap().reader_alive.store(false, Ordering::SeqCst);
}

// ---------------------------------------------------------------------------
// 钩子回调
// ---------------------------------------------------------------------------

unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if INPUT_SUPPRESSED.load(Ordering::SeqCst) || RECORDING_PAUSED.load(Ordering::SeqCst) {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let msg = wparam.0 as u32;
    match msg {
        WM_LBUTTONDOWN | WM_RBUTTONDOWN => handle_click(msg, lparam),
        WM_MOUSEWHEEL => handle_scroll(lparam),
        _ => {}
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if INPUT_SUPPRESSED.load(Ordering::SeqCst) || RECORDING_PAUSED.load(Ordering::SeqCst) {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let msg = wparam.0 as u32;
    if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
        let info = *(lparam.0 as *const KBDLLHOOKSTRUCT);
        handle_key(info.vkCode as u16);
    }
    CallNextHookEx(None, code, wparam, lparam)
}

fn backend_snapshot() -> Option<(AppHandle, String, PathBuf)> {
    BACKEND
        .lock()
        .unwrap()
        .as_ref()
        .map(|b| (b.app.clone(), b.project_id.clone(), b.shots_dir.clone()))
}

unsafe fn handle_click(msg: u32, lparam: LPARAM) {
    let info = *(lparam.0 as *const MSLLHOOKSTRUCT);
    let pt = info.pt;
    if is_self_point(pt) {
        return;
    }

    let kind = if msg == WM_RBUTTONDOWN {
        "right"
    } else {
        // 双击判定：时间 + 距离都在系统阈值内则累加。
        let mut last = LAST_CLICK.lock().unwrap();
        let (lt, lx, ly, count) = *last;
        let dbl_ms = GetDoubleClickTime();
        let dx = (pt.x - lx).abs();
        let dy = (pt.y - ly).abs();
        let near = dx <= GetSystemMetrics(SM_CXDOUBLECLK) / 2
            && dy <= GetSystemMetrics(SM_CYDOUBLECLK) / 2;
        let within = info.time >= lt && info.time - lt <= dbl_ms;
        let n = if within && near { count + 1 } else { 1 };
        *last = (info.time, pt.x, pt.y, n);
        if n >= 2 {
            "double"
        } else {
            "click"
        }
    };

    let Some((app, project_id, shots_dir)) = backend_snapshot() else {
        return;
    };

    // UIA 查询必须在当前钩子线程（已初始化 COM）同步完成，避免菜单等已消失。
    let target = uia_target(pt);
    let redact: Vec<HelperRect> = target
        .as_ref()
        .filter(|t| t.secure)
        .and_then(|t| t.bounds)
        .map(|r| vec![rect_to_helper(r)])
        .unwrap_or_default();

    let x = pt.x;
    let y = pt.y;
    std::thread::spawn(move || {
        let shot = capture_at(&shots_dir, x, y);
        let (frame, frame_bounds, screen_index, scale) = match shot {
            Some(s) => (Some(s.file), Some(rect_to_helper(s.frame)), s.index, s.scale),
            None => (None, None, 0u32, 1.0),
        };
        let ev = HelperEvent::Click {
            kind: kind.to_string(),
            x: x as f64,
            y: y as f64,
            t: now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
            target: target.map(|t| HelperTarget {
                role: t.role,
                name: t.name,
                description: t.description,
                path: t.path,
                bounds: t.bounds.map(rect_to_helper),
            }),
            redact,
        };
        super::handle_event(&app, &project_id, ev);
    });
}

unsafe fn handle_scroll(lparam: LPARAM) {
    let info = *(lparam.0 as *const MSLLHOOKSTRUCT);
    let pt = info.pt;
    if is_self_point(pt) {
        return;
    }
    // 滚轮去抖：合并窗口内的后续 wheel 消息直接跳过。
    let now = info.time;
    if now.wrapping_sub(LAST_WHEEL_MS.load(Ordering::Relaxed)) < WHEEL_COALESCE_MS {
        return;
    }
    LAST_WHEEL_MS.store(now, Ordering::Relaxed);
    let Some((app, project_id, shots_dir)) = backend_snapshot() else {
        return;
    };
    let x = pt.x;
    let y = pt.y;
    std::thread::spawn(move || {
        let shot = capture_at(&shots_dir, x, y);
        let (frame, frame_bounds, screen_index, scale) = match shot {
            Some(s) => (Some(s.file), Some(rect_to_helper(s.frame)), s.index, s.scale),
            None => (None, None, 0u32, 1.0),
        };
        let ev = HelperEvent::Scroll {
            x: x as f64,
            y: y as f64,
            t: now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
        };
        super::handle_event(&app, &project_id, ev);
    });
}

unsafe fn handle_key(vk: u16) {
    let Some(combo) = build_combo(vk) else {
        return;
    };
    let Some((app, project_id, shots_dir)) = backend_snapshot() else {
        return;
    };
    let mut pt = POINT::default();
    let _ = GetCursorPos(&mut pt);
    if is_self_point(pt) {
        return;
    }
    let (x, y) = (pt.x, pt.y);
    std::thread::spawn(move || {
        let shot = capture_at(&shots_dir, x, y);
        let (frame, frame_bounds, screen_index, scale) = match shot {
            Some(s) => (Some(s.file), Some(rect_to_helper(s.frame)), s.index, s.scale),
            None => (None, None, 0u32, 1.0),
        };
        let ev = HelperEvent::Key {
            combo,
            t: now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
        };
        super::handle_event(&app, &project_id, ev);
    });
}

/// 读取当前修饰键状态并拼出 `Ctrl+Shift+S`；没有修饰键则返回 None。
unsafe fn build_combo(vk: u16) -> Option<String> {
    let down = |k: i32| (GetAsyncKeyState(k) as u16 & 0x8000) != 0;
    let ctrl = down(0x11);
    let alt = down(0x12);
    let shift = down(0x10);
    let win = down(0x5B) || down(0x5C);
    if !(ctrl || alt || shift || win) {
        return None;
    }
    let key = key_name(vk)?;
    let mut parts: Vec<&str> = Vec::new();
    if ctrl {
        parts.push("Ctrl");
    }
    if alt {
        parts.push("Alt");
    }
    if shift {
        parts.push("Shift");
    }
    if win {
        parts.push("Win");
    }
    parts.push(&key);
    Some(parts.join("+"))
}

fn key_name(vk: u16) -> Option<String> {
    match vk {
        0x30..=0x39 => Some(((vk - 0x30) as u8 + b'0') as char).map(|c| c.to_string()),
        0x41..=0x5A => Some(((vk - 0x41) as u8 + b'A') as char).map(|c| c.to_string()),
        0x70..=0x87 => Some(format!("F{}", vk - 0x70 + 1)),
        0x20 => Some("Space".into()),
        0x09 => Some("Tab".into()),
        0x0D => Some("Enter".into()),
        0x1B => Some("Esc".into()),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// UI Automation
// ---------------------------------------------------------------------------

struct UiaTarget {
    role: String,
    name: String,
    description: String,
    path: String,
    bounds: Option<Rect>,
    secure: bool,
}

thread_local! {
    static UIA: std::cell::RefCell<Option<IUIAutomation>> = const { std::cell::RefCell::new(None) };
}

unsafe fn uia_target(pt: POINT) -> Option<UiaTarget> {
    UIA.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            let auto: IUIAutomation =
                CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            *slot = Some(auto);
        }
        let auto = slot.as_ref()?;

        let el = auto.ElementFromPoint(pt).ok()?;
        let name = el.CurrentName().ok().map(bstr_to_string).unwrap_or_default();
        let ctype = el.CurrentControlType().ok().map(|c| c.0).unwrap_or(0);
        let bounds = el
            .CurrentBoundingRectangle()
            .ok()
            .map(|r| Rect::new(r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64));
        let secure = el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false);

        let role = format!("UIA:{ctype}");
        let path = if name.is_empty() { role.clone() } else { name.clone() };
        Some(UiaTarget { role, name, description: String::new(), path, bounds, secure })
    })
}

fn bstr_to_string(b: BSTR) -> String {
    b.to_string()
}

fn rect_to_helper(r: Rect) -> HelperRect {
    HelperRect { x: r.x, y: r.y, w: r.w, h: r.h }
}

// ---------------------------------------------------------------------------
// 显示器与截屏
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct MonInfo {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    scale: f64,
}

unsafe extern "system" fn enum_monitor_cb(
    hmon: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let out = &mut *(lparam.0 as *mut Vec<MonInfo>);
    let mut mi: MONITORINFO = std::mem::zeroed();
    mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
    if GetMonitorInfoW(hmon, &mut mi).as_bool() {
        let mut dx: u32 = 96;
        let mut dy: u32 = 96;
        let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
        let r = mi.rcMonitor;
        out.push(MonInfo {
            x: r.left,
            y: r.top,
            w: r.right - r.left,
            h: r.bottom - r.top,
            scale: dx as f64 / 96.0,
        });
    }
    BOOL(1)
}

fn monitors() -> Vec<MonInfo> {
    let mut out: Vec<MonInfo> = Vec::new();
    unsafe {
        let _ = windows::Win32::Graphics::Gdi::EnumDisplayMonitors(
            None,
            None,
            Some(enum_monitor_cb),
            LPARAM(&mut out as *mut _ as isize),
        );
    }
    out
}

struct Shot {
    file: String,
    frame: Rect,
    index: u32,
    scale: f64,
}

/// 从屏幕坐标区域抓取一帧并保存为 PNG（BGRA -> RGBA）。
fn save_capture_region(dir: &Path, src_x: i32, src_y: i32, w: i32, h: i32) -> Option<String> {
    if w <= 0 || h <= 0 {
        return None;
    }
    unsafe {
        let screen: HDC = GetDC(None);
        if screen.is_invalid() {
            return None;
        }
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp.into());
        let blt = BitBlt(mem, 0, 0, w, h, Some(screen), src_x, src_y, SRCCOPY).is_ok();

        let mut bi: BITMAPINFO = std::mem::zeroed();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = w;
        bi.bmiHeader.biHeight = -h; // 负高度 = 自上而下
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = 0; // BI_RGB

        let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
        let got = GetDIBits(
            mem,
            bmp,
            0,
            h as u32,
            Some(buf.as_mut_ptr() as *mut _),
            &mut bi,
            windows::Win32::Graphics::Gdi::DIB_RGB_COLORS,
        );

        SelectObject(mem, old);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);

        if !blt || got == 0 {
            return None;
        }

        // BGRA -> RGBA
        for px in buf.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        let img = image::RgbaImage::from_raw(w as u32, h as u32, buf)?;
        let n = FRAME_COUNTER.fetch_add(1, Ordering::SeqCst) + 1;
        let file = format!("s-{}-{}.png", now_ms(), n);
        img.save(dir.join(&file)).ok()?;
        Some(file)
    }
}

fn capture_at(dir: &Path, px: i32, py: i32) -> Option<Shot> {
    let mons = monitors();
    let idx = mons
        .iter()
        .position(|m| px >= m.x && px < m.x + m.w && py >= m.y && py < m.y + m.h)
        .unwrap_or(0);
    let m = *mons.get(idx)?;
    if m.w <= 0 || m.h <= 0 {
        return None;
    }
    // 用 MonitorFromPoint 确认物理边界；枚举值一般已足够，这里仅作兜底。
    unsafe {
        let hmon = MonitorFromPoint(POINT { x: px, y: py }, MONITOR_DEFAULTTONEAREST);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        let _ = GetMonitorInfoW(hmon, &mut mi);
    }
    let file = save_capture_region(dir, m.x, m.y, m.w, m.h)?;
    Some(Shot {
        file,
        frame: Rect::new(m.x as f64, m.y as f64, m.w as f64, m.h as f64),
        index: idx as u32,
        scale: m.scale,
    })
}

// ---------------------------------------------------------------------------

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enumerates_monitors() {
        let mons = monitors();
        assert!(!mons.is_empty(), "至少应枚举到一个显示器");
        assert!(mons.iter().all(|m| m.w > 0 && m.h > 0), "显示器尺寸应为正");
    }

    #[test]
    fn captures_a_real_frame() {
        // 抓主屏一帧并确认落盘为有效 PNG（真实走 GDI + image 编码路径）。
        let mons = monitors();
        let m = mons[0];
        let dir = std::env::temp_dir().join("steplens-capture-test");
        std::fs::create_dir_all(&dir).unwrap();
        let shot = capture_at(&dir, m.x + m.w / 2, m.y + m.h / 2).expect("应能截取一帧");
        let path = dir.join(&shot.file);
        let meta = std::fs::metadata(&path).expect("截图文件应存在");
        assert!(meta.len() > 1000, "PNG 体积异常：{}", meta.len());
        assert!(shot.frame.w > 0.0 && shot.frame.h > 0.0);
        let _ = std::fs::remove_file(path);
    }
}

/// AI 自动生成用：截取指定点所在显示器的一帧（未指定点则取当前光标）。
pub fn capture_for_automation(
    dir: &Path,
    point: Option<(i32, i32)>,
) -> Option<(String, Rect, u32, f64)> {
    let (x, y) = match point {
        Some(p) => p,
        None => {
            let mut p = POINT::default();
            unsafe {
                let _ = GetCursorPos(&mut p);
            }
            (p.x, p.y)
        }
    };
    capture_at(dir, x, y).map(|s| (s.file, s.frame, s.index, s.scale))
}

// ---------------------------------------------------------------------------
// 智能窗口识别与窗口级截图
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct WinMeta {
    hwnd: isize,
    title: String,
    app_name: String,
    rect: Rect,
    class: String,
}

fn is_desktop_class(class_lower: &str) -> bool {
    matches!(
        class_lower,
        "progman" | "workerw" | "shell_traywnd" | "shell_secondarytraywnd" | "multitaskingviewframe"
    )
}

fn hwnd_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) };
    if n <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..n as usize])
    }
}

fn hwnd_title(hwnd: HWND) -> String {
    let len = unsafe { GetWindowTextLengthW(hwnd) };
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; len as usize + 2];
    let n = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if n <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..n as usize]).trim().to_string()
    }
}

fn hwnd_root(hwnd: HWND) -> HWND {
    if hwnd.0.is_null() {
        return hwnd;
    }
    unsafe {
        let root = GetAncestor(hwnd, GA_ROOT);
        if root.0.is_null() { hwnd } else { root }
    }
}

fn hwnd_pid(hwnd: HWND) -> u32 {
    let mut pid: u32 = 0;
    unsafe {
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    pid
}

/// StepLens 自身的主窗口/悬浮窗不作为操作目标；内置浏览器窗口是受控网页窗口，需要保留。
fn is_ignored_self_window(hwnd: HWND) -> bool {
    if hwnd_pid(hwnd) != unsafe { GetCurrentProcessId() } {
        return false;
    }
    let title = hwnd_title(hwnd);
    if title.contains("内置浏览器") {
        return false;
    }
    true
}

fn hwnd_process_name(hwnd: HWND) -> String {
    let pid = hwnd_pid(hwnd);
    if pid == 0 {
        return String::new();
    }
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(handle);
        if !ok || len == 0 {
            return String::new();
        }
        let full = String::from_utf16_lossy(&buf[..len as usize]);
        Path::new(&full)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&full)
            .to_string()
    }
}

fn hwnd_rect(hwnd: HWND) -> Option<Rect> {
    unsafe {
        let mut r = RECT::default();
        let dwm_ok = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut r as *mut _ as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
        .is_ok();
        if !dwm_ok || r.right <= r.left || r.bottom <= r.top {
            GetWindowRect(hwnd, &mut r).ok()?;
        }
        let w = (r.right - r.left) as f64;
        let h = (r.bottom - r.top) as f64;
        if w < 8.0 || h < 8.0 {
            return None;
        }
        Some(Rect::new(r.left as f64, r.top as f64, w, h))
    }
}

fn meta_of_hwnd(hwnd: HWND) -> Option<WinMeta> {
    if hwnd.0.is_null() {
        return None;
    }
    let root = hwnd_root(hwnd);
    unsafe {
        if !IsWindow(Some(root)).as_bool() || !IsWindowVisible(root).as_bool() {
            return None;
        }
    }
    if is_ignored_self_window(root) {
        return None;
    }
    let class = hwnd_class(root);
    let class_lower = class.to_lowercase();
    if is_desktop_class(&class_lower) {
        return None;
    }
    let rect = hwnd_rect(root)?;
    let raw_title = hwnd_title(root);
    let app_name = hwnd_process_name(root);
    let title = if raw_title.is_empty() {
        if !app_name.is_empty() { app_name.clone() } else { class.clone() }
    } else {
        raw_title
    };
    Some(WinMeta {
        hwnd: root.0 as isize,
        title,
        app_name,
        rect,
        class,
    })
}

fn preferred_meta(preferred_hwnd: Option<isize>) -> Option<WinMeta> {
    let h = preferred_hwnd?;
    meta_of_hwnd(HWND(h as *mut _))
}

/// 解析当前操作的目标窗口：
/// 1) 有操作点且落在具体窗口内 -> 该窗口；落在桌面 -> 桌面（None）；
/// 2) 无操作点 -> 当前前台窗口；前台为桌面 -> 桌面；前台为 StepLens 自身 -> 沿用上一步目标窗口；
/// 3) 仍无法确定 -> 上一步目标窗口，否则桌面。
fn resolve_target_window(point: Option<(i32, i32)>, preferred_hwnd: Option<isize>) -> Option<WinMeta> {
    if let Some((px, py)) = point {
        let hit = unsafe { WindowFromPoint(POINT { x: px, y: py }) };
        if !hit.0.is_null() {
            let root = hwnd_root(hit);
            let class_lower = hwnd_class(root).to_lowercase();
            if is_desktop_class(&class_lower) {
                return None;
            }
            if !is_ignored_self_window(root) {
                if let Some(meta) = meta_of_hwnd(root) {
                    return Some(meta);
                }
            }
        }
    }
    let fg = hwnd_root(unsafe { GetForegroundWindow() });
    if !fg.0.is_null() {
        let class_lower = hwnd_class(fg).to_lowercase();
        if is_desktop_class(&class_lower) {
            return None;
        }
        if is_ignored_self_window(fg) {
            return preferred_meta(preferred_hwnd);
        }
        if let Some(meta) = meta_of_hwnd(fg) {
            return Some(meta);
        }
    }
    preferred_meta(preferred_hwnd)
}

fn capture_window_shot(dir: &Path, meta: &WinMeta) -> Option<super::AutomationShot> {
    let x = meta.rect.x.round() as i32;
    let y = meta.rect.y.round() as i32;
    let w = meta.rect.w.round() as i32;
    let h = meta.rect.h.round() as i32;
    let file = save_capture_region(dir, x, y, w, h)?;
    let mons = monitors();
    let cx = x + w / 2;
    let cy = y + h / 2;
    let idx = mons
        .iter()
        .position(|m| cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.h)
        .unwrap_or(0);
    let scale = mons.get(idx).map(|m| m.scale).unwrap_or(1.0);
    Some(super::AutomationShot {
        file,
        frame: meta.rect,
        screen_index: idx as u32,
        scale_factor: scale,
        window: Some(super::CapturedWindow {
            hwnd: meta.hwnd,
            title: meta.title.clone(),
            app_name: meta.app_name.clone(),
            rect: meta.rect,
        }),
    })
}

/// 当前前台窗口根句柄。
pub fn foreground_window_hwnd() -> Option<isize> {
    let fg = hwnd_root(unsafe { GetForegroundWindow() });
    if fg.0.is_null() { None } else { Some(fg.0 as isize) }
}

/// 智能窗口截图：应用窗口只截窗口区域；桌面目标截取整个显示器。
pub fn capture_smart_for_automation(
    dir: &Path,
    point: Option<(i32, i32)>,
    preferred_hwnd: Option<isize>,
) -> Option<super::AutomationShot> {
    if let Some(meta) = resolve_target_window(point, preferred_hwnd) {
        if let Some(shot) = capture_window_shot(dir, &meta) {
            return Some(shot);
        }
    }
    let (x, y) = match point {
        Some(p) => p,
        None => {
            let mut p = POINT::default();
            unsafe {
                let _ = GetCursorPos(&mut p);
            }
            (p.x, p.y)
        }
    };
    let shot = capture_at(dir, x, y)?;
    Some(super::AutomationShot {
        file: shot.file,
        frame: shot.frame,
        screen_index: shot.index,
        scale_factor: shot.scale,
        window: None,
    })
}

/// 测试辅助：按窗口句柄单独截取（用于验证窗口级截图的尺寸与元数据）。
#[cfg(test)]
fn debug_window_meta(hwnd: isize) -> Option<(String, String, Rect)> {
    let m = meta_of_hwnd(HWND(hwnd as *mut _))?;
    Some((m.title, m.app_name, m.rect))
}
