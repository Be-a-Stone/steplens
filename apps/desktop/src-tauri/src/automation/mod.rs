//! AI 自动生成：LLM 规划 + 平台执行 + 逐步成文。
//!
//! 设计原则：
//! - 规划结果先通过 `AutoPlan::validate` 校验，执行前由前端要求用户确认。
//! - 执行使用与手动录制相同的 `StepRecorder` / 截屏 / Document 存储，保证
//!   生成结果可直接在编辑器里查看、编辑与导出。
//! - 平台能力全部隔离在 `platform` 子模块；非 Windows 明确返回“不支持”。

pub mod browser;
#[cfg(target_os = "windows")]
mod computer_use;
pub mod planner;
#[cfg(target_os = "windows")]
mod windows_cli;

#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod platform;
#[cfg(not(target_os = "windows"))]
#[path = "unsupported.rs"]
mod platform;

use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use steplens_core::automation::{AutoAction, AutoPlan};
use steplens_core::events::{RawClick, StepRecorder};
use steplens_core::settings::BrowserSolution;
use steplens_core::{Rect, StepKind, TargetInfo};

use crate::state::AppState;

/// 桌面步骤执行期间共享的上下文（当前由 computer-use 工具驱动的应用）。
#[derive(Default)]
pub struct DesktopState {
    pub active_app: Option<String>,
}

/// 单项屏幕操控环境检测结果。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvCheck {
    pub available: bool,
    pub name: String,
    pub path: Option<String>,
    pub version: Option<String>,
    pub message: String,
    pub hint: Option<String>,
}

impl EnvCheck {
    pub fn available(name: impl Into<String>, path: Option<String>, version: Option<String>, message: impl Into<String>) -> Self {
        EnvCheck {
            available: true,
            name: name.into(),
            path,
            version,
            message: message.into(),
            hint: None,
        }
    }

    pub fn unavailable(
        name: impl Into<String>,
        path: Option<String>,
        message: impl Into<String>,
        hint: Option<String>,
    ) -> Self {
        EnvCheck {
            available: false,
            name: name.into(),
            path,
            version: None,
            message: message.into(),
            hint,
        }
    }
}

/// 屏幕操控大类展示的两项环境检测结果。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenControlEnv {
    pub computer_use: EnvCheck,
    pub windows_cli: EnvCheck,
}

/// 检测 computer-use（agent-desktop）与 Windows CLI（wincli）是否可用。
pub fn check_screen_control_env() -> ScreenControlEnv {
    #[cfg(target_os = "windows")]
    {
        ScreenControlEnv {
            computer_use: computer_use::probe(),
            windows_cli: windows_cli::probe(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ScreenControlEnv {
            computer_use: EnvCheck::unavailable(
                "computer-use（agent-desktop）",
                None,
                "当前平台暂不支持屏幕操控环境检测（仅 Windows 可用）",
                None,
            ),
            windows_cli: EnvCheck::unavailable(
                "Windows CLI（wincli）",
                None,
                "当前平台暂不支持 Windows CLI 检测（仅 Windows 可用）",
                None,
            ),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StepContext {
    Desktop,
    Web,
}

/// 平台单一动作的执行结果。
pub struct Outcome {
    /// 若动作命中控件，返回其屏幕物理矩形，用于自动圈选。
    pub bounds: Option<Rect>,
    /// 若动作定位到某点，返回用于截图与标注的坐标。
    pub point: Option<(i32, i32)>,
}

#[derive(Debug)]
pub struct ExecError {
    pub kind: &'static str,
    pub message: String,
}

impl ExecError {
    pub fn new(kind: &'static str, message: impl Into<String>) -> Self {
        ExecError { kind, message: message.into() }
    }
}

static AUTOMATION_RUNNING: AtomicBool = AtomicBool::new(false);

pub fn platform_supported() -> bool {
    platform::supported()
}

pub fn is_running() -> bool {
    AUTOMATION_RUNNING.load(Ordering::SeqCst)
}

pub fn plan(
    requirement: &str,
    ai: &steplens_core::settings::AiSettings,
    network: &steplens_core::settings::NetworkSettings,
) -> Result<AutoPlan, String> {
    planner::plan(requirement, ai, network)
}

/// 供 MCP 服务调用：执行单个桌面/本机动作。
pub fn mcp_perform(action: &AutoAction) -> Result<Outcome, String> {
    let mut state = DesktopState::default();
    platform::perform(action, &mut state).map_err(|e| format!("{}: {}", e.kind, e.message))
}

/// 在后台线程执行计划；进度通过 `sl://auto-status` / `sl://step-added` 推送。
pub fn execute_plan(app: AppHandle, project_id: String, plan: AutoPlan) {
    AUTOMATION_RUNNING.store(true, Ordering::SeqCst);
    thread::spawn(move || {
        let result = run_plan(&app, &project_id, &plan);
        browser::close(&app);
        AUTOMATION_RUNNING.store(false, Ordering::SeqCst);
        if let Err(err) = result {
            eprintln!("自动生成失败：{}（{}）", err.message, err.kind);
            let _ = app.emit(
                "sl://auto-status",
                serde_json::json!({
                    "type": "error",
                    "kind": err.kind,
                    "message": err.message,
                    "projectId": project_id,
                }),
            );
        }
    });
}

fn run_plan(app: &AppHandle, project_id: &str, plan: &AutoPlan) -> Result<(), ExecError> {
    let state = app.state::<AppState>();
    // 与手动录制的串行工作线程、AI 文案写回互斥，避免整份文档互相覆盖。
    let _doc_guard = state.doc_lock.lock().unwrap();
    let mut doc = state
        .store
        .load(project_id)
        .map_err(|e| ExecError::new("storage", e.to_string()))?;
    doc.title = plan.title.clone();
    doc.touch();
    state
        .store
        .write_document(&doc)
        .map_err(|e| ExecError::new("storage", e.to_string()))?;

    let shots_dir = state
        .store
        .shots_dir(project_id)
        .map_err(|e| ExecError::new("storage", e.to_string()))?;
    std::fs::create_dir_all(&shots_dir).map_err(|e| ExecError::new("storage", e.to_string()))?;

    let mut recorder = StepRecorder::new();
    let total = plan.steps.len();
    // 每次任务从干净的内置浏览器开始。
    browser::close(app);
    std::thread::sleep(std::time::Duration::from_millis(180));
    let mut desktop = DesktopState::default();
    let mut context = StepContext::Desktop;
    let browser_solution = state.settings.lock().unwrap().browser;
    let require_browser_control = || -> Result<(), ExecError> {
        if browser_solution == BrowserSolution::System {
            let check = browser::probe_control(browser_solution);
            if !check.available {
                return Err(ExecError::new(
                    "browser_plugin_missing",
                    format!(
                        "{}。请在「设置 → AI 文案 → 浏览器」中改用内置浏览器，或安装控制扩展后重新检测。",
                        check.message
                    ),
                ));
            }
        }
        Ok(())
    };
    // 记录上一步的截图目标：None 表示尚未记录；Some(None) 表示桌面；Some(Some(w)) 表示应用窗口。
    let mut last_target: Option<Option<crate::capture::CapturedWindow>> = None;
    let _ = app.emit(
        "sl://auto-status",
        serde_json::json!({ "type": "started", "total": total, "projectId": project_id }),
    );

    for (i, step) in plan.steps.iter().enumerate() {
        let _ = app.emit(
            "sl://auto-status",
            serde_json::json!({
                "type": "step",
                "index": i + 1,
                "total": total,
                "title": step.title,
                "message": step.title,
                "projectId": project_id,
            }),
        );

        let outcome = match &step.action {
            AutoAction::OpenUrl { url } => {
                context = StepContext::Web;
                browser::open(app, url, browser_solution)
            }
            AutoAction::LaunchApp { .. } => {
                context = StepContext::Desktop;
                platform::perform(&step.action, &mut desktop)
            }
            AutoAction::ClickElement { name } if context == StepContext::Web => {
                require_browser_control()?;
                browser::click(app, name)
            }
            AutoAction::SetValue { name, value } if context == StepContext::Web => {
                require_browser_control()?;
                browser::set_value(app, name, value)
            }
            AutoAction::TypeText { text } if context == StepContext::Web => {
                require_browser_control()?;
                browser::focus_window(app).and_then(|_| {
                    platform::type_text_raw(text)?;
                    std::thread::sleep(std::time::Duration::from_millis(200));
                    browser::settle(app);
                    Ok(browser::active_element_outcome(app))
                })
            }
            AutoAction::PressKeys { keys } if context == StepContext::Web => {
                require_browser_control()?;
                browser::focus_window(app).and_then(|_| {
                    platform::press_keys_raw(keys)?;
                    std::thread::sleep(std::time::Duration::from_millis(450));
                    browser::settle(app);
                    Ok(browser::active_element_outcome(app))
                })
            }
            _ => platform::perform(&step.action, &mut desktop),
        }
        .map_err(|e| {
            ExecError::new(
                e.kind,
                format!("第 {} 步「{}」执行失败：{}", i + 1, step.title, e.message),
            )
        })?;

        let point = outcome.point;
        let preferred_hwnd = last_target
            .as_ref()
            .and_then(|t| t.as_ref().map(|w| w.hwnd));
        let shot = crate::capture::capture_smart_for_automation(&shots_dir, point, preferred_hwnd)
            .ok_or_else(|| ExecError::new("capture", format!("第 {} 步截图失败", i + 1)))?;
        let new_window = shot.window.clone();

        // 若目标窗口发生变化（含从桌面进入应用窗口），先记录一条明确的窗口切换步骤，
        // 并截取切换后的目标窗口。
        let switched_from: Option<Option<crate::capture::CapturedWindow>> = match (&last_target, &new_window) {
            (Some(Some(old)), Some(new)) if old.hwnd != new.hwnd => Some(Some(old.clone())),
            (Some(None), Some(_new)) => Some(None),
            _ => None,
        };
        if let (Some(prev), Some(new)) = (switched_from, new_window.as_ref()) {
            let (sw_title, sw_desc) = match prev {
                Some(old) => (
                    format!("切换到「{}」", new.title),
                    format!(
                        "窗口切换：从「{}」（{}）切换到「{}」（{}）。",
                        old.title, old.app_name, new.title, new.app_name
                    ),
                ),
                None => (
                    format!("切换到「{}」", new.title),
                    format!("窗口切换：从桌面切换到「{}」（{}）。", new.title, new.app_name),
                ),
            };
            let switch_shot = crate::capture::capture_smart_for_automation(
                &shots_dir,
                None,
                Some(new.hwnd),
            );
            let (sw_file, sw_frame, sw_index, sw_scale) = match switch_shot {
                Some(s) if s.window.is_some() => (s.file, s.frame, s.screen_index, s.scale_factor),
                _ => (shot.file.clone(), shot.frame, shot.screen_index, shot.scale_factor),
            };
            let sw_raw = RawClick {
                kind: StepKind::Manual,
                x: new.rect.x + new.rect.w / 2.0,
                y: new.rect.y + new.rect.h / 2.0,
                t_ms: now_ms(),
                target: Some(TargetInfo {
                    role: "window".into(),
                    name: new.title.clone(),
                    description: new.app_name.clone(),
                    path: format!("{} · {}", new.app_name, new.title),
                    bounds: Some(new.rect),
                }),
                shot_file: Some(sw_file),
                frame_bounds: sw_frame,
                screen_index: sw_index,
                scale_factor: sw_scale,
                pre_action: false,
            };
            if let Some(idx) = recorder.push_click(&mut doc, sw_raw, &[]) {
                doc.steps[idx].kind = StepKind::Manual;
                doc.steps[idx].title = sw_title;
                doc.steps[idx].description = sw_desc;
            }
            doc.touch();
            state
                .store
                .write_document(&doc)
                .map_err(|e| ExecError::new("storage", e.to_string()))?;
            let _ = app.emit("sl://step-added", serde_json::json!({ "count": doc.steps.len() }));
        }

        let file = shot.file;
        let frame = shot.frame;
        let screen_index = shot.screen_index;
        let scale = shot.scale_factor;
        let target_path = new_window
            .as_ref()
            .map(|w| format!("{} · {}", w.app_name, w.title))
            .unwrap_or_default();
        let (cx, cy) = match point {
            Some((x, y)) => (x as f64, y as f64),
            None => {
                if let Some(w) = &new_window {
                    (w.rect.x + w.rect.w / 2.0, w.rect.y + w.rect.h / 2.0)
                } else {
                    (frame.x + frame.w / 2.0, frame.y + frame.h / 2.0)
                }
            }
        };
        let raw = RawClick {
            kind: StepKind::Manual,
            x: cx,
            y: cy,
            t_ms: now_ms(),
            target: Some(TargetInfo {
                role: if new_window.is_some() { "window".into() } else { "desktop".into() },
                name: step.title.clone(),
                description: step.description.clone(),
                path: target_path,
                bounds: outcome.bounds,
            }),
            shot_file: Some(file),
            frame_bounds: frame,
            screen_index,
            scale_factor: scale,
            pre_action: false,
        };
        if let Some(idx) = recorder.push_click(&mut doc, raw, &[]) {
            doc.steps[idx].kind = StepKind::Manual;
            doc.steps[idx].title = step.title.clone();
            doc.steps[idx].description = step.description.clone();
        }
        last_target = Some(new_window);
        doc.touch();
        state
            .store
            .write_document(&doc)
            .map_err(|e| ExecError::new("storage", e.to_string()))?;
        let _ = app.emit("sl://step-added", serde_json::json!({ "count": doc.steps.len() }));

        if !AUTOMATION_RUNNING.load(Ordering::SeqCst) {
            break;
        }
    }

    browser::close(app);
    std::thread::sleep(std::time::Duration::from_millis(150));
    let _ = app.emit(
        "sl://auto-status",
        serde_json::json!({ "type": "done", "projectId": project_id, "total": total }),
    );
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
