//! 录制中屏幕标注：截取当前屏幕，打开全屏标注窗口；保存后把带标注的画面
//! 作为当前录制文档的一个新步骤（“屏幕标注”）写入并关联截图。

use std::sync::atomic::Ordering;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use steplens_core::events::RawClick;
use steplens_core::{Rect, StepKind, TargetInfo};

use crate::state::AppState;

const WINDOW_LABEL: &str = "annotator";
const WINDOW_TITLE: &str = "StepLens 屏幕标注";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationContext {
    pub image_data_url: String,
    pub width: u32,
    pub height: u32,
    pub frame: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationSaveResult {
    pub step_index: usize,
    pub step_count: usize,
    pub visible_steps: usize,
    pub title: String,
}

static PENDING: Mutex<Option<AnnotationContext>> = Mutex::new(None);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 清理标注会话并恢复录制输入钩子。
pub fn cleanup() {
    PENDING.lock().unwrap().take();
    crate::capture::set_input_suppressed(false);
}

fn close_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(WINDOW_LABEL) {
        let _ = w.close();
    }
}

/// 取消或强制关闭标注窗口（录制结束时调用）。
pub fn cancel(app: &AppHandle) {
    cleanup();
    close_window(app);
}

/// 标注窗口被用户直接关闭（Alt+F4 等）时清理状态。
pub fn on_window_closed() {
    cleanup();
}

pub fn get_context() -> Result<AnnotationContext, String> {
    PENDING
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "当前没有进行中的屏幕标注会话".to_string())
}

fn recording_project(state: &AppState) -> Result<String, String> {
    let guard = state.session.lock().unwrap();
    if !guard.reader_alive.load(Ordering::SeqCst) || guard.project_id.trim().is_empty() {
        return Err("当前未在录制中，请先开始录制后再使用屏幕标注快捷键".into());
    }
    Ok(guard.project_id.clone())
}

/// 录制中启动屏幕标注：截取当前屏幕并打开全屏标注窗口。
pub fn open(app: &AppHandle, state: &AppState) -> Result<AnnotationContext, String> {
    recording_project(state)?;
    if let Some(existing) = PENDING.lock().unwrap().clone() {
        if let Some(w) = app.get_webview_window(WINDOW_LABEL) {
            let _ = w.show();
            let _ = w.set_focus();
        }
        return Ok(existing);
    }

    let dir = std::env::temp_dir().join("stepslens-annotation");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建标注临时目录失败：{e}"))?;
    let (file, frame, screen_index, scale_factor) =
        crate::capture::capture_for_automation(&dir, None).ok_or_else(|| "截取当前屏幕失败".to_string())?;
    let path = dir.join(&file);
    let bytes = std::fs::read(&path).map_err(|e| format!("读取屏幕截图失败：{e}"))?;
    let _ = std::fs::remove_file(&path);
    let width = frame.w.round().max(1.0) as u32;
    let height = frame.h.round().max(1.0) as u32;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);

    let ctx = AnnotationContext {
        image_data_url: format!("data:image/png;base64,{b64}"),
        width,
        height,
        frame,
        screen_index,
        scale_factor,
    };

    // 标注手势不应被录制钩子记录为新步骤。
    crate::capture::set_input_suppressed(true);
    *PENDING.lock().unwrap() = Some(ctx.clone());

    let mut builder = WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::App("index.html".into()))
        .title(WINDOW_TITLE)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .focused(true);
    if let Some(dir) = crate::webview_data_dir() {
        builder = builder.data_directory(dir);
    }
    let build = builder.build();
    let win = match build {
        Ok(w) => w,
        Err(e) => {
            cleanup();
            return Err(format!("创建屏幕标注窗口失败：{e}"));
        }
    };
    let _ = win.set_position(PhysicalPosition::new(frame.x.round() as i32, frame.y.round() as i32));
    let _ = win.set_size(PhysicalSize::new(width, height));
    let _ = win.show();
    let _ = win.set_focus();
    Ok(ctx)
}

/// 保存标注后的画面为当前录制文档的新步骤。
pub fn save(app: &AppHandle, state: &AppState, data_url: &str) -> Result<AnnotationSaveResult, String> {
    let ctx = get_context()?;
    let project_id = recording_project(state)?;
    let b64 = data_url
        .strip_prefix("data:image/png;base64,")
        .ok_or_else(|| "标注图片格式无效（需要 PNG Data URL）".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("解码标注图片失败：{e}"))?;
    if bytes.len() > 80 * 1024 * 1024 {
        return Err("标注图片过大，无法保存".into());
    }

    let shots_dir = state
        .store
        .shots_dir(&project_id)
        .map_err(|e| format!("读取项目截图目录失败：{e}"))?;
    std::fs::create_dir_all(&shots_dir).map_err(|e| format!("创建截图目录失败：{e}"))?;
    let file_name = format!("anno-{}.png", now_ms());
    std::fs::write(shots_dir.join(&file_name), &bytes).map_err(|e| format!("保存标注截图失败：{e}"))?;

    let mut doc = state
        .store
        .load(&project_id)
        .map_err(|e| format!("读取录制文档失败：{e}"))?;
    let (cx, cy) = (ctx.frame.x + ctx.frame.w / 2.0, ctx.frame.y + ctx.frame.h / 2.0);
    let raw = RawClick {
        kind: StepKind::Manual,
        x: cx,
        y: cy,
        t_ms: now_ms(),
        target: Some(TargetInfo {
            role: "annotation".into(),
            name: "屏幕标注".into(),
            description: "录制中对当前屏幕的标注".into(),
            path: String::new(),
            bounds: None,
        }),
        shot_file: Some(file_name),
        frame_bounds: ctx.frame,
        screen_index: ctx.screen_index,
        scale_factor: ctx.scale_factor,
        pre_action: false,
    };
    let idx = {
        let mut recorder = state.recorder.lock().unwrap();
        recorder
            .push_click(&mut doc, raw, &[])
            .ok_or_else(|| "写入屏幕标注步骤失败".to_string())?
    };
    if let Some(step) = doc.steps.get_mut(idx) {
        step.kind = StepKind::Manual;
        step.title = "屏幕标注".into();
        step.description = "录制中对当前屏幕的标注说明。".into();
        step.annotation = None;
        step.manual_annotations.clear();
    }
    doc.touch();
    state
        .store
        .write_document(&doc)
        .map_err(|e| format!("保存录制文档失败：{e}"))?;
    let visible_steps = doc.steps.iter().filter(|s| !s.hidden).count();
    let _ = app.emit("sl://step-added", serde_json::json!({ "count": doc.steps.len() }));
    let _ = app.emit(
        "sl://annotation-status",
        serde_json::json!({
            "type": "saved",
            "message": format!("屏幕标注已保存为第 {visible_steps} 步"),
            "stepCount": doc.steps.len(),
        }),
    );
    cleanup();
    close_window(app);
    Ok(AnnotationSaveResult {
        step_index: idx,
        step_count: doc.steps.len(),
        visible_steps,
        title: "屏幕标注".into(),
    })
}
