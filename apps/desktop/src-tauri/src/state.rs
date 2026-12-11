use std::sync::Mutex;

use steplens_core::events::StepRecorder;
use steplens_core::ProjectStore;

use crate::capture::Session;

pub struct AppState {
    pub store: ProjectStore,
    pub recorder: Mutex<StepRecorder>,
    pub session: Mutex<Session>,
}

impl AppState {
    pub fn new(root: std::path::PathBuf) -> Self {
        AppState {
            store: ProjectStore::new(root),
            recorder: Mutex::new(StepRecorder::new()),
            session: Mutex::new(Session::default()),
        }
    }
}