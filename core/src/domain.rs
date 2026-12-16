use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Rect { x, y, w, h }
    }

    pub fn is_empty(&self) -> bool {
        self.w <= 0.0 || self.h <= 0.0
    }

    /// 向外扩边，屏幕边缘处会被调用方再夹取（核心层不假设屏幕尺寸）。
    pub fn inflate(&self, d: f64) -> Rect {
        Rect {
            x: self.x - d,
            y: self.y - d,
            w: self.w + d * 2.0,
            h: self.h + d * 2.0,
        }
    }

    /// 归一化到以 origin 为左上角、大小 size 的画面内的**比例坐标**。
    pub fn to_fraction(&self, origin: Rect) -> Rect {
        let w = origin.w.max(1.0);
        let h = origin.h.max(1.0);
        Rect {
            x: ((self.x - origin.x) / w).clamp(0.0, 1.0),
            y: ((self.y - origin.y) / h).clamp(0.0, 1.0),
            w: (self.w / w).clamp(0.0, 1.0),
            h: (self.h / h).clamp(0.0, 1.0),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct ScreenInfo {
    pub index: u32,
    pub scale_factor: f64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl ScreenInfo {
    pub fn bounds(&self) -> Rect {
        Rect::new(self.x, self.y, self.w, self.h)
    }

    /// 控件是否完整落在本屏内（决定步骤归属哪块屏幕）。
    pub fn contains(&self, r: &Rect) -> bool {
        r.x >= self.x - 2.0
            && r.y >= self.y - 2.0
            && r.x + r.w <= self.x + self.w + 2.0
            && r.y + r.h <= self.y + self.h + 2.0
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureMeta {
    #[serde(default)]
    pub app_name: String,
    #[serde(default)]
    pub bundle_id: String,
    #[serde(default)]
    pub window_title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetInfo {
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub path: String,
    pub bounds: Option<Rect>,
}

impl TargetInfo {
    /// 用于文案的控件称谓，按"标题 → 描述 → 角色"降级。
    pub fn label(&self) -> Option<&str> {
        for s in [self.name.as_str(), self.description.as_str()] {
            if !s.trim().is_empty() {
                return Some(s.trim());
            }
        }
        None
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum StepKind {
    #[default]
    Click,
    DoubleClick,
    RightClick,
    KeyPress,
    Scroll,
    Type,
    Focus,
    Manual,
    /// 复选框 / 列表 / 表格中的选择或多选操作。
    MultiSelect,
    /// 选中文字。
    TextSelect,
    /// 放大 / 缩小 / 重置缩放。
    Zoom,
    /// 拖动（滑块、滚动条或一般拖拽）。
    Drag,
}

/// 多选步骤中的一项：名称、角色与状态（checked / unchecked / selected / deselected 等）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SelectionItem {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub state: String,
}

/// 缩放识别信息：direction 为 in / out / reset；method 为 ctrl+wheel / pinch / shortcut。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ZoomInfo {
    #[serde(default)]
    pub direction: String,
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub delta: f64,
}

/// 拖动识别信息（屏幕物理像素坐标）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DragInfo {
    #[serde(default)]
    pub from_x: f64,
    #[serde(default)]
    pub from_y: f64,
    #[serde(default)]
    pub to_x: f64,
    #[serde(default)]
    pub to_y: f64,
}

/// 扩展操作识别结果（旧文档缺失该字段时为 None）。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StepDetail {
    /// 多选涉及的项目及其状态。
    #[serde(default)]
    pub selection: Vec<SelectionItem>,
    /// 选中的文字内容。
    #[serde(default)]
    pub selected_text: Option<String>,
    /// 缩放方向与方式。
    #[serde(default)]
    pub zoom: Option<ZoomInfo>,
    /// 拖动起止坐标。
    #[serde(default)]
    pub drag: Option<DragInfo>,
}

impl StepDetail {
    pub fn is_empty(&self) -> bool {
        self.selection.is_empty()
            && self.selected_text.as_deref().unwrap_or("").trim().is_empty()
            && self.zoom.is_none()
            && self.drag.is_none()
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ShotMode {
    /// 首选：截取点击前的一帧（此时菜单还没被点击关掉）。
    #[default]
    Pre,
    /// 降级：只能拿到点击后的当前帧。
    Current,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shot {
    pub file: String,
    #[serde(default)]
    pub screen_index: u32,
    #[serde(default)]
    pub scale_factor: f64,
    /// 该帧截图对应的屏幕虚拟物理像素矩形（origin）。
    pub frame_bounds: Rect,
    #[serde(default = "default_shot_mode")]
    pub mode: ShotMode,
}

fn default_shot_mode() -> ShotMode {
    ShotMode::Pre
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum AnnotationType {
    #[default]
    Rect,
    Ellipse,
}

/// 标注几何统一存**比例坐标**（相对截图画面），渲染时再乘以显示尺寸，
/// 这样改尺寸、Retina 与非 Retina 都不会错位。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: String,
    #[serde(default)]
    pub kind: AnnotationType,
    pub r: Rect,
    #[serde(default)]
    pub confidence: f64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum RedactionKind {
    #[default]
    Blur,
    Fill,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Redaction {
    pub id: String,
    pub r: Rect,
    #[serde(default)]
    pub kind: RedactionKind,
}

/// 文字标注：位置为截图内比例坐标（左上角），size 为相对截图宽度的比例。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextAnnotation {
    pub id: String,
    pub text: String,
    pub x: f64,
    pub y: f64,
    #[serde(default = "default_text_size")]
    pub size: f64,
}

fn default_text_size() -> f64 {
    0.03
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub id: String,
    pub kind: StepKind,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub shot: Option<Shot>,
    #[serde(default)]
    pub target: Option<TargetInfo>,
    /// 系统自动生成的圈选（来自控件界，比例坐标）。
    #[serde(default)]
    pub annotation: Option<Annotation>,
    /// 用户手画的标注，与 auto 独立存储。
    #[serde(default)]
    pub manual_annotations: Vec<Annotation>,
    /// 用户手写的文字标注（旧文档缺失该字段时默认为空）。
    #[serde(default)]
    pub text_annotations: Vec<TextAnnotation>,
    /// 用户手画的脱敏遮罩。
    #[serde(default)]
    pub redactions: Vec<Redaction>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub hidden: bool,
    /// 相对录制起点的毫秒数。
    #[serde(default)]
    pub t_ms: u64,
    /// 扩展操作识别结果（多选 / 选中文字 / 缩放 / 拖动）；旧文档默认为 None。
    #[serde(default)]
    pub detail: Option<StepDetail>,
}

/// 状态中文文案（用于步骤说明与导出）。
pub fn selection_state_label(state: &str) -> &'static str {
    match state {
        "checked" => "已勾选",
        "unchecked" => "未勾选",
        "indeterminate" => "部分勾选",
        "selected" => "已选中",
        "deselected" => "已取消选中",
        _ => "状态变化",
    }
}

impl Step {
    /// 扩展识别结果的可读描述行（用于详情、导出与 AI 文案）。
    pub fn detail_lines(&self) -> Vec<String> {
        let Some(d) = &self.detail else { return Vec::new() };
        let mut out = Vec::new();
        if !d.selection.is_empty() {
            let parts: Vec<String> = d
                .selection
                .iter()
                .map(|it| {
                    let name = if it.name.trim().is_empty() { "未命名项" } else { it.name.trim() };
                    let role = if it.role.trim().is_empty() {
                        String::new()
                    } else {
                        format!("（{}）", it.role.trim())
                    };
                    format!("{}{}：{}", name, role, selection_state_label(&it.state))
                })
                .collect();
            out.push(format!("选择项：{}", parts.join("、")));
        }
        if let Some(text) = d.selected_text.as_deref() {
            let t = text.trim();
            if !t.is_empty() {
                out.push(format!("选中文字：{t}"));
            }
        }
        if let Some(z) = &d.zoom {
            let dir = match z.direction.as_str() {
                "in" => "放大",
                "out" => "缩小",
                "reset" => "重置缩放",
                _ => "缩放",
            };
            let method = match z.method.as_str() {
                "ctrl+wheel" => "Ctrl + 滚轮",
                "pinch" => "触控板捏合",
                "shortcut" => "快捷键",
                _ => "",
            };
            if method.is_empty() {
                out.push(format!("缩放：{dir}"));
            } else {
                out.push(format!("缩放：{dir}（{method}）"));
            }
        }
        if let Some(dr) = &d.drag {
            out.push(format!(
                "拖动：({:.0}, {:.0}) → ({:.0}, {:.0})",
                dr.from_x, dr.from_y, dr.to_x, dr.to_y
            ));
        }
        out
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub capture: CaptureMeta,
    #[serde(default)]
    pub screens: Vec<ScreenInfo>,
    #[serde(default)]
    pub steps: Vec<Step>,
}

impl Document {
    pub fn new(title: impl Into<String>) -> Self {
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        Document {
            schema_version: SCHEMA_VERSION,
            id: uuid::Uuid::now_v7().to_string(),
            title: title.into(),
            created_at: now.clone(),
            updated_at: now,
            capture: CaptureMeta::default(),
            screens: Vec::new(),
            steps: Vec::new(),
        }
    }

    pub fn touch(&mut self) {
        self.updated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    }

    /// 导出/统计时的有效步骤数（去掉隐藏步骤）。
    pub fn visible_steps(&self) -> impl Iterator<Item = (usize, &Step)> {
        self.steps
            .iter()
            .filter(|s| !s.hidden)
            .enumerate()
            .map(|(i, s)| (i + 1, s))
    }

    pub fn find_step_mut(&mut self, id: &str) -> Option<&mut Step> {
        self.steps.iter_mut().find(|s| s.id == id)
    }

    /// 判断某点归属哪块屏幕；找不到时退回主屏（index 0）。
    pub fn screen_for_point(&self, x: f64, y: f64) -> Option<&ScreenInfo> {
        self.screens.iter().find(|s| {
            x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h
        })
    }

    /// 找到最贴合某控件矩形的屏幕：优先完整包含，否则取面积最大重叠者。
    pub fn screen_for_rect(&self, r: &Rect) -> Option<u32> {
        if self.screens.is_empty() {
            return None;
        }
        if let Some(s) = self.screens.iter().find(|s| s.contains(r)) {
            return Some(s.index);
        }
        let best = self
            .screens
            .iter()
            .map(|s| (s.index, overlap_area(r, &s.bounds())))
            .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        match best {
            Some((idx, area)) if area > 0.0 => Some(idx),
            _ => Some(self.screens[0].index),
        }
    }
}

fn overlap_area(a: &Rect, b: &Rect) -> f64 {
    let x = (a.x + a.w).min(b.x + b.w) - a.x.max(b.x);
    let y = (a.y + a.h).min(b.y + b.h) - a.y.max(b.y);
    if x <= 0.0 || y <= 0.0 {
        0.0
    } else {
        x * y
    }
}