mod capture;
mod commands;
mod state;

use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};
use tauri::Emitter;

use state::AppState;

/// 数据目录：macOS 下为 ~/Library/Application Support/StepLens，
/// Windows 下为 %APPDATA%\StepLens。
fn data_root() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
        PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join("StepLens")
            .join("projects")
    }
    #[cfg(target_os = "windows")]
    {
        let base = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
        base.join("StepLens").join("projects")
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")).join("steplens-data")
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 平台初始化（Windows 必须在建窗前设置 DPI 感知）。
    capture::init_process();
    let root = data_root();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(root))
        .setup(|app| {
            setup_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // 关闭窗口时收起而非退出，方便拖拽操作时随时回看。
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::check_permissions,
            commands::request_permissions,
            commands::open_permission_settings,
            commands::open_permission_page,
            commands::open_external,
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
            commands::export_project,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StepLens");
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
                show_main(app);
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