mod ai;
mod automation;
mod capture;
mod commands;
mod state;

use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use steplens_core::settings::HotkeySettings;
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
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(AppState::new(root))
        .setup(|app| {
            setup_tray(app.handle())?;
            create_overlay(app.handle())?;
            // 按设置注册全局快捷键。
            let hotkeys = {
                let st = app.state::<AppState>();
                let guard = st.settings.lock().unwrap();
                guard.hotkeys.clone()
            };
            apply_hotkeys(app.handle(), &hotkeys);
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
            commands::reveal_path,
            commands::get_settings,
            commands::save_settings,
            commands::generate_ai_copy,
            commands::plan_auto_generate,
            commands::run_auto_generate,
            commands::get_update_notice,
            commands::ack_update,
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

/// 创建（隐藏的）录制悬浮窗。
fn create_overlay(app: &tauri::AppHandle) -> tauri::Result<()> {
    if app.get_webview_window("overlay").is_some() {
        return Ok(());
    }
    WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
        .title(OVERLAY_TITLE)
        .inner_size(300.0, 84.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()?;
    Ok(())
}

const OVERLAY_TITLE: &str = "StepLens 录制中";

/// 录制开始：主窗口隐藏到托盘，显示悬浮窗，并把悬浮窗排除出截图。
pub(crate) fn enter_recording_ui(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    if let Some(o) = app.get_webview_window("overlay") {
        // 定位到主屏右上角，避免遮挡操作区。
        if let Ok(Some(m)) = app.primary_monitor() {
            let p = m.position();
            let s = m.size();
            let x = p.x + s.width as i32 - 300 - 16;
            let y = p.y + 16;
            let _ = o.set_position(tauri::PhysicalPosition::new(x, y));
        }
        let _ = o.set_always_on_top(true);
        // show 放在最后：确保窗口在最前且可见。
        let _ = o.show();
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

/// 重新注册开始/停止录制的全局快捷键；按设置热键字符串解析。
pub(crate) fn apply_hotkeys(app: &tauri::AppHandle, hotkeys: &HotkeySettings) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let pairs = [("start", hotkeys.start.as_str()), ("stop", hotkeys.stop.as_str())];
    for (action, accel) in pairs {
        let accel = accel.trim();
        if accel.is_empty() {
            continue;
        }
        let Ok(shortcut) = accel.parse::<Shortcut>() else {
            continue;
        };
        let app2 = app.clone();
        let action = action.to_string();
        let _ = gs.on_shortcut(shortcut, move |_app, _sc, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = app2.emit("sl://hotkey", serde_json::json!({ "action": action }));
            }
        });
    }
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
}