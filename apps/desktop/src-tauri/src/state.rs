use std::path::{Path, PathBuf};
use std::sync::Mutex;

use steplens_core::events::StepRecorder;
use steplens_core::{ProjectStore, Settings};

use crate::capture::Session;

pub struct AppState {
    pub store: ProjectStore,
    pub recorder: Mutex<StepRecorder>,
    pub session: Mutex<Session>,
    /// 应用设置（形状 / AI / 快捷键）。持久化到数据目录的 settings.json。
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
}

impl AppState {
    pub fn new(root: std::path::PathBuf) -> Self {
        // settings.json 放在 projects 目录的同级（数据根目录下）。
        let settings_path = root
            .parent()
            .map(|p| p.join("settings.json"))
            .unwrap_or_else(|| root.join("settings.json"));
        let settings = load_settings(&settings_path);

        let mut recorder = StepRecorder::new();
        recorder.set_annotation_shape(settings.annotation_shape.to_annotation_type());

        AppState {
            store: ProjectStore::new(root),
            recorder: Mutex::new(recorder),
            session: Mutex::new(Session::default()),
            settings: Mutex::new(settings),
            settings_path,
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
    std::fs::read_to_string(path)
        .ok()
        .and_then(|t| serde_json::from_str::<Settings>(&t).ok())
        .unwrap_or_default()
}