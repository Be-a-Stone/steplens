//! macOS 捕获助手（Swift 可执行文件）的进程管理与事件解析。

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Emitter};
use tauri::Manager;

use crate::state::AppState;
use steplens_core::events::RawClick;
use steplens_core::{
    Document, Rect, ScreenInfo, StepKind, TargetInfo,
};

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

#[derive(Default)]
pub struct Session {
    pub child: Option<Child>,
    pub stdin: Option<ChildStdin>,
    pub project_id: String,
    pub reader_alive: Arc<AtomicBool>,
}

pub struct HelperStatus {
    pub ax: bool,
    pub screen: bool,
    pub input: bool,
    pub available: bool,
}

/// 助手的可执行文件路径，按优先级查找：
/// 1. `.app/Contents/Resources/steplens-helper`（打包后的正式位置）
/// 2. 构建期注入的 `src-tauri/resources/steplens-helper`（开发模式兜底）
pub fn helper_path(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("steplens-helper"));
    }
    let dev = env!("STEPLENS_HELPER_DEV");
    if !dev.is_empty() {
        candidates.push(PathBuf::from(dev));
    }

    for path in candidates {
        if !path.is_file() {
            continue;
        }
        ensure_executable(&path);
        if is_executable(&path) {
            return Some(path);
        }
    }
    None
}

#[cfg(unix)]
fn ensure_executable(path: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(path) {
        let mut perms = meta.permissions();
        if perms.mode() & 0o111 == 0 {
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
}

#[cfg(not(unix))]
fn ensure_executable(_path: &std::path::Path) {}

#[cfg(unix)]
fn is_executable(path: &std::path::Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(path: &std::path::Path) -> bool {
    path.is_file()
}

pub fn check_permissions(app: &AppHandle) -> HelperStatus {
    let Some(path) = helper_path(app) else {
        return HelperStatus { ax: false, screen: false, input: false, available: false };
    };
    let out = Command::new(path).arg("--check").output();
    match out {
        Ok(o) => {
            let text = String::from_utf8_lossy(&o.stdout).to_string();
            // 解析最后一行 JSON。
            let line = text.lines().rev().find(|l| l.contains("\"check\""));
            if let Some(line) = line {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
                    return HelperStatus {
                        ax: v["ax"].as_bool().unwrap_or(false),
                        screen: v["screen"].as_bool().unwrap_or(false),
                        input: v["input"].as_bool().unwrap_or(false),
                        available: true,
                    };
                }
            }
            HelperStatus { ax: false, screen: false, input: false, available: true }
        }
        Err(_) => HelperStatus { ax: false, screen: false, input: false, available: false },
    }
}

/// 启动录制助手，并在后台线程里持续解析其输出。
pub fn start(app: AppHandle, project_id: String) -> Result<(), String> {
    let path = helper_path(&app).ok_or_else(|| {
        "捕获助手不可用（资源未随包分发或非 macOS 构建）".to_string()
    })?;

    let shots = {
        let state = app.state::<AppState>();
        state.store.shots_dir(&project_id).map_err(|e| e.to_string())?
    };
    std::fs::create_dir_all(&shots).map_err(|e| e.to_string())?;

    let identifier = app.config().identifier.clone();

    let mut child = Command::new(path)
        .arg("--record")
        .arg(&shots)
        .arg(&identifier)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("启动捕获助手失败：{e}"))?;

    let stdout = child.stdout.take().ok_or("无法读取助手输出")?;
    let stdin = child.stdin.take();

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

    Ok(())
}

pub fn stop(app: &AppHandle) {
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

fn handle_event(app: &AppHandle, project_id: &str, event: HelperEvent) {
    let state = app.state::<AppState>();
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
            let frame_rect = frame_bounds.map(|r| r.to_rect()).unwrap_or_default();
            if frame_rect.is_empty() {
                return; // 没有截图就没有步骤（避免无图空步骤）
            }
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
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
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
            let frame_rect = frame_bounds.map(|r| r.to_rect()).unwrap_or_default();
            if frame_rect.is_empty() {
                return;
            }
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
            let mut doc = match state.store.load(project_id) {
                Ok(d) => d,
                Err(_) => return,
            };
            {
                let mut rec = state.recorder.lock().unwrap();
                rec.push_click(&mut doc, click, &[]);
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

