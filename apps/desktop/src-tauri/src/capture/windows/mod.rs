//! Windows 采集后端。
//!
//! 只做平台相关的事，产出的数据接入共享事件管线（`super::submit_event`）：
//!   - 全局事件：`SetWindowsHookEx` 的 `WH_MOUSE_LL` / `WH_KEYBOARD_LL`
//!   - 控件信息：UI Automation `ElementFromPoint`
//!   - 截帧：GDI `BitBlt` 抓取点击所在显示器一帧
//!
//! 坐标约定：进程设为 Per-Monitor V2 DPI 感知，钩子坐标、UIA 外框、
//! 显示器边界均为**物理像素**的虚拟屏坐标（左上原点、允许负值），与核心一致。

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use windows::core::{BOOL, BSTR, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
    GetMonitorInfoW, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, HDC,
    HMONITOR, MONITORINFO, SRCCOPY,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationSelectionItemPattern,
    IUIAutomationSelectionPattern, IUIAutomationTextPattern, IUIAutomationTogglePattern,
    ToggleState_Indeterminate, ToggleState_On, UIA_SelectionItemPatternId, UIA_SelectionPatternId,
    UIA_TextPatternId, UIA_TogglePatternId,
};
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
    WindowFromPoint, GA_ROOT, HHOOK, KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSG,
    MSLLHOOKSTRUCT, SM_CXDOUBLECLK, SM_CYDOUBLECLK, WDA_EXCLUDEFROMCAPTURE, WH_KEYBOARD_LL,
    WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEWHEEL, WM_QUIT,
    WM_RBUTTONDOWN, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

use steplens_core::Rect;

use crate::state::AppState;
use super::{HelperEvent, HelperRect, HelperScreen, HelperSelectionItem, HelperTarget};

// ---------------------------------------------------------------------------
// 全局状态
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Default)]
struct Mods {
    ctrl: bool,
    alt: bool,
    shift: bool,
    win: bool,
}

/// 低级钩子回调只负责采样并入队的轻量消息；UIA / 截屏 / 判定全部在工作线程完成。
enum HookMsg {
    LeftDown { pt: POINT, time: u32, mods: Mods },
    LeftUp { pt: POINT, time: u32 },
    RightDown { pt: POINT, time: u32 },
    Wheel { pt: POINT, time: u32, delta: f64, ctrl: bool },
    KeyDown { vk: u16, time: u32, mods: Mods, pt: POINT },
}

struct Backend {
    hook_thread_id: Arc<AtomicU32>,
    hook_handle: Option<JoinHandle<()>>,
    worker_handle: Option<JoinHandle<()>>,
}

static BACKEND: Mutex<Option<Backend>> = Mutex::new(None);
static HOOKS: Mutex<Vec<isize>> = Mutex::new(Vec::new());
static WIN_TX: Mutex<Option<mpsc::Sender<HookMsg>>> = Mutex::new(None);
static FRAME_COUNTER: AtomicU64 = AtomicU64::new(0);
/// 双击判定：上次已确认点击的 (time, x, y, 连击计数)。
static LAST_CLICK: Mutex<(u32, i32, i32, u32)> = Mutex::new((0, 0, 0, 0));
/// 滚轮去抖：一次滚动手势会产生大量高频 wheel 消息，窗口内的直接丢弃。
/// 与核心合并窗口保持 800ms 一致，避免“平台放行、核心丢弃”造成孤儿截图。
const WHEEL_COALESCE_MS: u32 = 800;
static LAST_WHEEL_MS: AtomicU32 = AtomicU32::new(0);
/// 缩放（Ctrl+滚轮 / 缩放快捷键）去抖窗口；统一使用钩子 tick 时钟。
const ZOOM_COALESCE_MS: u32 = 800;
static LAST_ZOOM_MS: AtomicU32 = AtomicU32::new(0);
/// 判定拖动的最小位移（像素）。
const DRAG_THRESHOLD: f64 = 8.0;
/// 选择状态变化等待选中动作生效的时间。
const SELECTION_SETTLE_MS: u64 = 140;
/// 屏幕标注期间暂停录制钩子事件。
static INPUT_SUPPRESSED: AtomicBool = AtomicBool::new(false);
/// 录制暂停期间忽略钩子事件。
static RECORDING_PAUSED: AtomicBool = AtomicBool::new(false);
/// 按键按住状态：用于过滤键盘自动连发（keyDown 重复），keyUp 时清除。
static HELD_VKS: Mutex<[bool; 256]> = Mutex::new([false; 256]);

pub fn set_input_suppressed(suppressed: bool) {
    INPUT_SUPPRESSED.store(suppressed, Ordering::SeqCst);
}

pub fn set_paused(paused: bool) {
    RECORDING_PAUSED.store(paused, Ordering::SeqCst);
    if paused {
        // 暂停期间不保留按下中的状态，恢复后重新开始一次完整操作。
        reset_hook_state();
    }
}

/// 按下后等待抬起再判定是点击 / 选择 / 文字选中 / 拖动的暂存状态。
struct PendingLeft {
    down: POINT,
    hook_time: u32,
    t_ms: u64,
    target: Option<UiaTarget>,
    shot: Option<CaptureResult>,
}

static PENDING_LEFT: Mutex<Option<PendingLeft>> = Mutex::new(None);

fn reset_hook_state() {
    PENDING_LEFT.lock().unwrap().take();
    *LAST_CLICK.lock().unwrap() = (0, 0, 0, 0);
    LAST_WHEEL_MS.store(0, Ordering::Relaxed);
    LAST_ZOOM_MS.store(0, Ordering::Relaxed);
    let mut held = HELD_VKS.lock().unwrap();
    *held = [false; 256];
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

/// 某点是否落在本进程的窗口上（用于跳过对自身悬浮窗/主窗的点击录制）。
unsafe fn is_self_point(pt: POINT) -> bool {
    let hwnd = WindowFromPoint(pt);
    if hwnd.is_invalid() {
        return false;
    }
    let mut pid: u32 = 0;
    let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
    pid == GetCurrentProcessId()
}

/// 当前前台窗口是否属于本进程（用于键盘 / 缩放快捷键过滤，而不是用光标位置）。
unsafe fn foreground_is_self() -> bool {
    let hwnd = GetForegroundWindow();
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
    reset_hook_state();
    let shots_dir = {
        let state = app.state::<AppState>();
        state.store.shots_dir(&project_id).map_err(|e| e.to_string())?
    };
    std::fs::create_dir_all(&shots_dir).map_err(|e| format!("创建截图目录失败：{e}"))?;
    let session_id = super::active_session_id().ok_or_else(|| "录制会话尚未就绪".to_string())?;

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

    let (tx, rx) = mpsc::channel::<HookMsg>();

    let worker_app = app.clone();
    let worker_project = project_id.clone();
    let worker_shots = shots_dir.clone();
    let worker_handle = std::thread::spawn(move || {
        unsafe {
            win_worker(worker_app, worker_project, session_id, worker_shots, rx);
        }
    });

    let hook_thread_id = Arc::new(AtomicU32::new(0));
    let tid_for_thread = hook_thread_id.clone();
    let (setup_tx, setup_rx) = mpsc::channel::<Result<(), String>>();
    let hook_handle = std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let tid = GetCurrentThreadId();
        tid_for_thread.store(tid, Ordering::SeqCst);

        let hinst = GetModuleHandleW(None).map(|h| HINSTANCE(h.0)).unwrap_or_default();
        let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), Some(hinst), 0);
        let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), Some(hinst), 0);
        match (mouse, keyboard) {
            (Ok(m), Ok(k)) => {
                *HOOKS.lock().unwrap() = vec![m.0 as isize, k.0 as isize];
                let _ = setup_tx.send(Ok(()));
            }
            (Err(me), k) => {
                if let Ok(k) = k {
                    let _ = UnhookWindowsHookEx(k);
                }
                let _ = setup_tx.send(Err(format!("安装鼠标钩子失败：{me}")));
                return;
            }
            (Ok(m), Err(ke)) => {
                let _ = UnhookWindowsHookEx(m);
                let _ = setup_tx.send(Err(format!("安装键盘钩子失败：{ke}")));
                return;
            }
        }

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

    let setup = setup_rx
        .recv_timeout(Duration::from_secs(3))
        .unwrap_or_else(|_| Err("安装全局输入钩子超时".to_string()));
    if let Err(e) = setup {
        // 先丢弃发送端，Windows 工作线程才会排空退出，随后再 join。
        drop(tx);
        let tid = hook_thread_id.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
        let _ = worker_handle.join();
        let _ = hook_handle.join();
        return Err(e);
    }

    // 钩子安装成功后再登记 Started 并开放钩子入口，保证事件不会先于 Started。
    super::submit_event(
        &app,
        session_id,
        &project_id,
        HelperEvent::Started { ax_trusted: true, screen_trusted: true, screens },
    );
    *WIN_TX.lock().unwrap() = Some(tx);

    *BACKEND.lock().unwrap() = Some(Backend {
        hook_thread_id,
        hook_handle: Some(hook_handle),
        worker_handle: Some(worker_handle),
    });

    Ok(())
}

pub fn stop(_app: &AppHandle) {
    let backend = BACKEND.lock().unwrap().take();
    // 先断开钩子入口与工作线程的连接（Receiver 仍会排空已经入队的消息）。
    *WIN_TX.lock().unwrap() = None;
    if let Some(b) = backend {
        let tid = b.hook_thread_id.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
        if let Some(h) = b.hook_handle {
            let _ = h.join();
        }
        if let Some(h) = b.worker_handle {
            let _ = h.join();
        }
    }
    reset_hook_state();
}

// ---------------------------------------------------------------------------
// 低级钩子回调：只做采样 + 入队，绝不做 UIA/截图/磁盘/线程创建等重逻辑
// ---------------------------------------------------------------------------

fn in_hook_skip_state() -> bool {
    INPUT_SUPPRESSED.load(Ordering::SeqCst) || RECORDING_PAUSED.load(Ordering::SeqCst)
}

fn key_down(vk: i32) -> bool {
    unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 }
}

fn current_mods() -> Mods {
    Mods {
        ctrl: key_down(0x11),
        alt: key_down(0x12),
        shift: key_down(0x10),
        win: key_down(0x5B) || key_down(0x5C),
    }
}

fn send_hook_msg(msg: HookMsg) {
    if let Ok(guard) = WIN_TX.lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.send(msg);
        }
    }
}

unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let msg = wparam.0 as u32;
    // 左键抬起始终投递（用于清理按下暂存），其余在暂停/抑制期间跳过。
    if msg == WM_LBUTTONUP {
        let info = *(lparam.0 as *const MSLLHOOKSTRUCT);
        if info.flags & LLMHF_INJECTED == 0 && !in_hook_skip_state() {
            send_hook_msg(HookMsg::LeftUp { pt: info.pt, time: info.time });
        }
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if in_hook_skip_state() {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let info = *(lparam.0 as *const MSLLHOOKSTRUCT);
    // 过滤模拟/注入事件（远程控制、自动化脚本），避免与人工步骤混杂。
    if info.flags & LLMHF_INJECTED != 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    match msg {
        WM_LBUTTONDOWN => {
            if is_self_point(info.pt) {
                return CallNextHookEx(None, code, wparam, lparam);
            }
            send_hook_msg(HookMsg::LeftDown {
                pt: info.pt,
                time: info.time,
                mods: current_mods(),
            });
        }
        WM_RBUTTONDOWN => {
            if is_self_point(info.pt) {
                return CallNextHookEx(None, code, wparam, lparam);
            }
            send_hook_msg(HookMsg::RightDown { pt: info.pt, time: info.time });
        }
        WM_MOUSEWHEEL => {
            if is_self_point(info.pt) {
                return CallNextHookEx(None, code, wparam, lparam);
            }
            let delta = ((info.mouseData >> 16) as u16 as i16) as f64;
            if delta == 0.0 {
                return CallNextHookEx(None, code, wparam, lparam);
            }
            let ctrl = key_down(0x11);
            send_hook_msg(HookMsg::Wheel { pt: info.pt, time: info.time, delta, ctrl });
        }
        _ => {}
    }
    CallNextHookEx(None, code, wparam, lparam)
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code < 0 {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let msg = wparam.0 as u32;
    let info = *(lparam.0 as *const KBDLLHOOKSTRUCT);
    if msg == WM_KEYUP || msg == WM_SYSKEYUP {
        let vk = info.vkCode as usize;
        if vk < 256 {
            HELD_VKS.lock().unwrap()[vk] = false;
        }
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if msg != WM_KEYDOWN && msg != WM_SYSKEYDOWN {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if in_hook_skip_state() {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    if info.flags.contains(LLKHF_INJECTED) {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    // 忽略键盘自动连发（长按产生的重复 keyDown）。
    let vk = info.vkCode as usize;
    if vk < 256 {
        let mut held = HELD_VKS.lock().unwrap();
        if held[vk] {
            return CallNextHookEx(None, code, wparam, lparam);
        }
        held[vk] = true;
    }
    if foreground_is_self() {
        return CallNextHookEx(None, code, wparam, lparam);
    }
    let mut pt = POINT::default();
    let _ = GetCursorPos(&mut pt);
    send_hook_msg(HookMsg::KeyDown {
        vk: info.vkCode as u16,
        time: info.time,
        mods: current_mods(),
        pt,
    });
    CallNextHookEx(None, code, wparam, lparam)
}

// ---------------------------------------------------------------------------
// Windows 采集工作线程：串行处理钩子消息（UIA / 截屏 / 判定都在这里）
// ---------------------------------------------------------------------------

unsafe fn win_worker(
    app: AppHandle,
    project_id: String,
    session_id: u64,
    shots_dir: PathBuf,
    rx: mpsc::Receiver<HookMsg>,
) {
    // 让线程持有持久的 UI Automation 实例（thread_local），避免每事件重新初始化 COM。
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    while let Ok(msg) = rx.recv() {
        // 暂停 / 屏幕标注期间丢弃已入队但尚未处理的输入消息。
        if RECORDING_PAUSED.load(Ordering::SeqCst) || INPUT_SUPPRESSED.load(Ordering::SeqCst) {
            continue;
        }
        match msg {
            HookMsg::LeftDown { pt, time, mods } => {
                handle_left_down(&shots_dir, pt, time, mods);
            }
            HookMsg::LeftUp { pt, time } => {
                handle_left_up(&app, &project_id, session_id, &shots_dir, pt, time);
            }
            HookMsg::RightDown { pt, time } => {
                handle_right_down(&app, &project_id, session_id, &shots_dir, pt, time);
            }
            HookMsg::Wheel { pt, time, delta, ctrl } => {
                if ctrl {
                    handle_zoom_wheel(&app, &project_id, session_id, &shots_dir, pt, time, delta);
                } else {
                    handle_scroll(&app, &project_id, session_id, &shots_dir, pt, time);
                }
            }
            HookMsg::KeyDown { vk, time, mods, pt } => {
                handle_key(&app, &project_id, session_id, &shots_dir, vk, time, mods, pt);
            }
        }
    }
}

fn capture_tuple(shot: Option<CaptureResult>) -> (Option<String>, Option<HelperRect>, u32, f64) {
    match shot {
        Some(s) => (
            s.file,
            Some(rect_to_helper(s.frame)),
            s.index,
            s.scale,
        ),
        None => (None, None, 0u32, 1.0),
    }
}

fn target_to_helper(t: &UiaTarget) -> HelperTarget {
    HelperTarget {
        role: t.role.clone(),
        name: t.name.clone(),
        description: t.description.clone(),
        path: t.path.clone(),
        bounds: t.bounds.map(rect_to_helper),
    }
}

fn submit(app: &AppHandle, session_id: u64, project_id: &str, event: HelperEvent) {
    super::submit_event(app, session_id, project_id, event);
}

unsafe fn next_left_click_kind(time: u32, pt: POINT) -> &'static str {
    let mut last = LAST_CLICK.lock().unwrap();
    let (lt, lx, ly, count) = *last;
    let dbl_ms = GetDoubleClickTime();
    let dx = (pt.x - lx).abs();
    let dy = (pt.y - ly).abs();
    // 使用系统完整的双击矩形，而不是其一半，避免与系统双击判定不一致。
    let near = dx <= GetSystemMetrics(SM_CXDOUBLECLK)
        && dy <= GetSystemMetrics(SM_CYDOUBLECLK);
    let within = time >= lt && time - lt <= dbl_ms;
    let n = if within && near { count + 1 } else { 1 };
    *last = (time, pt.x, pt.y, n);
    if n >= 2 { "double" } else { "click" }
}

unsafe fn handle_left_down(shots_dir: &Path, pt: POINT, _time: u32, _mods: Mods) {
    let target = uia_target(pt).map(|t| t.0);
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    *PENDING_LEFT.lock().unwrap() = Some(PendingLeft {
        down: pt,
        hook_time: _time,
        t_ms: super::monotonic_now_ms(),
        target,
        shot,
    });
}

unsafe fn handle_left_up(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    up: POINT,
    time: u32,
) {
    let Some(mut pending) = PENDING_LEFT.lock().unwrap().take() else { return };
    let dx = (up.x - pending.down.x) as f64;
    let dy = (up.y - pending.down.y) as f64;
    let dist = (dx * dx + dy * dy).sqrt();

    if dist >= DRAG_THRESHOLD {
        // 拖动：不等待按下帧（“操作前”截图对选区/拖动无意义），直接按当前画面记录。
        let shot = capture_meta_at(shots_dir, up.x, up.y);
        let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
        let target_helper = pending.target.as_ref().map(target_to_helper);
        let skip_text = pending
            .target
            .as_ref()
            .map(|t| t.secure || matches!(t.control_type, 50014 | 50015 | 50027))
            .unwrap_or(false);
        let selected_text = if skip_text {
            None
        } else {
            query_text_selection(pending.down, up).filter(|t| !t.trim().is_empty())
        };
        if let Some(text) = selected_text {
            let rect = Rect::new(
                pending.down.x.min(up.x) as f64,
                pending.down.y.min(up.y) as f64,
                dx.abs(),
                dy.abs(),
            );
            submit(
                app,
                session_id,
                project_id,
                HelperEvent::TextSelect {
                    x: pending.down.x as f64,
                    y: pending.down.y as f64,
                    t: pending.t_ms,
                    screen_index,
                    scale,
                    frame,
                    frame_bounds,
                    target: target_helper,
                    text,
                    rect: Some(rect_to_helper(rect)),
                },
            );
        } else {
            submit(
                app,
                session_id,
                project_id,
                HelperEvent::Drag {
                    from_x: pending.down.x as f64,
                    from_y: pending.down.y as f64,
                    to_x: up.x as f64,
                    to_y: up.y as f64,
                    t: pending.t_ms,
                    screen_index,
                    scale,
                    frame,
                    frame_bounds,
                    target: target_helper,
                },
            );
        }
        return;
    }

    // 选择 / 多选：先独立于截图等待动作生效，再取按下帧与状态快照一起落盘。
    if let Some(pre) = pending.target.as_ref().and_then(|t| t.selection.clone()) {
        std::thread::sleep(Duration::from_millis(SELECTION_SETTLE_MS));
        if let Some(items) = query_selection_after(pending.down, &pre) {
            let pre_shot = pending.shot.take();
            let (frame, frame_bounds, screen_index, scale) = capture_tuple(pre_shot);
            submit(
                app,
                session_id,
                project_id,
                HelperEvent::Selection {
                    x: pending.down.x as f64,
                    y: pending.down.y as f64,
                    t: pending.t_ms,
                    screen_index,
                    scale,
                    frame,
                    frame_bounds,
                    target: pending.target.as_ref().map(target_to_helper),
                    items: items
                        .into_iter()
                        .map(|it| HelperSelectionItem {
                            name: it.name,
                            role: it.role,
                            state: it.state,
                        })
                        .collect(),
                },
            );
            return;
        }
    }

    // 普通点击 / 双击：等待按下时的“操作前”画面（已在按下阶段截好）。
    let kind = next_left_click_kind(pending.hook_time, pending.down).to_string();
    let pre_shot = pending.shot.take();
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(pre_shot);
    let redact: Vec<HelperRect> = pending
        .target
        .as_ref()
        .filter(|t| t.secure)
        .and_then(|t| t.bounds)
        .map(|r| vec![rect_to_helper(r)])
        .unwrap_or_default();
    let _ = time;
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Click {
            kind,
            x: pending.down.x as f64,
            y: pending.down.y as f64,
            t: pending.t_ms,
            screen_index,
            scale,
            frame,
            frame_bounds,
            target: pending.target.as_ref().map(target_to_helper),
            redact,
        },
    );
}

unsafe fn handle_right_down(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    pt: POINT,
    _time: u32,
) {
    let target = uia_target(pt).map(|t| t.0);
    let redact: Vec<HelperRect> = target
        .as_ref()
        .filter(|t| t.secure)
        .and_then(|t| t.bounds)
        .map(|r| vec![rect_to_helper(r)])
        .unwrap_or_default();
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Click {
            kind: "right".to_string(),
            x: pt.x as f64,
            y: pt.y as f64,
            t: super::monotonic_now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
            target: target.as_ref().map(target_to_helper),
            redact,
        },
    );
}

unsafe fn handle_zoom_wheel(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    pt: POINT,
    time: u32,
    delta: f64,
) {
    if time.wrapping_sub(LAST_ZOOM_MS.load(Ordering::Relaxed)) < ZOOM_COALESCE_MS {
        return;
    }
    LAST_ZOOM_MS.store(time, Ordering::Relaxed);
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    let target = uia_target(pt).map(|t| t.0);
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
    let direction = if delta > 0.0 { "in" } else { "out" };
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Zoom {
            x: pt.x as f64,
            y: pt.y as f64,
            t: super::monotonic_now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
            target: target.as_ref().map(target_to_helper),
            direction: direction.to_string(),
            method: "ctrl+wheel".to_string(),
            delta,
        },
    );
}

unsafe fn handle_zoom_key(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    direction: &'static str,
    time: u32,
    pt: POINT,
) {
    if time.wrapping_sub(LAST_ZOOM_MS.load(Ordering::Relaxed)) < ZOOM_COALESCE_MS {
        return;
    }
    LAST_ZOOM_MS.store(time, Ordering::Relaxed);
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    let target = uia_target(pt).map(|t| t.0);
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Zoom {
            x: pt.x as f64,
            y: pt.y as f64,
            t: super::monotonic_now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
            target: target.as_ref().map(target_to_helper),
            direction: direction.to_string(),
            method: "shortcut".to_string(),
            delta: 0.0,
        },
    );
}

unsafe fn handle_scroll(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    pt: POINT,
    time: u32,
) {
    if time.wrapping_sub(LAST_WHEEL_MS.load(Ordering::Relaxed)) < WHEEL_COALESCE_MS {
        return;
    }
    LAST_WHEEL_MS.store(time, Ordering::Relaxed);
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Scroll {
            x: pt.x as f64,
            y: pt.y as f64,
            t: super::monotonic_now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
        },
    );
}

unsafe fn handle_key(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    vk: u16,
    time: u32,
    mods: Mods,
    pt: POINT,
) {
    if let Some(direction) = zoom_shortcut_with(vk, &mods) {
        handle_zoom_key(app, project_id, session_id, shots_dir, direction, time, pt);
        return;
    }
    // Ctrl+A：优先识别为“选中文字”，取不到选中文本时回退为普通快捷键。
    // 必须排除 Shift/Alt/Win，避免 Ctrl+Shift+A 被误判为 Ctrl+A。
    if vk == 0x41 && mods.ctrl && !mods.alt && !mods.win && !mods.shift {
        handle_ctrl_a_select(app, project_id, session_id, shots_dir, pt);
        return;
    }
    let Some(combo) = build_combo_with(vk, &mods) else {
        return;
    };
    let shot = capture_meta_at(shots_dir, pt.x, pt.y);
    let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
    submit(
        app,
        session_id,
        project_id,
        HelperEvent::Key {
            combo,
            t: super::monotonic_now_ms(),
            screen_index,
            scale,
            frame,
            frame_bounds,
        },
    );
}

unsafe fn handle_ctrl_a_select(
    app: &AppHandle,
    project_id: &str,
    session_id: u64,
    shots_dir: &Path,
    pt: POINT,
) {
    std::thread::sleep(Duration::from_millis(SELECTION_SETTLE_MS));
    let pb = pt;
    if let Some((text, bounds)) = query_focused_selection() {
        let (px, py, x, y) = match bounds {
            Some(b) if !b.is_empty() => (
                (b.x + b.w / 2.0).round() as i32,
                (b.y + b.h / 2.0).round() as i32,
                b.x + b.w / 2.0,
                b.y + b.h / 2.0,
            ),
            _ => (pb.x, pb.y, pb.x as f64, pb.y as f64),
        };
        let shot = capture_meta_at(shots_dir, px, py);
        let target = uia_target(POINT { x: px, y: py }).map(|t| t.0);
        let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
        submit(
            app,
            session_id,
            project_id,
            HelperEvent::TextSelect {
                x,
                y,
                t: super::monotonic_now_ms(),
                screen_index,
                scale,
                frame,
                frame_bounds,
                target: target.as_ref().map(target_to_helper),
                text,
                rect: bounds.map(rect_to_helper),
            },
        );
    } else {
        let shot = capture_meta_at(shots_dir, pt.x, pt.y);
        let (frame, frame_bounds, screen_index, scale) = capture_tuple(shot);
        submit(
            app,
            session_id,
            project_id,
            HelperEvent::Key {
                combo: "Ctrl+A".to_string(),
                t: super::monotonic_now_ms(),
                screen_index,
                scale,
                frame,
                frame_bounds,
            },
        );
    }
}

fn zoom_shortcut_with(vk: u16, mods: &Mods) -> Option<&'static str> {
    if !mods.ctrl || mods.alt || mods.win {
        return None;
    }
    match vk {
        0xBB | 0x6B => Some("in"),
        0xBD | 0x6D => Some("out"),
        0x30 | 0x60 => Some("reset"),
        _ => None,
    }
}

/// 读取修饰键状态并拼出 `Ctrl+Shift+S`；必须包含 Ctrl/Alt/Win 之一，
/// 仅 Shift 输入（大写字母/符号）不视为快捷键，与 macOS 端规则一致。
fn build_combo_with(vk: u16, mods: &Mods) -> Option<String> {
    if !(mods.ctrl || mods.alt || mods.win) {
        return None;
    }
    let key = key_name(vk)?;
    let mut parts: Vec<&str> = Vec::new();
    if mods.ctrl {
        parts.push("Ctrl");
    }
    if mods.alt {
        parts.push("Alt");
    }
    if mods.shift {
        parts.push("Shift");
    }
    if mods.win {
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

#[derive(Clone, Debug)]
struct SelectionPre {
    kind: String,
    state: bool,
    indeterminate: bool,
    item_name: String,
    item_role: String,
    ctype: i32,
}

#[derive(Clone, Debug)]
struct UiaTarget {
    role: String,
    name: String,
    description: String,
    path: String,
    bounds: Option<Rect>,
    secure: bool,
    selection: Option<SelectionPre>,
    control_type: i32,
}

thread_local! {
    static UIA: std::cell::RefCell<Option<IUIAutomation>> = const { std::cell::RefCell::new(None) };
}

fn control_type_name(ctype: i32) -> &'static str {
    match ctype {
        50000 => "按钮",
        50002 => "复选框",
        50004 => "输入框",
        50006 => "图像",
        50007 => "列表项",
        50008 => "列表",
        50013 => "单选项",
        50014 => "滚动条",
        50015 => "滑块",
        50019 => "标签页",
        50020 => "文本",
        50024 => "树项",
        50027 => "滑块",
        50028 => "表格",
        50029 => "数据项",
        50036 => "表格",
        _ => "控件",
    }
}

unsafe fn with_uia<R>(f: impl FnOnce(&IUIAutomation) -> Option<R>) -> Option<R> {
    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    UIA.with(|cell| {
        if cell.borrow().is_none() {
            let auto: IUIAutomation =
                CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()?;
            *cell.borrow_mut() = Some(auto);
        }
        let guard = cell.borrow();
        let auto = guard.as_ref()?;
        f(auto)
    })
}

fn rect_from_win(r: windows::Win32::Foundation::RECT) -> Rect {
    Rect::new(
        r.left as f64,
        r.top as f64,
        (r.right - r.left) as f64,
        (r.bottom - r.top) as f64,
    )
}

fn selection_eligible(ctype: i32) -> bool {
    matches!(ctype, 50002 | 50007 | 50013 | 50019 | 50024 | 50029)
}

unsafe fn probe_selection(el: &IUIAutomationElement, name: &str, ctype: i32) -> Option<SelectionPre> {
    if let Ok(tp) = el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
        if let Ok(ts) = tp.CurrentToggleState() {
            return Some(SelectionPre {
                kind: "toggle".into(),
                state: ts == ToggleState_On,
                indeterminate: ts == ToggleState_Indeterminate,
                item_name: name.to_string(),
                item_role: control_type_name(ctype).to_string(),
                ctype,
            });
        }
    }
    if let Ok(sp) = el.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId) {
        if let Ok(sel) = sp.CurrentIsSelected() {
            return Some(SelectionPre {
                kind: "select".into(),
                state: sel.as_bool(),
                indeterminate: false,
                item_name: name.to_string(),
                item_role: control_type_name(ctype).to_string(),
                ctype,
            });
        }
    }
    None
}

/// 查询目标点元素的控件信息（必要时向上查找复选框/列表项等模式）。
unsafe fn uia_target(pt: POINT) -> Option<(UiaTarget, bool)> {
    with_uia(|auto| {
        let el = auto.ElementFromPoint(pt).ok()?;
        let mut name = el.CurrentName().ok().map(bstr_to_string).unwrap_or_default();
        let mut ctype = el.CurrentControlType().ok().map(|c| c.0).unwrap_or(0);
        let mut bounds = el.CurrentBoundingRectangle().ok().map(rect_from_win);
        let secure = el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false);

        let mut selection = None;
        if selection_eligible(ctype) {
            selection = probe_selection(&el, &name, ctype);
        }
        if selection.is_none() && matches!(ctype, 50020 | 50006 | 50025 | 50033) {
            let mut item_el = el.clone();
            for depth in 0..5 {
                let parent = match auto
                    .ControlViewWalker()
                    .ok()
                    .and_then(|w| w.GetParentElement(&item_el).ok())
                {
                    Some(p) => p,
                    None => break,
                };
                let item_name = parent.CurrentName().ok().map(bstr_to_string).unwrap_or_default();
                let item_ctype = parent.CurrentControlType().ok().map(|c| c.0).unwrap_or(0);
                let item_bounds = parent.CurrentBoundingRectangle().ok().map(rect_from_win);
                if selection_eligible(item_ctype) {
                    if let Some(sel) = probe_selection(&parent, &item_name, item_ctype) {
                        selection = Some(sel);
                        name = item_name;
                        ctype = item_ctype;
                        bounds = item_bounds;
                        break;
                    }
                }
                if depth >= 2 || matches!(item_ctype, 50032 | 50030) {
                    break;
                }
                item_el = parent;
            }
        }

        let role = format!("UIA:{ctype}");
        let path = if name.is_empty() { role.clone() } else { name.clone() };
        Some((
            UiaTarget {
                role,
                name,
                description: String::new(),
                path,
                bounds,
                secure,
                selection,
                control_type: ctype,
            },
            false,
        ))
    })
}

/// 动作生效后比较选择 / 勾选状态，返回选择项列表；无变化时返回 None。
unsafe fn query_selection_after(pt: POINT, pre: &SelectionPre) -> Option<Vec<steplens_core::SelectionItem>> {
    with_uia(|auto| {
        let el = auto.ElementFromPoint(pt).ok()?;
        let mut cur = el;
        for _ in 0..6 {
            if pre.kind == "toggle" {
                if let Ok(tp) = cur.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
                    if let Ok(ts) = tp.CurrentToggleState() {
                        let on = ts == ToggleState_On;
                        let ind = ts == ToggleState_Indeterminate;
                        if on == pre.state && ind == pre.indeterminate {
                            return None;
                        }
                        let state = if ind {
                            "indeterminate"
                        } else if on {
                            "checked"
                        } else {
                            "unchecked"
                        };
                        let name = cur
                            .CurrentName()
                            .ok()
                            .map(bstr_to_string)
                            .unwrap_or_else(|| pre.item_name.clone());
                        let ctype = cur.CurrentControlType().ok().map(|c| c.0).unwrap_or(pre.ctype);
                        return Some(vec![steplens_core::SelectionItem {
                            name,
                            role: control_type_name(ctype).to_string(),
                            state: state.to_string(),
                        }]);
                    }
                }
            }
            if pre.kind == "select" {
                if let Ok(sp) =
                    cur.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId)
                {
                    if let Ok(sel) = sp.CurrentIsSelected() {
                        let selected = sel.as_bool();
                        if selected == pre.state {
                            return None;
                        }
                        let clicked_name = cur
                            .CurrentName()
                            .ok()
                            .map(bstr_to_string)
                            .filter(|n| !n.trim().is_empty())
                            .unwrap_or_else(|| pre.item_name.clone());
                        let clicked_ctype = cur.CurrentControlType().ok().map(|c| c.0).unwrap_or(pre.ctype);
                        let mut items = vec![steplens_core::SelectionItem {
                            name: clicked_name.clone(),
                            role: control_type_name(clicked_ctype).to_string(),
                            state: if selected { "selected" } else { "deselected" }.to_string(),
                        }];
                        if selected {
                            if let Ok(container) = sp.CurrentSelectionContainer() {
                                if let Ok(pattern) = container
                                    .GetCurrentPatternAs::<IUIAutomationSelectionPattern>(UIA_SelectionPatternId)
                                {
                                    if let Ok(arr) = pattern.GetCurrentSelection() {
                                        if let Ok(len) = arr.Length() {
                                            for i in 0..len.min(12) {
                                                if let Ok(e) = arr.GetElement(i) {
                                                    let n = e
                                                        .CurrentName()
                                                        .ok()
                                                        .map(bstr_to_string)
                                                        .unwrap_or_default();
                                                    if n.trim().is_empty() || n == clicked_name {
                                                        continue;
                                                    }
                                                    if items.iter().any(|it| it.name == n) {
                                                        continue;
                                                    }
                                                    let role = control_type_name(
                                                        e.CurrentControlType().ok().map(|c| c.0).unwrap_or(0),
                                                    )
                                                    .to_string();
                                                    items.push(steplens_core::SelectionItem {
                                                        name: n,
                                                        role,
                                                        state: "selected".to_string(),
                                                    });
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        return Some(items);
                    }
                }
            }
            let parent = auto
                .ControlViewWalker()
                .ok()
                .and_then(|w| w.GetParentElement(&cur).ok());
            cur = match parent {
                Some(p) => p,
                None => break,
            };
            let pt_type = cur.CurrentControlType().ok().map(|c| c.0).unwrap_or(0);
            if matches!(pt_type, 50032 | 50030) {
                break;
            }
        }
        None
    })
}

unsafe fn selected_text_from(el: &IUIAutomationElement, auto: &IUIAutomation) -> Option<String> {
    let walker = auto.ControlViewWalker().ok();
    let mut cur = el.clone();
    for _ in 0..4 {
        let cur_type = cur.CurrentControlType().ok().map(|c| c.0).unwrap_or(0);
        if let Ok(tp) = cur.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId) {
            if let Ok(ranges) = tp.GetSelection() {
                if let Ok(len) = ranges.Length() {
                    let mut parts: Vec<String> = Vec::new();
                    for i in 0..len.min(16) {
                        if let Ok(range) = ranges.GetElement(i) {
                            if let Ok(b) = range.GetText(-1) {
                                let raw = b.to_string().replace("\r\n", "\n").replace('\r', "\n");
                                let t = raw.trim_matches(|c: char| c == '\n' || c == ' ' || c == '\t');
                                if !t.is_empty() {
                                    parts.push(t.to_string());
                                }
                            }
                        }
                    }
                    if !parts.is_empty() {
                        let mut joined = parts.join("\n");
                        if joined.chars().count() > 2000 {
                            let mut cut: String = joined.chars().take(2000).collect();
                            cut.push('…');
                            joined = cut;
                        }
                        return Some(joined);
                    }
                }
            }
        }
        if matches!(cur_type, 50032 | 50040) {
            break;
        }
        let parent = walker.as_ref().and_then(|w| w.GetParentElement(&cur).ok());
        cur = match parent {
            Some(p) => p,
            None => break,
        };
    }
    None
}

unsafe fn query_text_selection(down: POINT, up: POINT) -> Option<String> {
    with_uia(|auto| {
        let _ = down;
        let mut candidates: Vec<IUIAutomationElement> = Vec::new();
        if let Ok(e) = auto.ElementFromPoint(up) {
            candidates.push(e);
        }
        if let Ok(e) = auto.GetFocusedElement() {
            candidates.push(e);
        }
        for c in candidates {
            if let Some(t) = selected_text_from(&c, auto) {
                return Some(t);
            }
        }
        None
    })
}

unsafe fn query_focused_selection() -> Option<(String, Option<Rect>)> {
    with_uia(|auto| {
        let el = auto.GetFocusedElement().ok()?;
        let bounds = el.CurrentBoundingRectangle().ok().map(rect_from_win);
        let text = selected_text_from(&el, auto)?;
        Some((text, bounds))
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

/// 手动录制的截屏结果：即使 PNG 写入失败也保留显示器矩形/序号/缩放，
/// 让核心仍能用正确屏幕边界兜底成步。
struct CaptureResult {
    file: Option<String>,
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

/// 解析操作点所在显示器并尝试截取一帧；截屏失败仍返回显示器元数据。
fn capture_meta_at(dir: &Path, px: i32, py: i32) -> Option<CaptureResult> {
    let mons = monitors();
    let idx = mons
        .iter()
        .position(|m| px >= m.x && px < m.x + m.w && py >= m.y && py < m.y + m.h)
        .unwrap_or(0);
    let m = *mons.get(idx)?;
    if m.w <= 0 || m.h <= 0 {
        return None;
    }
    let file = save_capture_region(dir, m.x, m.y, m.w, m.h);
    Some(CaptureResult {
        file,
        frame: Rect::new(m.x as f64, m.y as f64, m.w as f64, m.h as f64),
        index: idx as u32,
        scale: m.scale,
    })
}

fn capture_at(dir: &Path, px: i32, py: i32) -> Option<Shot> {
    let captured = capture_meta_at(dir, px, py)?;
    let file = captured.file?;
    Some(Shot {
        file,
        frame: captured.frame,
        index: captured.index,
        scale: captured.scale,
    })
}

// ---------------------------------------------------------------------------

fn now_ms() -> u64 {
    super::monotonic_now_ms()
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

    #[test]
    fn combo_requires_non_shift_modifier_and_preserves_shift_with_ctrl() {
        let shift_only = Mods { shift: true, ..Mods::default() };
        assert!(build_combo_with(0x41, &shift_only).is_none());
        let none = Mods::default();
        assert!(build_combo_with(0x41, &none).is_none());

        let ctrl_shift = Mods { ctrl: true, shift: true, ..Mods::default() };
        assert_eq!(
            build_combo_with(0x41, &ctrl_shift).as_deref(),
            Some("Ctrl+Shift+A")
        );
        let ctrl = Mods { ctrl: true, ..Mods::default() };
        assert_eq!(build_combo_with(0x41, &ctrl).as_deref(), Some("Ctrl+A"));
        let win = Mods { win: true, ..Mods::default() };
        assert_eq!(build_combo_with(0x52, &win).as_deref(), Some("Win+R"));
    }

    #[test]
    fn zoom_shortcut_requires_ctrl_without_alt_or_win() {
        let ctrl = Mods { ctrl: true, ..Mods::default() };
        assert_eq!(zoom_shortcut_with(0xBB, &ctrl), Some("in"));
        assert_eq!(zoom_shortcut_with(0xBD, &ctrl), Some("out"));
        assert_eq!(zoom_shortcut_with(0x30, &ctrl), Some("reset"));

        let ctrl_alt = Mods { ctrl: true, alt: true, ..Mods::default() };
        assert_eq!(zoom_shortcut_with(0xBB, &ctrl_alt), None);
        let shift_only = Mods { shift: true, ..Mods::default() };
        assert_eq!(zoom_shortcut_with(0xBB, &shift_only), None);
        // Ctrl+Shift+=（Ctrl++）仍识别为放大。
        let ctrl_shift = Mods { ctrl: true, shift: true, ..Mods::default() };
        assert_eq!(zoom_shortcut_with(0xBB, &ctrl_shift), Some("in"));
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
