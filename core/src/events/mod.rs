//! 事件归一化与步骤合并引擎。
//!
//! 平台层把一次点击（可选带控件信息）封成 [`RawClick`] 交给 [`StepRecorder`]，
//! 后者负责：生成步骤 id、把控件界换算成截图内的比例坐标、套脱敏规则、
//! 生成默认文案。这样三端捕获层只关心"采集到了什么"，产品逻辑全在核心。

mod merge;
pub mod migrate;

pub use merge::{draft_copy, StepRecorder};

use crate::domain::{Rect, Redaction, SelectionItem, StepKind, TargetInfo};

/// 一次点击事件。坐标均为虚拟屏幕物理像素。
#[derive(Debug, Clone)]
pub struct RawClick {
    pub kind: StepKind,
    pub x: f64,
    pub y: f64,
    pub t_ms: u64,
    pub target: Option<TargetInfo>,
    /// 截图文件名（相对 shots/），已由平台层落盘。
    pub shot_file: Option<String>,
    /// 截图对应屏幕的虚拟物理矩形。
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    /// 该帧是否含"点击前"状态（菜单、tooltip 等仍可见）。
    pub pre_action: bool,
}

/// 键盘事件（只记录快捷键，普通输入在 `privacy::is_shortcut` 过滤）。
#[derive(Debug, Clone)]
pub struct RawKey {
    pub combo: String,
    pub t_ms: u64,
    pub shot_file: Option<String>,
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
}

/// 多选 / 选择事件（复选框、列表项、表格行等）。
#[derive(Debug, Clone)]
pub struct RawSelection {
    pub x: f64,
    pub y: f64,
    pub t_ms: u64,
    pub items: Vec<SelectionItem>,
    pub target: Option<TargetInfo>,
    pub shot_file: Option<String>,
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    pub pre_action: bool,
}

/// 选中文字事件。
#[derive(Debug, Clone)]
pub struct RawTextSelect {
    pub text: String,
    /// 选中区域（屏幕物理像素）；缺失时退回到点位置。
    pub rect: Option<Rect>,
    pub x: f64,
    pub y: f64,
    pub t_ms: u64,
    pub target: Option<TargetInfo>,
    pub shot_file: Option<String>,
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    pub pre_action: bool,
}

/// 缩放事件（direction: in/out/reset；method: ctrl+wheel/pinch/shortcut）。
#[derive(Debug, Clone)]
pub struct RawZoom {
    pub direction: String,
    pub method: String,
    pub delta: f64,
    pub x: f64,
    pub y: f64,
    pub t_ms: u64,
    pub target: Option<TargetInfo>,
    pub shot_file: Option<String>,
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    pub pre_action: bool,
}

/// 拖动事件。
#[derive(Debug, Clone)]
pub struct RawDrag {
    pub from_x: f64,
    pub from_y: f64,
    pub to_x: f64,
    pub to_y: f64,
    pub t_ms: u64,
    pub target: Option<TargetInfo>,
    pub shot_file: Option<String>,
    pub frame_bounds: Rect,
    pub screen_index: u32,
    pub scale_factor: f64,
    pub pre_action: bool,
}

/// 平台层给的强制脱敏矩形（如密码框），仍为屏幕物理像素。
pub type RawRedaction = Rect;

pub(crate) fn redactions_from(raw: &[RawRedaction], frame: &Rect) -> Vec<Redaction> {
    raw.iter()
        .filter(|r| !r.is_empty())
        .map(|r| {
            let mut frac = r.to_fraction(*frame);
            // 遮罩略放大，避免边缘残留。
            frac = frac.inflate(0.004);
            frac.x = frac.x.max(0.0);
            frac.y = frac.y.max(0.0);
            frac.w = frac.w.min(1.0 - frac.x);
            frac.h = frac.h.min(1.0 - frac.y);
            Redaction {
                id: uuid::Uuid::now_v7().to_string(),
                r: frac,
                kind: crate::domain::RedactionKind::Blur,
            }
        })
        .collect()
}