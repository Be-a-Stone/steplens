//! 采集层：平台无关的事件管线 + 按平台分派的采集后端。
//!
//! 目录划分：
//!   - 本文件（共享）：Session、NDJSON 读取循环、事件归一化与单写者串行工作线程
//!   - `capture/macos/`：Swift 助手子进程 + 三权限 FFI
//!   - `capture/windows/`：Windows 原生采集后端（录制待实现）
//!
//! 两个平台只需产出同形的 [`HelperEvent`]（NDJSON），产品逻辑完全不动。

// Windows 采集后端尚未产出事件，共享的解析/处理逻辑暂未被引用。
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::{AppHandle, Emitter};
use tauri::Manager;

use crate::state::AppState;
use steplens_core::events::{
    RawClick, RawDrag, RawKey, RawSelection, RawTextSelect, RawZoom,
};
use steplens_core::{privacy, Document, Rect, ScreenInfo, StepKind, TargetInfo};

/// 递增的录制会话代号：用于隔离迟到的平台事件与新旧录制会话。
static NEXT_SESSION_ID: AtomicU64 = AtomicU64::new(1);
/// 单调时钟原点：所有录制时间戳只用于同一会话内的相对比较，不受系统校时影响。
static MONO_ORIGIN: OnceLock<Instant> = OnceLock::new();

/// 录制事件与标注步骤共用的单调毫秒时间戳。
pub fn monotonic_now_ms() -> u64 {
    MONO_ORIGIN.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// 共享事件管线的串行任务。所有事件由单个工作线程按顺序处理并写盘。
pub(crate) enum WorkerMsg {
    Event(HelperEvent),
    Manual {
        raw: RawClick,
        title: String,
        description: String,
        clear_annotation: bool,
        reply: mpsc::SyncSender<Result<ManualStepResult, String>>,
    },
}

#[derive(Debug, Clone)]
pub struct ManualStepResult {
    pub step_index: usize,
    pub step_count: usize,
    pub visible_steps: usize,
}

// 按平台选择采集后端目录。非 macOS 一律走 windows 目录（当前为占位实现）。
#[cfg(target_os = "macos")]
#[path = "macos/mod.rs"]
mod platform;
#[cfg(not(target_os = "macos"))]
#[path = "windows/mod.rs"]
mod platform;

/// 助手写到 stdout 的每一行。
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HelperEvent {
    #[serde(rename_all = "camelCase")]
    Started {
        #[serde(default)]
        ax_trusted: bool,
        #[serde(default)]
        screen_trusted: bool,
        #[serde(default)]
        screens: Vec<HelperScreen>,
    },
    #[serde(rename_all = "camelCase")]
    Click {
        kind: String,
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
        #[serde(default)]
        target: Option<HelperTarget>,
        #[serde(default)]
        redact: Vec<HelperRect>,
    },
    #[serde(rename_all = "camelCase")]
    Key {
        combo: String,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
    },
    #[serde(rename_all = "camelCase")]
    Scroll {
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
    },
    #[serde(rename_all = "camelCase")]
    Selection {
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
        #[serde(default)]
        target: Option<HelperTarget>,
        #[serde(default)]
        items: Vec<HelperSelectionItem>,
    },
    #[serde(rename_all = "camelCase")]
    TextSelect {
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
        #[serde(default)]
        target: Option<HelperTarget>,
        #[serde(default)]
        text: String,
        #[serde(default)]
        rect: Option<HelperRect>,
    },
    #[serde(rename_all = "camelCase")]
    Zoom {
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
        #[serde(default)]
        target: Option<HelperTarget>,
        #[serde(default)]
        direction: String,
        #[serde(default)]
        method: String,
        #[serde(default)]
        delta: f64,
    },
    #[serde(rename_all = "camelCase")]
    Drag {
        #[serde(default)]
        from_x: f64,
        #[serde(default)]
        from_y: f64,
        #[serde(default)]
        to_x: f64,
        #[serde(default)]
        to_y: f64,
        #[serde(default)]
        t: u64,
        #[serde(default)]
        screen_index: u32,
        #[serde(default)]
        scale: f64,
        #[serde(default)]
        frame: Option<String>,
        #[serde(default)]
        frame_bounds: Option<HelperRect>,
        #[serde(default)]
        target: Option<HelperTarget>,
    },
    #[serde(rename_all = "camelCase")]
    Status { message: String },
    #[serde(rename_all = "camelCase")]
    Error { message: String },
    #[serde(rename_all = "camelCase")]
    Ended {
        #[serde(default)]
        reason: String,
    },
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct HelperRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl HelperRect {
    fn to_rect(self) -> Rect {
        Rect::new(self.x, self.y, self.w, self.h)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperScreen {
    pub index: u32,
    #[serde(default)]
    pub scale: f64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperTarget {
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub bounds: Option<HelperRect>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HelperSelectionItem {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub state: String,
}

fn helper_target_to_target(t: HelperTarget) -> TargetInfo {
    TargetInfo {
        role: t.role,
        name: t.name,
        description: t.description,
        path: t.path,
        bounds: t.bounds.map(|b| b.to_rect()),
    }
}

#[derive(Default)]
pub struct Session {
    pub child: Option<Child>,
    pub stdin: Option<ChildStdin>,
    pub project_id: String,
    pub reader_alive: Arc<AtomicBool>,
    /// 录制是否处于暂停状态。
    pub paused: Arc<AtomicBool>,
    /// 本次录制开始时间（Unix 毫秒）。
    pub started_at_ms: u64,
    /// 当前暂停开始时间（Unix 毫秒）。
    pub paused_at_ms: Option<u64>,
    /// 已累计的暂停时长（毫秒）。
    pub paused_total_ms: u64,
    /// 本次录制开始前文档已有的步骤数量（用于统计本次新增步骤）。
    pub start_step_count: usize,
    /// 当前录制会话代号；事件必须携带一致代号才会被接收。
    pub session_id: u64,
    /// 串行工作线程的任务发送端；停止录制时置空以排空并结束工作线程。
    pub(crate) worker_tx: Option<mpsc::Sender<WorkerMsg>>,
    pub(crate) worker_thread: Option<JoinHandle<()>>,
    /// macOS 助手 stdout 读取线程；停止时先等待其结束再关闭工作线程。
    pub(crate) reader_thread: Option<JoinHandle<()>>,
}

fn epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 本次录制已流逝的有效时长（毫秒，不含暂停时间）。
pub fn elapsed_ms(session: &Session) -> u64 {
    let now = epoch_ms();
    let mut el = now
        .saturating_sub(session.started_at_ms)
        .saturating_sub(session.paused_total_ms);
    if let Some(t0) = session.paused_at_ms {
        el = el.saturating_sub(now.saturating_sub(t0));
    }
    el
}

pub struct HelperStatus {
    pub ax: bool,
    pub screen: bool,
    pub input: bool,
    pub available: bool,
}

/// 启动录制：创建串行工作线程并交给平台后端真正拉起采集源。
pub fn start(app: AppHandle, project_id: String) -> Result<(), String> {
    let session_id;
    {
        let state = app.state::<AppState>();
        let mut session = state.session.lock().unwrap();
        if session.worker_tx.is_some() || session.reader_alive.load(Ordering::SeqCst) {
            return Err("已有录制正在进行，请先结束当前录制".into());
        }
        let base = state
            .store
            .load(&project_id)
            .map(|d| d.steps.len())
            .unwrap_or(0);
        let next_id = NEXT_SESSION_ID.fetch_add(1, Ordering::SeqCst);
        session_id = next_id;
        set_active_session_id(next_id);
        session.session_id = next_id;
        session.project_id = project_id.clone();
        session.paused.store(false, Ordering::SeqCst);
        session.started_at_ms = epoch_ms();
        session.paused_at_ms = None;
        session.paused_total_ms = 0;
        session.start_step_count = base;
        session.reader_alive.store(true, Ordering::SeqCst);
        session.child = None;
        session.stdin = None;
        session.reader_thread = None;
        session.worker_thread = None;

        // 每次录制从干净的时间线与圈选形状开始。
        let shape = state
            .settings
            .lock()
            .unwrap()
            .annotation_shape
            .to_annotation_type();
        {
            let mut rec = state.recorder.lock().unwrap();
            rec.reset();
            rec.set_annotation_shape(shape);
        }

        let (tx, rx) = mpsc::channel::<WorkerMsg>();
        let worker_app = app.clone();
        let worker_project = project_id.clone();
        let handle = thread::spawn(move || {
            run_worker(worker_app, worker_project, session_id, rx);
        });
        session.worker_tx = Some(tx);
        session.worker_thread = Some(handle);
    }
    platform::set_paused(false);
    if let Err(e) = platform::start(app.clone(), project_id) {
        shutdown_worker(&app);
        return Err(e);
    }
    Ok(())
}

/// 暂停 / 继续录制：暂停期间忽略输入事件并冻结录制时长。
pub fn set_paused(app: &AppHandle, paused: bool) {
    {
        let state = app.state::<AppState>();
        let mut session = state.session.lock().unwrap();
        let was = session.paused.swap(paused, Ordering::SeqCst);
        if was != paused {
            let now = epoch_ms();
            if paused {
                session.paused_at_ms = Some(now);
            } else if let Some(t0) = session.paused_at_ms.take() {
                session.paused_total_ms = session.paused_total_ms.saturating_add(now.saturating_sub(t0));
            }
        }
    }
    platform::set_paused(paused);
}

/// 停止录制：先让平台后端停止采集并排空其内部队列，再等助手读取线程结束，
/// 最后关闭共享工作线程（排空已入队事件并落盘）。
pub fn stop(app: &AppHandle) {
    platform::stop(app);
    let state = app.state::<AppState>();
    let (stdin_opt, child_opt, reader_handle) = {
        let mut session = state.session.lock().unwrap();
        (
            session.stdin.take(),
            session.child.take(),
            session.reader_thread.take(),
        )
    };
    if let Some(mut stdin) = stdin_opt {
        let _ = stdin.write_all(b"stop\n");
        let _ = stdin.flush();
    }
    if let Some(mut child) = child_opt {
        // 给助手一点时间自行退出，否则强杀。
        let mut exited = false;
        for _ in 0..20 {
            if let Ok(Some(_)) = child.try_wait() {
                exited = true;
                break;
            }
            thread::sleep(Duration::from_millis(25));
        }
        if !exited {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    if let Some(handle) = reader_handle {
        let _ = handle.join();
    }
    shut_down_worker_locked(&state);
}

fn shut_down_worker_locked(state: &tauri::State<'_, AppState>) {
    let (tx, worker) = {
        let mut session = state.session.lock().unwrap();
        session.reader_alive.store(false, Ordering::SeqCst);
        ACTIVE_SESSION_ID.store(0, Ordering::SeqCst);
        (session.worker_tx.take(), session.worker_thread.take())
    };
    drop(tx);
    if let Some(handle) = worker {
        let _ = handle.join();
    }
}

fn shutdown_worker(app: &AppHandle) {
    let state = app.state::<AppState>();
    shut_down_worker_locked(&state);
}

/// 把已拉起的采集进程接入 Session，并在后台线程里解析其 stdout。
///
/// 平台后端拿到子进程后调用它即可。读取线程只负责解析与投递，
/// 真正的步骤判定、合并与写盘全部由共享工作线程串行完成。
pub(crate) fn run(
    app: AppHandle,
    project_id: String,
    child: Child,
    stdin: Option<ChildStdin>,
    stdout: ChildStdout,
) {
    let (reader_alive, session_id) = {
        let state = app.state::<AppState>();
        let mut session = state.session.lock().unwrap();
        session.child = Some(child);
        session.stdin = stdin;
        session.project_id = project_id.clone();
        session.reader_alive.store(true, Ordering::SeqCst);
        (session.reader_alive.clone(), session.session_id)
    };

    let reader_alive_for_thread = reader_alive.clone();
    let app_for_reader = app.clone();
    let project_for_reader = project_id.clone();
    let handle = thread::spawn(move || {
        let buf = BufReader::new(stdout);
        for line in buf.lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            match serde_json::from_str::<HelperEvent>(&line) {
                Ok(event) => {
                    submit_event(&app_for_reader, session_id, &project_for_reader, event);
                }
                Err(e) => {
                    let _ = app_for_reader.emit("sl://helper-error", format!("解析失败：{e}"));
                    let _ = app_for_reader.emit(
                        "sl://recording-status",
                        serde_json::json!({ "type": "error", "message": format!("采集事件解析失败：{e}") }),
                    );
                }
            }
        }
        reader_alive_for_thread.store(false, Ordering::SeqCst);
    });
    let state = app.state::<AppState>();
    let mut session = state.session.lock().unwrap();
    // 仅当仍属于同一会话时保存读取线程句柄。
    if session.session_id == session_id {
        session.reader_thread = Some(handle);
    }
}

/// 当前活跃录制会话代号（Windows 平台启动时用于把事件绑定到会话）。
pub(crate) fn active_session_id() -> Option<u64> {
    // 注意：该函数由平台后端在 `capture::start` 之后调用，此时会话已写入。
    // 使用全局静态避免在无 AppHandle 的钩子入口额外传递状态。
    ACTIVE_SESSION_ID.load(Ordering::SeqCst).into()
}

static ACTIVE_SESSION_ID: AtomicU64 = AtomicU64::new(0);

/// 投递平台事件到共享工作线程；会话不匹配、已暂停或队列已关闭时丢弃，
/// 并清理该事件已生成的截图，避免孤儿文件与串会话写入。
pub(crate) fn submit_event(
    app: &AppHandle,
    session_id: u64,
    project_id: &str,
    event: HelperEvent,
) -> bool {
    let state = app.state::<AppState>();
    let target = {
        let session = state.session.lock().unwrap();
        if session.session_id == session_id
            && session.project_id == project_id
            && session.reader_alive.load(Ordering::SeqCst)
        {
            session
                .worker_tx
                .clone()
                .map(|tx| (tx, session.paused.load(Ordering::SeqCst)))
        } else {
            None
        }
    };
    let Some((tx, paused)) = target else {
        cleanup_event_shot(app, project_id, &event);
        return false;
    };
    if paused && is_input_event(&event) {
        cleanup_event_shot(app, project_id, &event);
        return false;
    }
    match tx.send(WorkerMsg::Event(event)) {
        Ok(()) => true,
        Err(mpsc::SendError(msg)) => {
            if let WorkerMsg::Event(ev) = msg {
                cleanup_event_shot(app, project_id, &ev);
            }
            false
        }
    }
}

fn is_input_event(event: &HelperEvent) -> bool {
    matches!(
        event,
        HelperEvent::Click { .. }
            | HelperEvent::Key { .. }
            | HelperEvent::Scroll { .. }
            | HelperEvent::Selection { .. }
            | HelperEvent::TextSelect { .. }
            | HelperEvent::Zoom { .. }
            | HelperEvent::Drag { .. }
    )
}

fn event_shot_file(event: &HelperEvent) -> Option<&str> {
    match event {
        HelperEvent::Click { frame, .. }
        | HelperEvent::Key { frame, .. }
        | HelperEvent::Scroll { frame, .. }
        | HelperEvent::Selection { frame, .. }
        | HelperEvent::TextSelect { frame, .. }
        | HelperEvent::Zoom { frame, .. }
        | HelperEvent::Drag { frame, .. } => frame.as_deref(),
        _ => None,
    }
}

fn cleanup_event_shot(app: &AppHandle, project_id: &str, event: &HelperEvent) {
    if let Some(file) = event_shot_file(event) {
        let state = app.state::<AppState>();
        if let Ok(path) = state.store.shot_path(project_id, file) {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn cleanup_shot_file(app: &AppHandle, project_id: &str, file: &str) {
    let state = app.state::<AppState>();
    if let Ok(path) = state.store.shot_path(project_id, file) {
        let _ = std::fs::remove_file(path);
    }
}

/// 将手动步骤（如屏幕标注）投递到同一串行工作线程，保证与录制事件共享
/// 同一份内存文档与 StepRecorder，避免互相覆盖。
pub fn submit_manual_step(
    app: &AppHandle,
    project_id: &str,
    raw: RawClick,
    title: String,
    description: String,
    clear_annotation: bool,
) -> Result<ManualStepResult, String> {
    let state = app.state::<AppState>();
    let tx = {
        let session = state.session.lock().unwrap();
        if session.project_id != project_id
            || !session.reader_alive.load(Ordering::SeqCst)
        {
            return Err("当前未在录制中，请先开始录制后再保存步骤".into());
        }
        session
            .worker_tx
            .clone()
            .ok_or_else(|| "录制管线尚未就绪".to_string())?
    };
    let (reply_tx, reply_rx) = mpsc::sync_channel(1);
    tx.send(WorkerMsg::Manual {
        raw,
        title,
        description,
        clear_annotation,
        reply: reply_tx,
    })
    .map_err(|_| "录制管线已停止".to_string())?;
    reply_rx
        .recv_timeout(Duration::from_secs(8))
        .map_err(|_| "保存步骤超时".to_string())?
}

/// 会话开始时更新全局活跃会话代号（供 Windows 后端绑定事件）。
fn set_active_session_id(id: u64) {
    ACTIVE_SESSION_ID.store(id, Ordering::SeqCst);
}

/// 主动触发系统授权请求（平台另实现）。
pub fn request_permissions() {
    platform::request_permissions();
}

/// 平台级初始化（Windows 的 DPI 感知等），必须在创建窗口前调用。
pub fn init_process() {
    platform::init_process();
}

/// 让录制悬浮窗不出现在屏幕捕获/截图里（平台实现，macOS 为空操作）。
pub fn exclude_overlay_from_capture(title: &str) {
    platform::exclude_overlay_from_capture(title);
}

/// 供 AI 自动生成使用：截取指定点所在显示器的一帧。
///
/// 返回 `(截图文件名, 屏幕物理矩形, 屏幕序号, 缩放)`。
pub fn capture_for_automation(
    dir: &std::path::Path,
    point: Option<(i32, i32)>,
) -> Option<(String, Rect, u32, f64)> {
    platform::capture_for_automation(dir, point)
}

/// 被截取的目标窗口信息（屏幕物理像素坐标）。
#[derive(Debug, Clone)]
pub struct CapturedWindow {
    pub hwnd: isize,
    pub title: String,
    pub app_name: String,
    pub rect: Rect,
}

/// 智能窗口截图结果：`window` 为 None 表示目标为桌面，截取整屏。
#[derive(Debug, Clone)]
pub struct AutomationShot {
    pub file: String,
    pub frame: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    pub window: Option<CapturedWindow>,
}

/// 临时暂停录制输入事件（屏幕标注编辑期间避免把标注手势录入为步骤）。
pub fn set_input_suppressed(suppressed: bool) {
    platform::set_input_suppressed(suppressed);
}

/// 当前前台窗口句柄（根窗口）；无可用窗口时返回 None。
pub fn foreground_window_hwnd() -> Option<isize> {
    platform::foreground_window_hwnd()
}

/// 智能判断当前操作窗口并截图：
/// - 操作目标落在应用窗口内：只截取该窗口；
/// - 目标为桌面/无可归属应用窗口：截取整个显示器；
/// - `preferred_hwnd` 用于兜底（例如前台暂时回到 StepLens 自身窗口时沿用上一步目标窗口）。
pub fn capture_smart_for_automation(
    dir: &std::path::Path,
    point: Option<(i32, i32)>,
    preferred_hwnd: Option<isize>,
) -> Option<AutomationShot> {
    platform::capture_smart_for_automation(dir, point, preferred_hwnd)
}

/// 探测权限与后端可用性。`available` 表示采集后端本身是否就绪。
pub fn check_permissions(app: &AppHandle) -> HelperStatus {
    let available = platform::backend_available(app);
    let (ax, screen, input) = platform::permission_status();
    let granted = |b: bool| available && b;
    HelperStatus {
        ax: granted(ax),
        screen: granted(screen),
        input: granted(input),
        available,
    }
}

/// 共享工作线程的状态：持有当前会话的内存文档与待落盘标记。
struct WorkerState {
    app: AppHandle,
    project_id: String,
    doc: Option<Document>,
    dirty: bool,
    added: bool,
}

fn sanitize_target(target: &mut Option<TargetInfo>, redactions: &mut Vec<Rect>) {
    let Some(t) = target.as_mut() else { return };
    if privacy::looks_secret(&t.role, &t.name) {
        if redactions.is_empty() {
            if let Some(b) = t.bounds.filter(|b| !b.is_empty()) {
                redactions.push(b);
            }
        }
        t.name = "敏感输入框".into();
        t.description = "已隐藏的敏感控件".into();
        t.path = "已隐藏的敏感控件".into();
    }
}

impl WorkerState {
    fn ensure_doc(&mut self) -> Result<(), String> {
        if self.doc.is_none() {
            let state = self.app.state::<AppState>();
            let doc = state
                .store
                .load(&self.project_id)
                .map_err(|e| format!("读取录制文档失败：{e}"))?;
            self.doc = Some(doc);
        }
        Ok(())
    }

    fn drop_shot(&self, file: Option<&str>) {
        if let Some(f) = file {
            cleanup_shot_file(&self.app, &self.project_id, f);
        }
    }

    fn emit_error(&self, message: String) {
        let _ = self.app.emit(
            "sl://recording-status",
            serde_json::json!({ "type": "error", "message": message }),
        );
    }

    /// 将内存文档落盘（节流/批量后统一调用）；失败时保留 dirty 以便下次重试。
    fn flush(&mut self) -> Result<usize, String> {
        let Some(doc) = self.doc.as_ref() else {
            self.dirty = false;
            self.added = false;
            return Ok(0);
        };
        let count = doc.steps.len();
        let state = self.app.state::<AppState>();
        let _guard = state.doc_lock.lock().unwrap();
        match state.store.write_document(doc) {
            Ok(()) => {
                let emitted = self.added;
                self.dirty = false;
                self.added = false;
                if emitted {
                    let _ = self
                        .app
                        .emit("sl://step-added", serde_json::json!({ "count": count }));
                }
                Ok(count)
            }
            Err(e) => {
                let msg = format!("保存录制步骤失败：{e}");
                self.emit_error(msg.clone());
                Err(msg)
            }
        }
    }

    fn process_manual(
        &mut self,
        raw: RawClick,
        title: String,
        description: String,
        clear_annotation: bool,
        reply: mpsc::SyncSender<Result<ManualStepResult, String>>,
    ) {
        let result = (|| -> Result<ManualStepResult, String> {
            self.ensure_doc()?;
            let state = self.app.state::<AppState>();
            let idx = {
                let mut rec = state.recorder.lock().unwrap();
                let doc = self.doc.as_mut().unwrap();
                rec.push_click(doc, raw, &[])
                    .ok_or_else(|| "写入手动步骤失败".to_string())?
            };
            let (step_count, visible_steps) = {
                let doc = self.doc.as_mut().unwrap();
                if let Some(step) = doc.steps.get_mut(idx) {
                    step.kind = StepKind::Manual;
                    step.title = title;
                    step.description = description;
                    if clear_annotation {
                        step.annotation = None;
                        step.manual_annotations.clear();
                    }
                }
                doc.touch();
                (
                    doc.steps.len(),
                    doc.steps.iter().filter(|s| !s.hidden).count(),
                )
            };
            self.dirty = true;
            self.added = true;
            self.flush()?;
            Ok(ManualStepResult {
                step_index: idx,
                step_count,
                visible_steps,
            })
        })();
        let _ = reply.send(result);
    }

    fn process(&mut self, msg: WorkerMsg) {
        match msg {
            WorkerMsg::Event(event) => {
                if let Err(e) = self.apply_event(event) {
                    self.emit_error(e);
                }
            }
            WorkerMsg::Manual {
                raw,
                title,
                description,
                clear_annotation,
                reply,
            } => self.process_manual(raw, title, description, clear_annotation, reply),
        }
    }

    fn apply_event(&mut self, event: HelperEvent) -> Result<(), String> {
        let shot_file = event_shot_file(&event).map(|s| s.to_string());
        match event {
            HelperEvent::Started { ax_trusted, screen_trusted, screens } => {
                self.ensure_doc()?;
                {
                    let doc = self.doc.as_mut().unwrap();
                    doc.screens = screens
                        .iter()
                        .map(|s| ScreenInfo {
                            index: s.index,
                            scale_factor: s.scale,
                            x: s.x,
                            y: s.y,
                            w: s.w,
                            h: s.h,
                        })
                        .collect();
                }
                self.dirty = true;
                let _ = self.app.emit(
                    "sl://recording-status",
                    serde_json::json!({
                        "type": "started",
                        "axTrusted": ax_trusted,
                        "screenTrusted": screen_trusted,
                    }),
                );
            }
            HelperEvent::Click { kind, x, y, t, screen_index, scale, frame, frame_bounds, target, redact } => {
                let step_kind = match kind.as_str() {
                    "double" => StepKind::DoubleClick,
                    "right" => StepKind::RightClick,
                    _ => StepKind::Click,
                };
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    match frame_bounds.map(|r| r.to_rect()).filter(|r| !r.is_empty()) {
                        Some(r) => r,
                        None => match doc.screens.iter().find(|s| s.index == screen_index) {
                            Some(s) => s.bounds(),
                            None => {
                                self.drop_shot(shot_file.as_deref());
                                return Ok(());
                            }
                        },
                    }
                };
                let mut target_info = target.map(helper_target_to_target);
                let mut redactions: Vec<Rect> = redact.iter().map(|r| r.to_rect()).collect();
                sanitize_target(&mut target_info, &mut redactions);
                let click = RawClick {
                    kind: step_kind,
                    x,
                    y,
                    t_ms: t,
                    target: target_info,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: true,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_click(self.doc.as_mut().unwrap(), click, &redactions)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Key { combo, t, screen_index, scale, frame, frame_bounds } => {
                self.ensure_doc()?;
                let key = RawKey {
                    combo,
                    t_ms: t,
                    shot_file: frame,
                    frame_bounds: frame_bounds.map(|r| r.to_rect()).unwrap_or_default(),
                    screen_index,
                    scale_factor: scale,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_key(self.doc.as_mut().unwrap(), key)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Scroll { x, y, t, screen_index, scale, frame, frame_bounds } => {
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    match frame_bounds.map(|r| r.to_rect()).filter(|r| !r.is_empty()) {
                        Some(r) => r,
                        None => match doc.screens.iter().find(|s| s.index == screen_index) {
                            Some(s) => s.bounds(),
                            None => {
                                self.drop_shot(shot_file.as_deref());
                                return Ok(());
                            }
                        },
                    }
                };
                let click = RawClick {
                    kind: StepKind::Scroll,
                    x,
                    y,
                    t_ms: t,
                    target: None,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: true,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_click(self.doc.as_mut().unwrap(), click, &[])
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Selection { x, y, t, screen_index, scale, frame, frame_bounds, target, items } => {
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    frame_bounds
                        .map(|r| r.to_rect())
                        .filter(|r| !r.is_empty())
                        .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                        .unwrap_or_default()
                };
                let mut target_info = target.map(helper_target_to_target);
                let mut redactions: Vec<Rect> = Vec::new();
                sanitize_target(&mut target_info, &mut redactions);
                let raw = RawSelection {
                    x,
                    y,
                    t_ms: t,
                    items: items
                        .into_iter()
                        .map(|it| steplens_core::SelectionItem {
                            name: it.name,
                            role: it.role,
                            state: it.state,
                        })
                        .collect(),
                    target: target_info,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: true,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_selection(self.doc.as_mut().unwrap(), raw)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::TextSelect { x, y, t, screen_index, scale, frame, frame_bounds, target, text, rect } => {
                if text.trim().is_empty() {
                    self.drop_shot(shot_file.as_deref());
                    return Ok(());
                }
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    frame_bounds
                        .map(|r| r.to_rect())
                        .filter(|r| !r.is_empty())
                        .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                        .unwrap_or_default()
                };
                let text = if privacy::contains_sensitive_hint(&text) {
                    "[疑似敏感文本，已隐藏]".to_string()
                } else {
                    text
                };
                let mut target_info = target.map(helper_target_to_target);
                let mut redactions: Vec<Rect> = Vec::new();
                sanitize_target(&mut target_info, &mut redactions);
                let raw = RawTextSelect {
                    text,
                    rect: rect.map(|r| r.to_rect()),
                    x,
                    y,
                    t_ms: t,
                    target: target_info,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: false,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_text_select(self.doc.as_mut().unwrap(), raw)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Zoom { x, y, t, screen_index, scale, frame, frame_bounds, target, direction, method, delta } => {
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    frame_bounds
                        .map(|r| r.to_rect())
                        .filter(|r| !r.is_empty())
                        .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                        .unwrap_or_default()
                };
                let mut target_info = target.map(helper_target_to_target);
                let mut redactions: Vec<Rect> = Vec::new();
                sanitize_target(&mut target_info, &mut redactions);
                let raw = RawZoom {
                    direction,
                    method,
                    delta,
                    x,
                    y,
                    t_ms: t,
                    target: target_info,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: true,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_zoom(self.doc.as_mut().unwrap(), raw)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Drag { from_x, from_y, to_x, to_y, t, screen_index, scale, frame, frame_bounds, target } => {
                self.ensure_doc()?;
                let frame_rect = {
                    let doc = self.doc.as_ref().unwrap();
                    frame_bounds
                        .map(|r| r.to_rect())
                        .filter(|r| !r.is_empty())
                        .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                        .unwrap_or_default()
                };
                let mut target_info = target.map(helper_target_to_target);
                let mut redactions: Vec<Rect> = Vec::new();
                sanitize_target(&mut target_info, &mut redactions);
                let raw = RawDrag {
                    from_x,
                    from_y,
                    to_x,
                    to_y,
                    t_ms: t,
                    target: target_info,
                    shot_file: frame,
                    frame_bounds: frame_rect,
                    screen_index,
                    scale_factor: scale,
                    pre_action: false,
                };
                let added = {
                    let state = self.app.state::<AppState>();
                    let mut rec = state.recorder.lock().unwrap();
                    rec.push_drag(self.doc.as_mut().unwrap(), raw)
                };
                if added.is_some() {
                    self.dirty = true;
                    self.added = true;
                } else {
                    self.drop_shot(shot_file.as_deref());
                }
            }
            HelperEvent::Status { message } => {
                let _ = self.app.emit(
                    "sl://recording-status",
                    serde_json::json!({ "type": "status", "message": message }),
                );
            }
            HelperEvent::Error { message } => {
                let _ = self.app.emit(
                    "sl://recording-status",
                    serde_json::json!({ "type": "error", "message": message }),
                );
            }
            HelperEvent::Ended { reason } => {
                let _ = self.app.emit(
                    "sl://recording-status",
                    serde_json::json!({ "type": "ended", "reason": reason }),
                );
            }
        }
        Ok(())
    }
}

/// 串行工作线程主循环：按 FIFO 处理事件，短时间内的多条事件合并成一批后
/// 一次性落盘，减少整份文档的重复序列化；停止时排空队列并做最终 flush。
fn run_worker(
    app: AppHandle,
    project_id: String,
    _session_id: u64,
    rx: mpsc::Receiver<WorkerMsg>,
) {
    let mut ws = WorkerState {
        app,
        project_id,
        doc: None,
        dirty: false,
        added: false,
    };
    loop {
        match rx.recv_timeout(Duration::from_millis(180)) {
            Ok(first) => {
                ws.process(first);
                let mut processed = 1;
                while processed < 64 {
                    match rx.try_recv() {
                        Ok(msg) => {
                            ws.process(msg);
                            processed += 1;
                        }
                        Err(mpsc::TryRecvError::Empty) => break,
                        Err(mpsc::TryRecvError::Disconnected) => break,
                    }
                }
                if ws.dirty {
                    let _ = ws.flush();
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if ws.dirty {
                    let _ = ws.flush();
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                if ws.dirty {
                    let _ = ws.flush();
                }
                break;
            }
        }
    }
}

fn step_count(doc: &Document) -> serde_json::Value {
    serde_json::json!({ "count": doc.steps.len() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_target_masks_secret_control_and_adds_redaction() {
        let bounds = Rect::new(10.0, 20.0, 200.0, 32.0);
        let mut target = Some(TargetInfo {
            role: "UIA:50004".into(),
            name: "登录密码".into(),
            description: "密码".into(),
            path: "登录 > 登录密码".into(),
            bounds: Some(bounds),
        });
        let mut redactions = Vec::new();
        sanitize_target(&mut target, &mut redactions);
        let t = target.unwrap();
        assert_eq!(t.name, "敏感输入框");
        assert_eq!(t.path, "已隐藏的敏感控件");
        assert_eq!(redactions, vec![bounds]);
    }

    #[test]
    fn sanitize_target_keeps_normal_control_untouched() {
        let mut target = Some(TargetInfo {
            role: "UIA:50000".into(),
            name: "导出".into(),
            description: String::new(),
            path: "导出".into(),
            bounds: Some(Rect::new(1.0, 2.0, 30.0, 10.0)),
        });
        let mut redactions = Vec::new();
        sanitize_target(&mut target, &mut redactions);
        assert_eq!(target.as_ref().unwrap().name, "导出");
        assert!(redactions.is_empty());
    }

    #[test]
    fn input_event_detection_and_shot_file_extraction() {
        let click = HelperEvent::Click {
            kind: "click".into(),
            x: 1.0,
            y: 2.0,
            t: 3,
            screen_index: 0,
            scale: 1.0,
            frame: Some("s-1.png".into()),
            frame_bounds: None,
            target: None,
            redact: Vec::new(),
        };
        assert!(is_input_event(&click));
        assert_eq!(event_shot_file(&click), Some("s-1.png"));
        let status = HelperEvent::Status { message: "ok".into() };
        assert!(!is_input_event(&status));
        assert_eq!(event_shot_file(&status), None);
    }
}