//! StepLens 跨平台核心。
//!
//! 本 crate 不允许出现任何平台 API 或 UI 类型：它负责文档模型、存储、
//! 事件合并、规则文案、脱敏和导出。macOS / Windows / Android 的捕获层
//! 只负责产出 `events::RawClick` 形态的数据。

pub mod ai;
pub mod automation;
pub mod domain;
pub mod events;
pub mod export;
pub mod privacy;
pub mod settings;
pub mod storage;

pub use domain::*;
pub use settings::{AnnotationShape, Settings};
pub use storage::{Error, ProjectStore, ProjectSummary};