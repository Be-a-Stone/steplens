//! 前端可调用的 Tauri 命令。所有命令只做薄封装，逻辑尽量下沉到 core。

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::capture;
use crate::state::AppState;
#[cfg(not(feature = "portable"))]
use steplens_core::automation::AutoPlan;
use steplens_core::export::{to_docx, to_html, to_markdown, to_pdf};
use steplens_core::{Annotation, AnnotationType, Document, ProjectSummary, Rect, Redaction, Settings};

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

/// 在系统文件管理器中打开导出结果：目录直接打开，文件则打开其所在目录。
#[tauri::command]
pub fn reveal_path(app: AppHandle, path: String) -> R<()> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("路径不存在".into());
    }
    let target = if p.is_dir() {
        p
    } else {
        p.parent().map(|x| x.to_path_buf()).unwrap_or(p)
    };
    app.opener()
        .open_path(target.display().to_string(), None::<&str>)
        .map_err(err)?;
    Ok(())
}

/// 用系统默认程序打开本地文件（例如插件生成的 HTML 预览）。
#[tauri::command]
pub fn open_path(app: AppHandle, path: String) -> R<()> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("路径不存在".into());
    }
    app.opener()
        .open_path(p.display().to_string(), None::<&str>)
        .map_err(err)?;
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
    let _guard = state.doc_lock.lock().unwrap();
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
    let _guard = state.doc_lock.lock().unwrap();
    state.store.write_document(&doc).map_err(err)
}

#[tauri::command]
pub fn delete_project(state: State<AppState>, id: String) -> R<()> {
    let _guard = state.doc_lock.lock().unwrap();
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
    let _guard = state.doc_lock.lock().unwrap();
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
    let _guard = state.doc_lock.lock().unwrap();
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
    let _guard = state.doc_lock.lock().unwrap();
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

#[cfg(not(feature = "portable"))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlanPreview {
    pub plan: AutoPlan,
    pub requires_confirmation: bool,
}

/// 用 LLM 把需求转为执行计划（不执行）。失败时返回明确错误。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub async fn plan_auto_generate(app: AppHandle, requirement: String) -> R<AutoPlanPreview> {
    let (ai, network) = {
        let st = app.state::<AppState>();
        let s = st.settings.lock().unwrap();
        (s.ai.clone(), s.network.clone())
    };
    let plan = tauri::async_runtime::spawn_blocking(move || {
        crate::automation::plan(&requirement, &ai, &network)
    })
        .await
        .map_err(|e| e.to_string())??;
    let requires_confirmation = plan.requires_confirmation();
    Ok(AutoPlanPreview { plan, requires_confirmation })
}

/// 用户确认后执行计划：创建文档并在后台逐步生成，返回项目 id。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn run_auto_generate(app: AppHandle, state: State<AppState>, plan: AutoPlan) -> R<String> {
    if !crate::automation::platform_supported() {
        return Err("当前平台暂不支持 AI 自动生成（本轮仅支持 Windows）".into());
    }
    plan.validate()?;
    if crate::automation::is_running() {
        return Err("已有自动生成任务正在执行".into());
    }
    let title = if plan.title.trim().is_empty() {
        "AI 生成教程".to_string()
    } else {
        plan.title.trim().to_string()
    };
    let created = state.store.create(Document::new(title)).map_err(err)?;
    let id = created.id.clone();
    crate::automation::execute_plan(app, id.clone(), plan);
    Ok(id)
}

/// 快速安装并自动配置屏幕操控工具（computer_use / windows_cli），进度通过事件推送。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub async fn install_screen_tool(
    app: AppHandle,
    state: State<'_, AppState>,
    tool: String,
) -> R<crate::tool_install::InstallResult> {
    let network = state.settings.lock().unwrap().network.clone();
    let emit_app = app.clone();
    let tool_for_emit = tool.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let progress_app = emit_app.clone();
        crate::tool_install::install_tool(
            &tool_for_emit,
            &move |p| {
                let _ = progress_app.emit("sl://tool-install-progress", p);
            },
            &network,
        )
    })
    .await
    .map_err(|e| e.to_string())?;
    match &result {
        Ok(r) => {
            let _ = app.emit(
                "sl://tool-install-progress",
                crate::tool_install::InstallProgress {
                    tool: tool.clone(),
                    phase: "done".into(),
                    message: r.message.clone(),
                    percent: 100,
                    done: true,
                    ok: Some(true),
                    path: r.path.clone(),
                    version: r.version.clone(),
                    error: None,
                },
            );
        }
        Err(e) => {
            let _ = app.emit(
                "sl://tool-install-progress",
                crate::tool_install::InstallProgress {
                    tool: tool.clone(),
                    phase: "error".into(),
                    message: e.clone(),
                    percent: 0,
                    done: true,
                    ok: Some(false),
                    path: None,
                    version: None,
                    error: Some(e.clone()),
                },
            );
        }
    }
    result
}

/// MCP 服务状态与连接配置。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn mcp_status() -> crate::mcp::McpStatus {
    crate::mcp::status()
}

/// 启动 MCP 服务（仅监听本机回环地址）。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn mcp_start() -> R<crate::mcp::McpStatus> {
    crate::mcp::start(None)
}

/// 停止 MCP 服务。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn mcp_stop() -> crate::mcp::McpStatus {
    crate::mcp::stop()
}

/// 复制 MCP 连接配置到系统剪贴板。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn mcp_copy_config() -> R<()> {
    let cfg = crate::mcp::status().config_json;
    crate::clipboard::copy_text(&cfg)
}

/// 复制任意文本到系统剪贴板（文档分享等）。
#[tauri::command]
pub fn copy_text(text: String) -> R<()> {
    crate::clipboard::copy_text(&text)
}

/// 录制中打开屏幕标注窗口：截取当前屏幕并返回标注上下文。
#[tauri::command]
pub fn open_annotation(
    app: AppHandle,
    state: State<AppState>,
) -> R<crate::annotation::AnnotationContext> {
    crate::annotation::open(&app, &state)
}

/// 标注窗口读取当前标注图片与屏幕元数据。
#[tauri::command]
pub fn get_annotation_context() -> R<crate::annotation::AnnotationContext> {
    crate::annotation::get_context()
}

/// 保存标注画面为当前录制文档的新步骤。
#[tauri::command]
pub fn save_annotation(
    app: AppHandle,
    state: State<AppState>,
    data_url: String,
) -> R<crate::annotation::AnnotationSaveResult> {
    crate::annotation::save(&app, &state, &data_url)
}

/// 取消屏幕标注并关闭标注窗口。
#[tauri::command]
pub fn cancel_annotation(app: AppHandle) -> R<()> {
    crate::annotation::cancel(&app);
    Ok(())
}

/// 版本检测页：返回当前版本号与运行形态（安装版 / 便携版）。
#[tauri::command]
pub fn get_app_version() -> crate::update::AppVersionInfo {
    crate::update::app_version_info()
}

/// 关于页 / 诊断信息：运行形态、构建变体与各类数据路径。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataInfo {
    pub current_version: String,
    pub edition: crate::update::Edition,
    pub build_variant: String,
    pub exe_path: String,
    pub data_dir: String,
    pub default_data_dir: String,
    pub configured_data_dir: Option<String>,
    pub projects_dir: String,
    pub settings_path: String,
    pub plugins_path: String,
    pub webview_data_dir: Option<String>,
}

#[tauri::command]
pub fn get_data_info(state: State<AppState>) -> DataInfo {
    let path_string = |p: &std::path::Path| p.to_string_lossy().to_string();
    // 首次启动时数据目录可能尚未创建；这里确保目录存在，便于「打开数据目录」。
    let _ = std::fs::create_dir_all(&state.data_dir);
    let default_base = crate::data_base_dir();
    let configured = crate::read_configured_data_dir(&default_base);
    DataInfo {
        current_version: crate::update::current_version(),
        edition: crate::update::detect_edition(),
        build_variant: crate::build_variant().to_string(),
        exe_path: std::env::current_exe()
            .map(|p| path_string(&p))
            .unwrap_or_default(),
        data_dir: path_string(&state.data_dir),
        default_data_dir: path_string(&default_base),
        configured_data_dir: configured,
        projects_dir: path_string(state.store.root()),
        settings_path: path_string(&state.settings_path),
        plugins_path: path_string(&state.plugins_path),
        webview_data_dir: crate::webview_data_dir().map(|p| path_string(&p)),
    }
}

/// 校验用户选择的数据目录是否可用（存在、可写、非当前/父子目录）。
#[tauri::command]
pub fn validate_data_dir(
    state: State<AppState>,
    path: String,
) -> crate::data_storage::DataDirValidation {
    crate::data_storage::validate_target(&state.data_dir, &crate::data_base_dir(), &path)
}

/// 保存数据目录设置；可选择把现有数据迁移到新目录，重启后生效。
#[tauri::command]
pub async fn set_data_dir(
    state: State<'_, AppState>,
    path: String,
    migrate: bool,
) -> R<crate::data_storage::DataDirChangeResult> {
    let current = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let default_base = crate::data_base_dir();
        crate::data_storage::apply_change(&current, &default_base, &path, migrate, |target| {
            crate::write_data_location(&default_base, target)
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 重启应用（数据目录等需要重启后生效的设置）。
#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.request_restart();
}

/// 检查更新：安装版与便携版均只读请求 GitHub Releases 比较版本，便携版返回便携版资产链接。
#[tauri::command]
pub async fn check_update(state: State<'_, AppState>) -> R<crate::update::UpdateCheck> {
    let network = state.settings.lock().unwrap().network.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let edition = crate::update::detect_edition();
        crate::update::check_update(edition, &network)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 下载指定版本的安装包（实时推送进度），下载完成后在 Windows 安装版上自动静默安装并重启。
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: String,
) -> R<String> {
    if crate::update::detect_edition() != crate::update::Edition::Installer {
        return Err("便携版不支持应用内下载与自动安装，请前往 GitHub Release 页面手动下载。".into());
    }
    let network = state.settings.lock().unwrap().network.clone();
    let worker_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::update::download_installer(&worker_app, &network, &url, &file_name)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 启动时的版本更新提示。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNotice {
    pub version: String,
    pub body: String,
}

/// 从编译期嵌入的 CHANGELOG.md 抽取某版本段落（含标题与条目）。
fn changelog_section(version: &str) -> Option<String> {
    let md = include_str!("../../../../CHANGELOG.md");
    let marker = format!("## [{version}]");
    let mut out = String::new();
    let mut inside = false;
    for line in md.lines() {
        if !inside {
            if line.starts_with(&marker) {
                inside = true;
                out.push_str(line);
                out.push('\n');
            }
            continue;
        }
        if line.starts_with("## [") {
            break;
        }
        out.push_str(line);
        out.push('\n');
    }
    let trimmed = out.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

/// 录制状态与计时（供悬浮球实时展示）。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingState {
    pub active: bool,
    pub paused: bool,
    pub elapsed_ms: u64,
    pub steps: usize,
}

/// 读取当前录制状态：是否录制中 / 是否暂停 / 已录制时长 / 本次新增步骤数。
#[tauri::command]
pub fn recording_state(state: State<AppState>) -> RecordingState {
    let (active, paused, elapsed_ms, project_id, base) = {
        let session = state.session.lock().unwrap();
        let active = session.reader_alive.load(std::sync::atomic::Ordering::SeqCst);
        (
            active,
            session.paused.load(std::sync::atomic::Ordering::SeqCst),
            capture::elapsed_ms(&session),
            session.project_id.clone(),
            session.start_step_count,
        )
    };
    let total = if active && !project_id.is_empty() {
        state.store.load(&project_id).map(|d| d.steps.len()).unwrap_or(base)
    } else {
        base
    };
    RecordingState {
        active,
        paused: active && paused,
        elapsed_ms: if active { elapsed_ms } else { 0 },
        steps: total.saturating_sub(base),
    }
}

/// 暂停 / 继续当前录制。
#[tauri::command]
pub fn set_recording_paused(
    app: AppHandle,
    state: State<AppState>,
    paused: bool,
) -> R<RecordingState> {
    let active = state
        .session
        .lock()
        .unwrap()
        .reader_alive
        .load(std::sync::atomic::Ordering::SeqCst);
    if !active {
        return Err("当前未在录制中".into());
    }
    capture::set_paused(&app, paused);
    Ok(recording_state(state))
}

/// 当前版本与上次已读版本不同则返回更新内容，否则 None。
#[tauri::command]
pub fn get_update_notice(app: AppHandle, state: State<AppState>) -> Option<UpdateNotice> {
    let current = app.package_info().version.to_string();
    let last = {
        let guard = state.settings.lock().unwrap();
        guard.last_seen_version.clone()
    };
    if last == current {
        return None;
    }
    let body = changelog_section(&current).unwrap_or_else(|| {
        format!("StepLens 已更新到 v{current}。\n\n本次更新说明详见仓库 CHANGELOG.md。")
    });
    Some(UpdateNotice { version: current, body })
}

/// 用户关闭更新弹窗后记录已读版本。
#[tauri::command]
pub fn ack_update(state: State<AppState>, version: String) -> R<()> {
    let mut s = state.settings.lock().unwrap().clone();
    s.last_seen_version = version;
    state.write_settings(&s)?;
    *state.settings.lock().unwrap() = s;
    Ok(())
}

fn read_plugins_file(path: &Path) -> Option<Vec<String>> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<Vec<String>>(&text).ok()
}

fn write_plugins_file(path: &Path, plugins: &[String]) -> R<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let json = serde_json::to_string_pretty(plugins).map_err(err)?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(err)?;
    std::fs::rename(&tmp, path).map_err(err)?;
    Ok(())
}

/// 读取已启用插件 id 列表；文件不存在或损坏时返回 None，由前端回退默认/旧配置。
#[tauri::command]
pub fn load_plugins(state: State<AppState>) -> Option<Vec<String>> {
    read_plugins_file(&state.plugins_path)
}

/// 原子写入已启用插件 id 列表到数据目录 `plugins.json`。
#[tauri::command]
pub fn save_plugins(state: State<AppState>, plugins: Vec<String>) -> R<()> {
    write_plugins_file(&state.plugins_path, &plugins)
}

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

/// 保存设置：同步圈选形状、校验并重新注册全局快捷键（同时校验应用内快捷键）、持久化到 settings.json。
/// 快捷键无效或注册失败时回滚到旧快捷键并返回错误，不写入设置。
#[tauri::command]
pub fn save_settings(app: AppHandle, state: State<AppState>, settings: Settings) -> R<()> {
    // 先校验网络配置，无效时不改动快捷键也不写盘。
    crate::network::validate_settings(&settings.network)?;
    // 校验全局与应用内两类快捷键的格式、组内冲突与跨组冲突。
    crate::validate_hotkeys(&settings.hotkeys, &settings.app_hotkeys)?;
    let previous = state.settings.lock().unwrap().hotkeys.clone();
    if let Err(e) = crate::apply_hotkeys(&app, &settings.hotkeys) {
        let _ = crate::apply_hotkeys(&app, &previous);
        return Err(e);
    }
    {
        let mut rec = state.recorder.lock().unwrap();
        rec.set_annotation_shape(settings.annotation_shape.to_annotation_type());
    }
    state.write_settings(&settings)?;
    *state.settings.lock().unwrap() = settings;
    // 通知悬浮窗等已打开窗口即时应用新设置。
    let _ = app.emit("sl://settings-updated", ());
    Ok(())
}

/// 录制新快捷键期间暂停全局快捷键：true 注销当前注册，false 按已保存设置恢复。
/// 避免用户按下当前已注册的组合时被系统截获，无法被设置页录制到。
#[tauri::command]
pub fn set_hotkeys_suspended(app: AppHandle, state: State<AppState>, suspended: bool) -> R<()> {
    if suspended {
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        let _ = app.global_shortcut().unregister_all();
        Ok(())
    } else {
        let hotkeys = state.settings.lock().unwrap().hotkeys.clone();
        crate::apply_hotkeys(&app, &hotkeys)
    }
}

/// 检测屏幕操控环境：computer-use（agent-desktop）与 Windows CLI（wincli）。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn check_screen_control_env() -> crate::automation::ScreenControlEnv {
    crate::automation::check_screen_control_env()
}

/// 检测当前所选浏览器方案的控制插件/扩展是否已安装。
#[cfg(not(feature = "portable"))]
#[tauri::command]
pub fn check_browser_control(
    browser: steplens_core::settings::BrowserSolution,
) -> crate::automation::EnvCheck {
    crate::automation::browser::probe_control(browser)
}

#[tauri::command]
pub fn start_recording(app: AppHandle, _state: State<AppState>, project_id: String) -> R<()> {
    // 由 capture::start 校验是否已有录制会话并重置 recorder，避免重复启动时
    // 先重置正在进行的录制状态或叠加第二套钩子。
    capture::start(app.clone(), project_id)?;
    // 主窗口隐藏到托盘，显示悬浮窗并把其排除出截图。
    crate::enter_recording_ui(&app);
    Ok(())
}

#[tauri::command]
pub fn stop_recording(app: AppHandle) -> R<()> {
    crate::annotation::cancel(&app);
    capture::stop(&app);
    crate::exit_recording_ui(&app);
    // AI 文案：录制结束后按配置后台生成，失败时规则文案兜底，不打断。
    auto_generate_ai(&app);
    Ok(())
}

/// 对某个项目执行一次 AI 文案生成，返回改动的步骤数。
///
/// 复用 `ai::generate_document`：AI 未启用 / 未配置端点 / 调用失败时，
/// 内部自动回退规则文案，不会报错中断。
fn run_ai_for_project(
    app: &AppHandle,
    project_id: &str,
    mode: crate::ai::AiMode,
) -> Result<usize, String> {
    let (ai, system, network) = {
        let st = app.state::<AppState>();
        let s = st.settings.lock().unwrap();
        (s.ai.clone(), s.prompt_body(), s.network.clone())
    };
    let st = app.state::<AppState>();
    let _doc_guard = st.doc_lock.lock().unwrap();
    let mut doc = st.store.load(project_id).map_err(|e| e.to_string())?;
    let changed = crate::ai::generate_document(&mut doc, &ai, &system, mode, &network);
    if changed > 0 {
        st.store.write_document(&doc).map_err(|e| e.to_string())?;
    }
    Ok(changed)
}

/// 录制结束后后台生成 AI 文案。仅当 AI 已启用时执行，失败不打断。
fn auto_generate_ai(app: &AppHandle) {
    let enabled = {
        let st = app.state::<AppState>();
        let guard = st.settings.lock().unwrap();
        guard.ai.enabled
    };
    if !enabled {
        return;
    }
    let project_id = {
        let st = app.state::<AppState>();
        let guard = st.session.lock().unwrap();
        guard.project_id.clone()
    };
    if project_id.is_empty() {
        return;
    }

    let app = app.clone();
    std::thread::spawn(move || {
        let _ = app.emit("sl://ai-status", serde_json::json!({ "type": "started" }));
        let changed = run_ai_for_project(&app, &project_id, crate::ai::AiMode::Overwrite).unwrap_or(0);
        let _ = app.emit("sl://ai-status", serde_json::json!({ "type": "done", "changed": changed }));
        if changed > 0 {
            let _ = app.emit("sl://ai-updated", serde_json::json!({}));
        }
    });
}

/// 编辑器里手动触发的「AI 优化文案」。返回改动的步骤数。
///
/// 放在阻塞线程池执行，避免多次 HTTP 调用卡住 UI。
#[tauri::command]
pub async fn generate_ai_copy(app: AppHandle, project_id: String, mode: String) -> R<u32> {
    let ai_mode = crate::ai::AiMode::parse(&mode);
    let worker_app = app.clone();
    let pid = project_id.clone();
    let changed =
        tauri::async_runtime::spawn_blocking(move || run_ai_for_project(&worker_app, &pid, ai_mode))
            .await
            .map_err(|e| e.to_string())??;
    let _ = app.emit("sl://ai-status", serde_json::json!({ "type": "done", "changed": changed }));
    if changed > 0 {
        let _ = app.emit("sl://ai-updated", serde_json::json!({}));
    }
    Ok(changed as u32)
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
    pub docx: String,
    pub pdf: String,
}

/// 写出插件生成文本产物（Markdown / HTML），可选把文档截图复制到同目录 `shots/`。
#[tauri::command]
pub fn write_plugin_output(
    state: State<AppState>,
    id: String,
    dir: String,
    file_name: String,
    content: String,
    copy_shots: bool,
) -> R<String> {
    if dir.trim().is_empty() {
        return Err("导出目录不能为空".into());
    }
    state.store.load(&id).map_err(err)?;
    let base = PathBuf::from(&dir);
    std::fs::create_dir_all(&base).map_err(err)?;
    if copy_shots {
        state.store.copy_shots_into(&id, &base).map_err(err)?;
    }
    let safe_name = sanitize(&file_name);
    let path = base.join(safe_name);
    std::fs::write(&path, content).map_err(err)?;
    Ok(path.display().to_string())
}

/// 导出到用户选择的目录，返回生成的文件路径。
#[tauri::command]
pub fn export_project(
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
    let docx_path = base.join(format!("{safe_title}.docx"));
    let pdf_path = base.join(format!("{safe_title}.pdf"));
    // docx / pdf 需要把标注合成进截图，按文件名读取已拷贝到 shots/ 的图片。
    let shots_dir = base.join("shots");
    let load_shot = |file: &str| std::fs::read(shots_dir.join(file)).ok();

    let mut html = String::new();
    let mut markdown = String::new();
    let mut docx = String::new();
    let mut pdf = String::new();

    if format == "html" || format == "both" {
        std::fs::write(&html_path, to_html(&doc)).map_err(err)?;
        html = html_path.display().to_string();
    }
    if format == "markdown" || format == "both" || format == "md" {
        std::fs::write(&md_path, to_markdown(&doc)).map_err(err)?;
        markdown = md_path.display().to_string();
    }
    if format == "docx" {
        let bytes = to_docx(&doc, &load_shot).map_err(err)?;
        std::fs::write(&docx_path, bytes).map_err(err)?;
        docx = docx_path.display().to_string();
    }
    if format == "pdf" {
        let bytes = to_pdf(&doc, &load_shot).map_err(err)?;
        std::fs::write(&pdf_path, bytes).map_err(err)?;
        pdf = pdf_path.display().to_string();
    }

    // 不自动打开文件夹：由前端在 5 秒可点击提示中按需定位。
    Ok(ExportResult {
        dir: base.display().to_string(),
        html,
        markdown,
        docx,
        pdf,
    })
}

fn sanitize(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() { "StepLens 文档".into() } else { trimmed }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_plugins_path(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "steplens-plugins-test-{}-{tag}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        dir.join("plugins.json")
    }

    #[test]
    fn plugins_file_roundtrip_and_invalid_fallback() {
        let path = temp_plugins_path("roundtrip");
        assert_eq!(read_plugins_file(&path), None);
        let ids = vec!["csdn".to_string(), "wechat".to_string()];
        write_plugins_file(&path, &ids).unwrap();
        assert_eq!(read_plugins_file(&path), Some(ids));
        // 空列表表示用户移除了全部插件，必须与「文件不存在」区分。
        write_plugins_file(&path, &[]).unwrap();
        assert_eq!(read_plugins_file(&path), Some(vec![]));
        std::fs::write(&path, "{not json").unwrap();
        assert_eq!(read_plugins_file(&path), None);
        if let Some(dir) = path.parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}