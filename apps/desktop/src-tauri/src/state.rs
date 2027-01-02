use std::path::{Path, PathBuf};
use std::sync::Mutex;

use steplens_core::events::StepRecorder;
use steplens_core::settings::HotkeySettings;
use steplens_core::{ProjectStore, Settings};

use crate::capture::Session;

pub struct AppState {
    pub store: ProjectStore,
    pub recorder: Mutex<StepRecorder>,
    pub session: Mutex<Session>,
    /// 文档级写入互斥：录制单写者线程、AI 文案写回与 AI 自动执行等
    /// 跨模块的 `load → 修改 → write` 通过它串行化，避免互相覆盖。
    pub doc_lock: Mutex<()>,
    /// 应用设置（形状 / AI / 快捷键）。持久化到数据目录的 settings.json。
    pub settings: Mutex<Settings>,
    pub data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub plugins_path: PathBuf,
}

impl AppState {
    pub fn new(root: std::path::PathBuf) -> Self {
        // settings.json 放在 projects 目录的同级（数据根目录下）。
        let data_dir = root
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| root.clone());
        let settings_path = data_dir.join("settings.json");
        let plugins_path = data_dir.join("plugins.json");
        let mut settings = load_settings(&settings_path);
        // 未配置导出目录时，解析为系统「下载」文件夹。
        if settings.export_dir.trim().is_empty() {
            settings.export_dir = default_download_dir().to_string_lossy().to_string();
        }

        let mut recorder = StepRecorder::new();
        recorder.set_annotation_shape(settings.annotation_shape.to_annotation_type());

        AppState {
            store: ProjectStore::new(root),
            recorder: Mutex::new(recorder),
            session: Mutex::new(Session::default()),
            doc_lock: Mutex::new(()),
            settings: Mutex::new(settings),
            data_dir,
            settings_path,
            plugins_path,
        }
    }

    /// 写回设置（原子替换，避免半截文件）。
    pub fn write_settings(&self, settings: &Settings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        if let Some(dir) = self.settings_path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let tmp = self.settings_path.with_extension("json.tmp");
        std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.settings_path).map_err(|e| e.to_string())?;
        Ok(())
    }
}

fn load_settings(path: &Path) -> Settings {
    match std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str::<Settings>(&t).ok())
    {
        Some(mut s) => {
            #[cfg(target_os = "macos")]
            {
                s.hotkeys.migrate_legacy_macos_defaults();
                s.app_hotkeys.migrate_legacy_macos_defaults();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = &mut s;
            s
        }
        None => {
            let mut s = Settings::default();
            #[cfg(not(target_os = "macos"))]
            let _ = &mut s;
            // macOS 新安装默认使用 Command 快捷键。
            #[cfg(target_os = "macos")]
            {
                s.hotkeys = HotkeySettings::macos_defaults();
                s.app_hotkeys = steplens_core::settings::AppHotkeySettings::macos_defaults();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = HotkeySettings::default();
            s
        }
    }
}

/// 系统「下载」文件夹：Windows 用 %USERPROFILE%\Downloads，其余用 ~/Downloads。
fn default_download_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(up) = std::env::var("USERPROFILE") {
            return PathBuf::from(up).join("Downloads");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Downloads");
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("Downloads")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_state_paths_follow_data_root_and_persist_settings() {
        let base = std::env::temp_dir().join(format!(
            "steplens-state-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("projects");
        let state = AppState::new(root.clone());
        assert_eq!(state.data_dir, base);
        assert_eq!(state.store.root(), root.as_path());
        assert_eq!(state.settings_path, base.join("settings.json"));
        assert_eq!(state.plugins_path, base.join("plugins.json"));

        let mut s = state.settings.lock().unwrap().clone();
        s.onboarding_completed = true;
        s.hotkeys.start = "Ctrl+Alt+F8".into();
        state.write_settings(&s).unwrap();
        assert!(state.settings_path.is_file());
        let reloaded = load_settings(&state.settings_path);
        assert!(reloaded.onboarding_completed);
        assert_eq!(reloaded.hotkeys.start, "Ctrl+Alt+F8");
        let _ = std::fs::remove_dir_all(&base);
    }
}