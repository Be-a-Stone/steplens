mod ai;
mod annotation;
#[cfg(not(feature = "portable"))]
mod automation;
mod capture;
mod clipboard;
mod commands;
#[cfg(not(feature = "portable"))]
mod mcp;
mod network;
mod state;
#[cfg(not(feature = "portable"))]
mod tool_install;
mod update;

/// 注册前端可调用的 Tauri 命令：便携版不包含 AI 自动操控相关命令。
#[cfg(not(feature = "portable"))]
macro_rules! app_invoke_handler {
    () => {
        tauri::generate_handler![
            commands::check_permissions,
            commands::request_permissions,
            commands::open_permission_settings,
            commands::open_permission_page,
            commands::open_external,
            commands::open_path,
            commands::reveal_path,
            commands::get_settings,
            commands::save_settings,
            commands::set_hotkeys_suspended,
            commands::check_screen_control_env,
            commands::check_browser_control,
            commands::install_screen_tool,
            commands::mcp_status,
            commands::mcp_start,
            commands::mcp_stop,
            commands::mcp_copy_config,
            commands::copy_text,
            commands::open_annotation,
            commands::get_annotation_context,
            commands::save_annotation,
            commands::cancel_annotation,
            commands::generate_ai_copy,
            commands::plan_auto_generate,
            commands::run_auto_generate,
            commands::get_update_notice,
            commands::ack_update,
            commands::get_app_version,
            commands::get_data_info,
            commands::check_update,
            commands::download_update,
            commands::list_projects,
            commands::create_project,
            commands::load_project,
            commands::save_project,
            commands::delete_project,
            commands::read_shot,
            commands::add_annotation,
            commands::add_redaction,
            commands::clear_annotations,
            commands::start_recording,
            commands::stop_recording,
            commands::recording_active,
            commands::recording_state,
            commands::set_recording_paused,
            commands::export_project,
            commands::write_plugin_output,
            commands::load_plugins,
            commands::save_plugins,
        ]
    };
}

#[cfg(feature = "portable")]
macro_rules! app_invoke_handler {
    () => {
        tauri::generate_handler![
            commands::check_permissions,
            commands::request_permissions,
            commands::open_permission_settings,
            commands::open_permission_page,
            commands::open_external,
            commands::open_path,
            commands::reveal_path,
            commands::get_settings,
            commands::save_settings,
            commands::set_hotkeys_suspended,
            commands::copy_text,
            commands::open_annotation,
            commands::get_annotation_context,
            commands::save_annotation,
            commands::cancel_annotation,
            commands::generate_ai_copy,
            commands::get_update_notice,
            commands::ack_update,
            commands::get_app_version,
            commands::get_data_info,
            commands::check_update,
            commands::download_update,
            commands::list_projects,
            commands::create_project,
            commands::load_project,
            commands::save_project,
            commands::delete_project,
            commands::read_shot,
            commands::add_annotation,
            commands::add_redaction,
            commands::clear_annotations,
            commands::start_recording,
            commands::stop_recording,
            commands::recording_active,
            commands::recording_state,
            commands::set_recording_paused,
            commands::export_project,
            commands::write_plugin_output,
            commands::load_plugins,
            commands::save_plugins,
        ]
    };
}

use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use steplens_core::settings::HotkeySettings;
use state::AppState;

/// 便携版数据根目录：`STEPLENS_DATA_DIR` 可覆盖，默认位于可执行文件同级的 `StepLensData/`。
#[cfg(feature = "portable")]
fn portable_base_dir() -> PathBuf {
    if let Ok(raw) = std::env::var("STEPLENS_DATA_DIR") {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let base = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    base.join("StepLensData")
}

/// 数据根目录：安装版 Windows 为 `%APPDATA%\StepLens`，macOS 为
/// `~/Library/Application Support/StepLens`；便携版位于 exe 同级 `StepLensData/`。
pub(crate) fn data_base_dir() -> PathBuf {
    #[cfg(feature = "portable")]
    {
        portable_base_dir()
    }
    #[cfg(not(feature = "portable"))]
    {
        #[cfg(target_os = "macos")]
        {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
            PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("StepLens")
        }
        #[cfg(target_os = "windows")]
        {
            std::env::var("APPDATA")
                .map(PathBuf::from)
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
                .join("StepLens")
        }
        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            std::env::current_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join("steplens-data")
        }
    }
}

/// 项目目录：数据根目录下的 `projects/`。
fn data_root() -> PathBuf {
    data_base_dir().join("projects")
}

/// 便携版 WebView 数据目录，与安装版及系统用户数据隔离；安装版沿用默认目录。
pub(crate) fn webview_data_dir() -> Option<PathBuf> {
    #[cfg(feature = "portable")]
    {
        Some(data_base_dir().join("webview"))
    }
    #[cfg(not(feature = "portable"))]
    {
        None
    }
}

pub(crate) fn build_variant() -> &'static str {
    if cfg!(feature = "portable") {
        "portable"
    } else {
        "full"
    }
}

/// 构建信息（用于产物自检与支持诊断）：`steplens-desktop --build-info <文件>`。
pub fn build_info_json() -> String {
    let portable = cfg!(feature = "portable");
    serde_json::json!({
        "version": update::current_version(),
        "edition": update::detect_edition(),
        "buildVariant": build_variant(),
        "aiAutomation": !portable,
        "mcp": !portable,
        "screenControl": !portable,
        "plugins": true,
    })
    .to_string()
}

/// 将构建信息写入指定文件；供无控制台的 Windows GUI 产物在打包脚本中自检。
pub fn write_build_info(path: &str) -> std::io::Result<()> {
    std::fs::write(path, build_info_json())
}

/// Windows 单实例互斥锁：按数据目录生成命名互斥体，避免安装版/便携版或同版本多开
/// 同时写 settings.json、抢占全局快捷键。其他平台暂不限制。
#[cfg(target_os = "windows")]
fn acquire_single_instance(base: &PathBuf) -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;

    let mut hash = 1469598103934665603u64;
    for b in base.to_string_lossy().to_lowercase().as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(1099511628211);
    }
    let name = format!("Local\\StepLensData-{hash:016x}");
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        match CreateMutexW(None, true, PCWSTR(wide.as_ptr())) {
            Ok(handle) => {
                if GetLastError() == ERROR_ALREADY_EXISTS {
                    let _ = CloseHandle(handle);
                    false
                } else {
                    // HANDLE 为 Copy 包装，不调用 CloseHandle 即可让互斥体随进程存活。
                    let _ = handle;
                    true
                }
            }
            Err(e) => {
                eprintln!("创建单实例互斥锁失败：{e}");
                true
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn acquire_single_instance(_base: &PathBuf) -> bool {
    true
}

#[cfg(target_os = "windows")]
fn show_already_running() {
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONINFORMATION, MB_OK};
    let text: Vec<u16> = "StepLens 已在运行，请切换到已打开的窗口。\0"
        .encode_utf16()
        .collect();
    let caption: Vec<u16> = "StepLens\0".encode_utf16().collect();
    unsafe {
        let _ = MessageBoxW(
            None,
            PCWSTR(text.as_ptr()),
            PCWSTR(caption.as_ptr()),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_already_running() {}

fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("StepLens")
        .inner_size(1280.0, 820.0)
        .min_inner_size(1000.0, 660.0)
        .resizable(true)
        .disable_drag_drop_handler();
    #[cfg(target_os = "windows")]
    {
        builder = builder.decorations(false);
    }
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }
    if let Some(dir) = webview_data_dir() {
        builder = builder.data_directory(dir);
    }
    builder.build()?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 平台初始化（Windows 必须在建窗前设置 DPI 感知）。
    capture::init_process();
    let base = data_base_dir();
    if !acquire_single_instance(&base) {
        show_already_running();
        return;
    }
    let root = data_root();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState::new(root))
        .setup(|app| {
            create_main_window(app)?;
            setup_tray(app.handle())?;
            create_overlay(app.handle())?;
            // 按设置注册全局快捷键。
            let hotkeys = {
                let st = app.state::<AppState>();
                let guard = st.settings.lock().unwrap();
                guard.hotkeys.clone()
            };
            if let Err(e) = apply_hotkeys(app.handle(), &hotkeys) {
                eprintln!("注册全局快捷键失败：{e}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // 仅主窗口：关闭时收起而非退出，方便拖拽操作时随时回看。
            // 内置浏览器与悬浮窗等辅助窗口允许正常关闭。
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            } else if window.label() == "annotator" {
                if let WindowEvent::CloseRequested { .. } = event {
                    annotation::on_window_closed();
                }
            }
        })
        .invoke_handler(app_invoke_handler!())
        .run(tauri::generate_context!())
        .expect("error while running StepLens");
}

/// 创建（隐藏的）录制悬浮窗。
fn create_overlay(app: &tauri::AppHandle) -> tauri::Result<()> {
    if app.get_webview_window("overlay").is_some() {
        return Ok(());
    }
    let mut builder = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
        .title(OVERLAY_TITLE)
        .inner_size(132.0, 132.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false);
    if let Some(dir) = webview_data_dir() {
        builder = builder.data_directory(dir);
    }
    builder.build()?;
    Ok(())
}

const OVERLAY_TITLE: &str = "StepLens 录制中";

/// 录制开始：主窗口隐藏到托盘，按设置显示悬浮球，并把悬浮球排除出截图。
pub(crate) fn enter_recording_ui(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    let enabled = {
        let st = app.state::<AppState>();
        let value = st.settings.lock().unwrap().overlay.enabled;
        value
    };
    if let Some(o) = app.get_webview_window("overlay") {
        if enabled {
            // 定位到主屏右上角，避免遮挡操作区。
            if let Ok(Some(m)) = app.primary_monitor() {
                let p = m.position();
                let s = m.size();
                let size = o
                    .outer_size()
                    .unwrap_or(tauri::PhysicalSize::new(160, 160));
                let x = p.x + s.width as i32 - size.width as i32 - 16;
                let y = p.y + 16;
                let _ = o.set_position(tauri::PhysicalPosition::new(x, y));
            }
            let _ = o.set_always_on_top(true);
            // show 放在最后：确保窗口在最前且可见。
            let _ = o.show();
        } else {
            let _ = o.hide();
        }
    }
    capture::exclude_overlay_from_capture(OVERLAY_TITLE);
}

/// 录制结束：隐藏悬浮窗，恢复主窗口。
pub(crate) fn exit_recording_ui(app: &tauri::AppHandle) {
    if let Some(o) = app.get_webview_window("overlay") {
        let _ = o.hide();
    }
    show_main(app);
}

/// 重新注册全部全局快捷键（开始/结束录制、新建录制文档、新建 AI 文档、显示/隐藏主窗口）；
/// 按设置热键字符串解析。先校验全部字符串与冲突，再注销旧快捷键并注册；失败时返回可展示给用户的错误信息。
pub(crate) fn apply_hotkeys(app: &tauri::AppHandle, hotkeys: &HotkeySettings) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

    let mut pairs = vec![
        ("start", "开始录制", hotkeys.start.as_str()),
        ("stop", "结束录制", hotkeys.stop.as_str()),
        ("new_doc", "新建录制文档", hotkeys.new_doc.as_str()),
    ];
    #[cfg(not(feature = "portable"))]
    pairs.push(("new_ai", "新建 AI 文档", hotkeys.new_ai.as_str()));
    pairs.extend([
        ("toggle_window", "显示/隐藏主窗口", hotkeys.toggle_window.as_str()),
        ("annotate", "屏幕标注", hotkeys.annotate.as_str()),
    ]);
    let mut parsed: Vec<(&str, &str, String, Shortcut)> = Vec::new();
    for (action, label, raw) in pairs {
        let accel = raw.trim();
        if accel.is_empty() {
            continue;
        }
        let shortcut = accel
            .parse::<Shortcut>()
            .map_err(|_| format!("无法识别「{label}」的快捷键「{accel}」，请重新录制"))?;
        // 裸字母/数字会抢占系统输入，只允许带修饰键或功能键。
        let has_modifier = !shortcut.mods.is_empty();
        let is_function_key = matches!(
            shortcut.key,
            Code::F1 | Code::F2 | Code::F3 | Code::F4 | Code::F5 | Code::F6 | Code::F7 | Code::F8
                | Code::F9 | Code::F10 | Code::F11 | Code::F12 | Code::F13 | Code::F14 | Code::F15
                | Code::F16 | Code::F17 | Code::F18 | Code::F19 | Code::F20 | Code::F21 | Code::F22
                | Code::F23 | Code::F24
        );
        if !has_modifier && !is_function_key {
            #[cfg(target_os = "macos")]
            let hint = "⌘ (Command) / ⌥ (Option) / ⌃ (Control) / ⇧ (Shift)";
            #[cfg(not(target_os = "macos"))]
            let hint = "Ctrl / Alt / Shift / Win";
            return Err(format!("「{label}」的快捷键「{accel}」需包含 {hint} 修饰键"));
        }
        if let Some((_, prev_label, _, _)) = parsed.iter().find(|(_, _, _, existing)| existing.id() == shortcut.id()) {
            return Err(format!("快捷键冲突：「{prev_label}」与「{label}」不能使用相同的组合（{accel}）"));
        }
        parsed.push((action, label, accel.to_string(), shortcut));
    }

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    for (action, label, accel, shortcut) in parsed {
        let app2 = app.clone();
        let action = action.to_string();
        gs.on_shortcut(shortcut, move |_app, _sc, event| {
            if event.state() == ShortcutState::Pressed {
                if action == "annotate" {
                    // 录制中主窗口隐藏，标注快捷键直接在后端打开标注窗口，避免依赖隐藏窗口的 JS。
                    // 创建 WebView 窗口统一放到主线程执行。
                    let app3 = app2.clone();
                    let app4 = app2.clone();
                    if let Err(e) = app2.run_on_main_thread(move || {
                        let st = app3.state::<AppState>();
                        if let Err(e) = crate::annotation::open(&app3, &st) {
                            let _ = app3.emit(
                                "sl://annotation-status",
                                serde_json::json!({ "type": "error", "message": e }),
                            );
                        }
                    }) {
                        let _ = app4.emit(
                            "sl://annotation-status",
                            serde_json::json!({ "type": "error", "message": e.to_string() }),
                        );
                    }
                } else {
                    let _ = app2.emit("sl://hotkey", serde_json::json!({ "action": action }));
                }
            }
        })
        .map_err(|e| format!("注册「{label}」快捷键「{accel}」失败：{e}"))?;
    }
    Ok(())
}

fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "打开 StepLens", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "停止录制", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &stop, &quit])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "stop" => {
                capture::stop(app);
                exit_recording_ui(app);
                let _ = app.emit("sl://recording-status", serde_json::json!({ "type": "ended", "reason": "tray" }));
            }
            "quit" => {
                capture::stop(app);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    // Windows 托盘需要显式图标；macOS 允许缺省。
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let _tray = builder.build(app)?;
    Ok(())
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn parse_default_hotkeys() {
        use tauri_plugin_global_shortcut::Shortcut;
        for s in ["Ctrl+Shift+F9", "Ctrl+Shift+F10", "Alt+F10"] {
            assert!(s.parse::<Shortcut>().is_ok(), "无法解析快捷键 {s}");
        }
    }

    #[test]
    fn parse_macos_default_hotkeys() {
        use tauri_plugin_global_shortcut::Shortcut;
        let mac = steplens_core::settings::HotkeySettings::macos_defaults();
        for s in [&mac.start, &mac.stop, &mac.new_doc, &mac.new_ai, &mac.toggle_window, &mac.annotate] {
            let parsed = s.parse::<Shortcut>();
            assert!(parsed.is_ok(), "无法解析 macOS 快捷键 {s}");
            let sc = parsed.unwrap();
            assert!(!sc.mods.is_empty(), "macOS 默认快捷键需包含修饰键：{s}");
        }
    }

    #[test]
    fn build_variant_matches_compile_feature() {
        #[cfg(feature = "portable")]
        assert_eq!(super::build_variant(), "portable");
        #[cfg(not(feature = "portable"))]
        assert_eq!(super::build_variant(), "full");
    }

    #[test]
    fn data_dirs_are_consistent() {
        let base = super::data_base_dir();
        let root = super::data_root();
        assert_eq!(root.parent(), Some(base.as_path()));
        assert_eq!(root.file_name().and_then(|s| s.to_str()), Some("projects"));
        #[cfg(feature = "portable")]
        {
            let webview = super::webview_data_dir().expect("便携版必须有独立 WebView 数据目录");
            assert_eq!(webview.parent(), Some(base.as_path()));
            assert_eq!(webview.file_name().and_then(|s| s.to_str()), Some("webview"));
        }
        #[cfg(not(feature = "portable"))]
        assert!(super::webview_data_dir().is_none());
    }
}