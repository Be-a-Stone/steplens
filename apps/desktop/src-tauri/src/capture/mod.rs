//! 采集层：平台无关的事件管线 + 按平台分派的采集后端。
//!
//! 目录划分：
//!   - 本文件（共享）：Session、NDJSON 读取循环、事件 → 文档（`handle_event`）
//!   - `capture/macos/`：Swift 助手子进程 + 三权限 FFI
//!   - `capture/windows/`：Windows 原生采集后端（录制待实现）
//!
//! 两个平台只需产出同形的 [`HelperEvent`]（NDJSON），产品逻辑完全不动。

// Windows 采集后端尚未产出事件，共享的解析/处理逻辑暂未被引用。
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::{AppHandle, Emitter};
use tauri::Manager;

use crate::state::AppState;
use steplens_core::events::{RawClick, RawDrag, RawSelection, RawTextSelect, RawZoom};
use steplens_core::{Document, Rect, ScreenInfo, StepKind, TargetInfo};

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

/// 启动录制：交给平台后端真正拉起采集源。
pub fn start(app: AppHandle, project_id: String) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        let base = state
            .store
            .load(&project_id)
            .map(|d| d.steps.len())
            .unwrap_or(0);
        let mut session = state.session.lock().unwrap();
        session.paused.store(false, Ordering::SeqCst);
        session.started_at_ms = epoch_ms();
        session.paused_at_ms = None;
        session.paused_total_ms = 0;
        session.start_step_count = base;
    }
    platform::set_paused(false);
    platform::start(app, project_id)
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

/// 停止录制：先让平台后端停止采集，再清理可能存在的子进程。
pub fn stop(app: &AppHandle) {
    platform::stop(app);
    let state = app.state::<AppState>();
    let mut session = state.session.lock().unwrap();
    if let Some(mut stdin) = session.stdin.take() {
        let _ = stdin.write_all(b"stop\n");
        let _ = stdin.flush();
    }
    if let Some(mut child) = session.child.take() {
        // 给助手一点时间自行退出，否则强杀。
        for _ in 0..20 {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(25));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// 把已拉起的采集进程接入 Session，并在后台线程里解析其 stdout。
///
/// 平台后端拿到子进程后调用它即可，事件处理逻辑在此统一完成。
pub(crate) fn run(
    app: AppHandle,
    project_id: String,
    child: Child,
    stdin: Option<ChildStdin>,
    stdout: ChildStdout,
) {
    let reader_alive = {
        let state = app.state::<AppState>();
        let mut session = state.session.lock().unwrap();
        session.child = Some(child);
        session.stdin = stdin;
        session.project_id = project_id.clone();
        session.reader_alive.store(true, Ordering::SeqCst);
        session.reader_alive.clone()
    };

    let reader_alive_for_thread = reader_alive.clone();
    thread::spawn(move || {
        let buf = BufReader::new(stdout);
        for line in buf.lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() {
                continue;
            }
            match serde_json::from_str::<HelperEvent>(&line) {
                Ok(event) => handle_event(&app, &project_id, event),
                Err(e) => {
                    let _ = app.emit("sl://helper-error", format!("解析失败：{e}"));
                }
            }
        }
        reader_alive_for_thread.store(false, Ordering::SeqCst);
    });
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

pub(crate) fn handle_event(app: &AppHandle, project_id: &str, event: HelperEvent) {
    let state = app.state::<AppState>();
    if matches!(
        event,
        HelperEvent::Click { .. }
            | HelperEvent::Key { .. }
            | HelperEvent::Scroll { .. }
            | HelperEvent::Selection { .. }
            | HelperEvent::TextSelect { .. }
            | HelperEvent::Zoom { .. }
            | HelperEvent::Drag { .. }
    ) {
        let paused = state.session.lock().unwrap().paused.load(Ordering::SeqCst);
        if paused {
            return;
        }
    }
    match event {
        HelperEvent::Started { ax_trusted, screen_trusted, screens } => {
            if let Ok(mut doc) = state.store.load(project_id) {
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
                let _ = state.store.write_document(&doc);
            }
            let _ = app.emit(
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
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            // 截图缺失时用该屏幕的虚拟边界兜底，保证"每次点击都成步"。
            // 只有当既没有帧边界、文档里也找不到该屏幕信息时才放弃。
            let frame_rect = match frame_bounds.map(|r| r.to_rect()).filter(|r| !r.is_empty()) {
                Some(r) => r,
                None => match doc.screens.iter().find(|s| s.index == screen_index) {
                    Some(s) => s.bounds(),
                    None => return,
                },
            };
            let target_info = target.map(|t| TargetInfo {
                role: t.role,
                name: t.name,
                description: t.description,
                path: t.path,
                bounds: t.bounds.map(|b| b.to_rect()),
            });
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
            let redactions: Vec<Rect> = redact.iter().map(|r| r.to_rect()).collect();
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_click(&mut doc, click, &redactions);
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Key { combo, t, screen_index, scale, frame, frame_bounds } => {
            let key = steplens_core::events::RawKey {
                combo,
                t_ms: t,
                shot_file: frame,
                frame_bounds: frame_bounds.map(|r| r.to_rect()).unwrap_or_default(),
                screen_index,
                scale_factor: scale,
            };
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_key(&mut doc, key);
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Scroll { x, y, t, screen_index, scale, frame, frame_bounds } => {
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            // 截图缺失时用屏幕边界兜底，保证每次滚动也成步。
            let frame_rect = match frame_bounds.map(|r| r.to_rect()).filter(|r| !r.is_empty()) {
                Some(r) => r,
                None => match doc.screens.iter().find(|s| s.index == screen_index) {
                    Some(s) => s.bounds(),
                    None => return,
                },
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
                let mut rec = state.recorder.lock().unwrap();
                rec.push_click(&mut doc, click, &[])
            };
            // 连滚合并会返回 None：不写盘、不通知前端，避免刷新风暴。
            if added.is_none() {
                return;
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Selection { x, y, t, screen_index, scale, frame, frame_bounds, target, items } => {
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            let frame_rect = frame_bounds
                .map(|r| r.to_rect())
                .filter(|r| !r.is_empty())
                .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                .unwrap_or_default();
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
                target: target.map(helper_target_to_target),
                shot_file: frame,
                frame_bounds: frame_rect,
                screen_index,
                scale_factor: scale,
                pre_action: true,
            };
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_selection(&mut doc, raw);
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::TextSelect { x, y, t, screen_index, scale, frame, frame_bounds, target, text, rect } => {
            if text.trim().is_empty() {
                return;
            }
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            let frame_rect = frame_bounds
                .map(|r| r.to_rect())
                .filter(|r| !r.is_empty())
                .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                .unwrap_or_default();
            let raw = RawTextSelect {
                text,
                rect: rect.map(|r| r.to_rect()),
                x,
                y,
                t_ms: t,
                target: target.map(helper_target_to_target),
                shot_file: frame,
                frame_bounds: frame_rect,
                screen_index,
                scale_factor: scale,
                pre_action: false,
            };
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_text_select(&mut doc, raw);
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Zoom { x, y, t, screen_index, scale, frame, frame_bounds, target, direction, method, delta } => {
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            let frame_rect = frame_bounds
                .map(|r| r.to_rect())
                .filter(|r| !r.is_empty())
                .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                .unwrap_or_default();
            let raw = RawZoom {
                direction,
                method,
                delta,
                x,
                y,
                t_ms: t,
                target: target.map(helper_target_to_target),
                shot_file: frame,
                frame_bounds: frame_rect,
                screen_index,
                scale_factor: scale,
                pre_action: true,
            };
            let added = {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_zoom(&mut doc, raw)
            };
            if added.is_none() {
                return;
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Drag { from_x, from_y, to_x, to_y, t, screen_index, scale, frame, frame_bounds, target } => {
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            let frame_rect = frame_bounds
                .map(|r| r.to_rect())
                .filter(|r| !r.is_empty())
                .or_else(|| doc.screens.iter().find(|s| s.index == screen_index).map(|s| s.bounds()))
                .unwrap_or_default();
            let raw = RawDrag {
                from_x,
                from_y,
                to_x,
                to_y,
                t_ms: t,
                target: target.map(helper_target_to_target),
                shot_file: frame,
                frame_bounds: frame_rect,
                screen_index,
                scale_factor: scale,
                pre_action: false,
            };
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_drag(&mut doc, raw);
            }
            let _ = state.store.write_document(&doc);
            let _ = app.emit("sl://step-added", step_count(&doc));
        }
        HelperEvent::Status { message } => {
            let _ = app.emit("sl://recording-status", serde_json::json!({ "type": "status", "message": message }));
        }
        HelperEvent::Error { message } => {
            let _ = app.emit("sl://recording-status", serde_json::json!({ "type": "error", "message": message }));
        }
        HelperEvent::Ended { reason } => {
            let _ = app.emit("sl://recording-status", serde_json::json!({ "type": "ended", "reason": reason }));
        }
    }
}

fn step_count(doc: &Document) -> serde_json::Value {
    serde_json::json!({ "count": doc.steps.len() })
}