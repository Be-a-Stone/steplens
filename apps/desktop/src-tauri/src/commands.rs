//! 前端可调用的 Tauri 命令。所有命令只做薄封装，逻辑尽量下沉到 core。

use std::path::PathBuf;

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::capture;
use crate::state::AppState;
use steplens_core::export::{to_html, to_markdown};
use steplens_core::{Annotation, AnnotationType, Document, ProjectSummary, Rect, Redaction};

type R<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionReport {
    pub ax: bool,
    pub screen: bool,
    pub input: bool,
    pub available: bool,
    /// 当前平台标识，前端据此调整权限文案（"macos" | "windows" | ...）。
    pub platform: String,
}

fn platform_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "unknown"
    }
}

#[tauri::command]
pub fn check_permissions(app: AppHandle) -> PermissionReport {
    let s = capture::check_permissions(&app);
    PermissionReport {
        ax: s.ax,
        screen: s.screen,
        input: s.input,
        available: s.available,
        platform: platform_name().to_string(),
    }
}

/// 主动请求系统授权（屏幕录制 / 输入监控会弹系统提示并自动登记）。
#[tauri::command]
pub fn request_permissions() -> R<()> {
    capture::request_permissions();
    Ok(())
}

#[tauri::command]
pub fn open_permission_settings() -> R<()> {
    #[cfg(target_os = "macos")]
    {
        // 逐个打开系统设置里对应的隐私页面。
        let _ = std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
            .spawn();
    }
    Ok(())
}

/// 打开指定权限对应的系统设置页面（ax / screen / input）。
#[tauri::command]
pub fn open_permission_page(kind: String) -> R<()> {
    #[cfg(target_os = "macos")]
    {
        let anchor = match kind.as_str() {
            "ax" => "Privacy_Accessibility",
            "input" => "Privacy_ListenEvent",
            _ => "Privacy_ScreenCapture",
        };
        let url = format!("x-apple.systempreferences:com.apple.preference.security?{anchor}");
        std::process::Command::new("open").arg(url).spawn().map_err(err)?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = kind;
    }
    Ok(())
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> R<()> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("只允许打开 http(s) 链接".into());
    }
    // 用 opener 插件跨平台打开，避免依赖 macOS 的 `open` 命令。
    app.opener().open_url(url, None::<&str>).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn list_projects(state: State<AppState>) -> R<Vec<ProjectSummary>> {
    state.store.list().map_err(err)
}

#[tauri::command]
pub fn create_project(state: State<AppState>, title: String) -> R<Document> {
    let title = if title.trim().is_empty() { "未命名文档".to_string() } else { title.trim().to_string() };
    let doc = Document::new(title);
    state.store.create(doc).map_err(err)
}

#[tauri::command]
pub fn load_project(state: State<AppState>, id: String) -> R<Document> {
    state.store.load(&id).map_err(err)
}

#[tauri::command]
pub fn save_project(state: State<AppState>, doc: Document) -> R<()> {
    let mut doc = doc;
    doc.touch();
    state.store.write_document(&doc).map_err(err)
}

#[tauri::command]
pub fn delete_project(state: State<AppState>, id: String) -> R<()> {
    state.store.delete(&id).map_err(err)
}

/// 截图转 data URL 供前端 <img> 直接显示。
#[tauri::command]
pub fn read_shot(state: State<AppState>, id: String, file: String) -> R<String> {
    let bytes = state.store.read_shot(&id, &file).map_err(err)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/png;base64,{b64}"))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RectInput {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl From<RectInput> for Rect {
    fn from(r: RectInput) -> Self {
        Rect::new(r.x, r.y, r.w, r.h)
    }
}

#[tauri::command]
pub fn add_annotation(state: State<AppState>, id: String, step_id: String, rect: RectInput, ellipse: bool) -> R<Document> {
    let mut doc = state.store.load(&id).map_err(err)?;
    let step = doc.find_step_mut(&step_id).ok_or("步骤不存在")?;
    step.manual_annotations.push(Annotation {
        id: uuid_like(),
        kind: if ellipse { AnnotationType::Ellipse } else { AnnotationType::Rect },
        r: Rect::from(rect),
        confidence: 1.0,
    });
    doc.touch();
    state.store.write_document(&doc).map_err(err)?;
    Ok(doc)
}

#[tauri::command]
pub fn add_redaction(state: State<AppState>, id: String, step_id: String, rect: RectInput) -> R<Document> {
    let mut doc = state.store.load(&id).map_err(err)?;
    let step = doc.find_step_mut(&step_id).ok_or("步骤不存在")?;
    step.redactions.push(Redaction {
        id: uuid_like(),
        r: Rect::from(rect),
        kind: steplens_core::RedactionKind::Blur,
    });
    doc.touch();
    state.store.write_document(&doc).map_err(err)?;
    Ok(doc)
}

#[tauri::command]
pub fn clear_annotations(state: State<AppState>, id: String, step_id: String) -> R<Document> {
    let mut doc = state.store.load(&id).map_err(err)?;
    let step = doc.find_step_mut(&step_id).ok_or("步骤不存在")?;
    step.manual_annotations.clear();
    step.redactions.clear();
    doc.touch();
    state.store.write_document(&doc).map_err(err)?;
    Ok(doc)
}

/// 通过 id 生成标注 id（与 core 的 uuid 一致风格）。
fn uuid_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("m-{n:x}")
}

#[tauri::command]
pub fn start_recording(app: AppHandle, state: State<AppState>, project_id: String) -> R<()> {
    // 录制前清空 reader 状态与计数器。
    state.recorder.lock().unwrap().reset();
    capture::start(app, project_id)
}

#[tauri::command]
pub fn stop_recording(app: AppHandle) -> R<()> {
    capture::stop(&app);
    Ok(())
}

#[tauri::command]
pub fn recording_active(state: State<AppState>) -> bool {
    state.session.lock().unwrap().reader_alive.load(std::sync::atomic::Ordering::SeqCst)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub dir: String,
    pub html: String,
    pub markdown: String,
}

/// 导出到用户选择的目录，返回生成的文件路径。
#[tauri::command]
pub fn export_project(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    dir: String,
    format: String,
) -> R<ExportResult> {
    let doc = state.store.load(&id).map_err(err)?;
    let base = PathBuf::from(&dir);
    std::fs::create_dir_all(&base).map_err(err)?;

    // 拷贝截图到导出目录的 shots/。
    state.store.copy_shots_into(&id, &base).map_err(err)?;

    let safe_title = sanitize(&doc.title);
    let html_path = base.join(format!("{safe_title}.html"));
    let md_path = base.join(format!("{safe_title}.md"));

    let mut result = ExportResult {
        dir: base.display().to_string(),
        html: html_path.display().to_string(),
        markdown: md_path.display().to_string(),
    };

    if format == "html" || format == "both" {
        std::fs::write(&html_path, to_html(&doc)).map_err(err)?;
    } else {
        result.html = String::new();
    }
    if format == "markdown" || format == "both" || format == "md" {
        std::fs::write(&md_path, to_markdown(&doc)).map_err(err)?;
    } else {
        result.markdown = String::new();
    }

    // 打开导出文件夹。
    let _ = app.opener().open_path(base.display().to_string(), None::<&str>);
    Ok(result)
}

fn sanitize(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() { "StepLens 文档".into() } else { trimmed }
}