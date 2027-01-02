use super::{
    redactions_from, RawClick, RawDrag, RawKey, RawRedaction, RawSelection, RawTextSelect, RawZoom,
};
use crate::domain::{
    Annotation, AnnotationType, Document, DragInfo, Rect, SelectionItem, Shot, ShotMode, Step,
    StepDetail, StepKind, TargetInfo, ZoomInfo,
};
use crate::privacy;

/// 把平台事件加工成 `Step` 追加进文档，并生成文案初稿与自动圈选。
///
/// 策略：**每一次点击/双击/右键/快捷键/滚动都各自生成一个独立步骤**，不做自动
/// 合并或去重。冗余步骤由用户在编辑器里手动删除即可（用户体验优先于自动精简）。
/// 连续滚动的合并窗口：同一窗口内的后续滚动不再生成新步骤。
/// 一次滚动手势通常持续数十到数百毫秒，800ms 可把它归并为 1 步；
/// 明显间隔（>800ms）的两次滚动仍各自成步。
const SCROLL_COALESCE_MS: u64 = 800;
/// 连续缩放手势合并窗口（Ctrl+滚轮 / 快捷键连按）。
const ZOOM_COALESCE_MS: u64 = 800;

pub struct StepRecorder {
    origin_ms: Option<u64>,
    /// 自动圈选形状，默认圆形；由设置注入。
    annotation_shape: AnnotationType,
    /// 上一次被接受的滚动步骤时间（相对录制起点），用于合并连续滚动。
    last_scroll_ms: Option<u64>,
    /// 上一次被接受的缩放步骤时间，用于合并连续缩放。
    last_zoom_ms: Option<u64>,
}

impl Default for StepRecorder {
    fn default() -> Self {
        Self::new()
    }
}

impl StepRecorder {
    pub fn new() -> Self {
        StepRecorder {
            origin_ms: None,
            annotation_shape: AnnotationType::Ellipse,
            last_scroll_ms: None,
            last_zoom_ms: None,
        }
    }

    pub fn reset(&mut self) {
        self.origin_ms = None;
        self.last_scroll_ms = None;
        self.last_zoom_ms = None;
    }

    /// 设置自动圈选形状（圆形 -> Ellipse，方形 -> Rect）。
    pub fn set_annotation_shape(&mut self, shape: AnnotationType) {
        self.annotation_shape = shape;
    }

    pub fn annotation_shape(&self) -> AnnotationType {
        self.annotation_shape
    }

    fn rel(&mut self, t: u64) -> u64 {
        let origin = *self.origin_ms.get_or_insert(t);
        t.saturating_sub(origin)
    }

    /// 把一次点击/双击/右键/滚动加工为步骤并返回其下标。
    ///
    /// 不生成步骤的情况：`StepKind::Type`（普通打字），以及 **同一合并窗口内的
    /// 连续滚动**（返回 `None`）。点击/双击/右键/快捷键仍各自成步。
    pub fn push_click(&mut self, doc: &mut Document, click: RawClick, redact: &[RawRedaction]) -> Option<usize> {
        // 普通打字不单独成步：内容敏感且不属于"可复现的界面操作"。
        if click.kind == StepKind::Type {
            return None;
        }

        let t_ms = self.rel(click.t_ms);

        // 连滚合并：一次滚动手势会产生大量高频 wheel 事件，只保留窗口内的第一帧。
        if click.kind == StepKind::Scroll {
            if let Some(last) = self.last_scroll_ms {
                if t_ms.saturating_sub(last) < SCROLL_COALESCE_MS {
                    return None;
                }
            }
            self.last_scroll_ms = Some(t_ms);
        } else {
            // 非滚动操作打断了滚动序列，下次滚动重新计步。
            self.last_scroll_ms = None;
        }
        if click.kind != StepKind::Scroll {
            self.last_zoom_ms = None;
        }

        // 先生成标注（需借用 click 的坐标/控件界），再做字段 move。
        let annotation = auto_circle_annotation_at(
            click.x,
            click.y,
            &click.target,
            click.frame_bounds,
            self.annotation_shape,
        );

        let shot = click.shot_file.map(|file| Shot {
            file,
            screen_index: click.screen_index,
            scale_factor: click.scale_factor,
            frame_bounds: click.frame_bounds,
            mode: if click.pre_action { ShotMode::Pre } else { ShotMode::Current },
        });

        let redactions = redactions_from(redact, &click.frame_bounds);
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: click.kind,
            title: String::new(),
            description: String::new(),
            key: None,
            shot,
            target: click.target,
            annotation,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions,
            note: String::new(),
            hidden: false,
            t_ms,
            detail: None,
        };
        self.fill_text(&mut step);

        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    /// 多选 / 选择事件（复选框、列表项、表格行）独立成步。
    pub fn push_selection(&mut self, doc: &mut Document, raw: RawSelection) -> Option<usize> {
        let t_ms = self.rel(raw.t_ms);
        self.last_scroll_ms = None;
        self.last_zoom_ms = None;
        let annotation = auto_circle_annotation_at(
            raw.x,
            raw.y,
            &raw.target,
            raw.frame_bounds,
            self.annotation_shape,
        );
        let detail = if raw.items.is_empty() {
            None
        } else {
            Some(StepDetail {
                selection: raw.items,
                ..StepDetail::default()
            })
        };
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: StepKind::MultiSelect,
            title: String::new(),
            description: String::new(),
            key: None,
            shot: raw.shot_file.map(|file| Shot {
                file,
                screen_index: raw.screen_index,
                scale_factor: raw.scale_factor,
                frame_bounds: raw.frame_bounds,
                mode: if raw.pre_action { ShotMode::Pre } else { ShotMode::Current },
            }),
            target: raw.target,
            annotation,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions: Vec::new(),
            note: String::new(),
            hidden: false,
            t_ms,
            detail,
        };
        self.fill_text(&mut step);
        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    /// 选中文字事件：优先框选选中区域，否则退回点/控件圈选。
    pub fn push_text_select(&mut self, doc: &mut Document, raw: RawTextSelect) -> Option<usize> {
        let t_ms = self.rel(raw.t_ms);
        self.last_scroll_ms = None;
        self.last_zoom_ms = None;
        let annotation = raw
            .rect
            .filter(|r| r.w >= 4.0 && r.h >= 4.0)
            .and_then(|r| annotation_rect(r.inflate(4.0), raw.frame_bounds))
            .or_else(|| {
                auto_circle_annotation_at(
                    raw.x,
                    raw.y,
                    &raw.target,
                    raw.frame_bounds,
                    self.annotation_shape,
                )
            });
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: StepKind::TextSelect,
            title: String::new(),
            description: String::new(),
            key: None,
            shot: raw.shot_file.map(|file| Shot {
                file,
                screen_index: raw.screen_index,
                scale_factor: raw.scale_factor,
                frame_bounds: raw.frame_bounds,
                mode: if raw.pre_action { ShotMode::Pre } else { ShotMode::Current },
            }),
            target: raw.target,
            annotation,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions: Vec::new(),
            note: String::new(),
            hidden: false,
            t_ms,
            detail: Some(StepDetail {
                selected_text: Some(raw.text),
                ..StepDetail::default()
            }),
        };
        self.fill_text(&mut step);
        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    /// 缩放事件：连续缩放手势在合并窗口内只保留第一步。
    pub fn push_zoom(&mut self, doc: &mut Document, raw: RawZoom) -> Option<usize> {
        let t_ms = self.rel(raw.t_ms);
        if let Some(last) = self.last_zoom_ms {
            if t_ms.saturating_sub(last) < ZOOM_COALESCE_MS {
                return None;
            }
        }
        self.last_zoom_ms = Some(t_ms);
        self.last_scroll_ms = None;
        let annotation = auto_circle_annotation_at(
            raw.x,
            raw.y,
            &raw.target,
            raw.frame_bounds,
            self.annotation_shape,
        );
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: StepKind::Zoom,
            title: String::new(),
            description: String::new(),
            key: None,
            shot: raw.shot_file.map(|file| Shot {
                file,
                screen_index: raw.screen_index,
                scale_factor: raw.scale_factor,
                frame_bounds: raw.frame_bounds,
                mode: if raw.pre_action { ShotMode::Pre } else { ShotMode::Current },
            }),
            target: raw.target,
            annotation,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions: Vec::new(),
            note: String::new(),
            hidden: false,
            t_ms,
            detail: Some(StepDetail {
                zoom: Some(ZoomInfo {
                    direction: raw.direction,
                    method: raw.method,
                    delta: raw.delta,
                }),
                ..StepDetail::default()
            }),
        };
        self.fill_text(&mut step);
        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    /// 拖动事件（滑块 / 滚动条 / 一般拖拽）。
    pub fn push_drag(&mut self, doc: &mut Document, raw: RawDrag) -> Option<usize> {
        let t_ms = self.rel(raw.t_ms);
        self.last_scroll_ms = None;
        self.last_zoom_ms = None;
        let drag_rect = Rect::new(
            raw.from_x.min(raw.to_x),
            raw.from_y.min(raw.to_y),
            (raw.to_x - raw.from_x).abs(),
            (raw.to_y - raw.from_y).abs(),
        );
        let annotation = annotation_rect(drag_rect.inflate(12.0), raw.frame_bounds).or_else(|| {
            auto_circle_annotation_at(
                raw.from_x,
                raw.from_y,
                &raw.target,
                raw.frame_bounds,
                self.annotation_shape,
            )
        });
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: StepKind::Drag,
            title: String::new(),
            description: String::new(),
            key: None,
            shot: raw.shot_file.map(|file| Shot {
                file,
                screen_index: raw.screen_index,
                scale_factor: raw.scale_factor,
                frame_bounds: raw.frame_bounds,
                mode: if raw.pre_action { ShotMode::Pre } else { ShotMode::Current },
            }),
            target: raw.target,
            annotation,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions: Vec::new(),
            note: String::new(),
            hidden: false,
            t_ms,
            detail: Some(StepDetail {
                drag: Some(DragInfo {
                    from_x: raw.from_x,
                    from_y: raw.from_y,
                    to_x: raw.to_x,
                    to_y: raw.to_y,
                }),
                ..StepDetail::default()
            }),
        };
        self.fill_text(&mut step);
        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    /// 每个带修饰键的快捷键都独立成步；裸字符输入不记录（隐私 + 噪声）。
    pub fn push_key(&mut self, doc: &mut Document, key: RawKey) -> Option<usize> {
        if !privacy::is_shortcut(&key.combo) {
            return None;
        }
        let t_ms = self.rel(key.t_ms);
        self.last_scroll_ms = None;
        self.last_zoom_ms = None;
        let mut step = Step {
            id: uuid::Uuid::now_v7().to_string(),
            kind: StepKind::KeyPress,
            title: String::new(),
            description: String::new(),
            key: Some(key.combo.clone()),
            shot: key.shot_file.map(|file| Shot {
                file,
                screen_index: key.screen_index,
                scale_factor: key.scale_factor,
                frame_bounds: key.frame_bounds,
                mode: ShotMode::Pre,
            }),
            target: None,
            annotation: None,
            manual_annotations: Vec::new(),
            text_annotations: Vec::new(),
            redactions: Vec::new(),
            note: String::new(),
            hidden: false,
            t_ms,
            detail: None,
        };
        self.fill_text(&mut step);
        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

    fn fill_text(&self, step: &mut Step) {
        let (title, desc) = draft_copy(step);
        step.title = title;
        step.description = desc;
    }
}

fn key_of(target: &Option<TargetInfo>) -> Option<String> {
    target.as_ref().and_then(|t| t.label()).map(|s| s.to_string())
}

/// 规则文案初稿。AI 不可用时产品依然可用（见 README 约束 2）。
pub fn draft_copy(step: &Step) -> (String, String) {
    match step.kind {
        StepKind::Click | StepKind::Manual | StepKind::Focus => {
            let title = key_of(&step.target)
                .map(|k| format!("点击「{k}」"))
                .unwrap_or_else(|| "点击界面".into());
            let desc = step
                .target
                .as_ref()
                .map(|t| {
                    if t.path.is_empty() {
                        format!("在界面中找到「{}」并点击。", t.label().unwrap_or("目标"))
                    } else {
                        format!("在「{}」中点击「{}」。", t.path, t.label().unwrap_or("目标"))
                    }
                })
                .unwrap_or_else(|| "点击界面中的目标位置。".into());
            (title, desc)
        }
        StepKind::DoubleClick => {
            let title = key_of(&step.target)
                .map(|k| format!("双击「{k}」"))
                .unwrap_or_else(|| "双击界面".into());
            (title, "双击目标以打开它。".into())
        }
        StepKind::RightClick => {
            let title = key_of(&step.target)
                .map(|k| format!("右键「{k}」"))
                .unwrap_or_else(|| "在目标上右键".into());
            (title, "在目标上打开右键菜单。".into())
        }
        StepKind::KeyPress => {
            let combo = step.key.clone().unwrap_or_default();
            (format!("按下 {combo}"), format!("使用快捷键 {combo}。"))
        }
        StepKind::Scroll => ("滚动页面".into(), "滚动视图以查看后续内容。".into()),
        StepKind::Type => ("输入内容".into(), "在输入框中键入内容。".into()),
        StepKind::MultiSelect => multi_select_copy(step),
        StepKind::TextSelect => text_select_copy(step),
        StepKind::Zoom => zoom_copy(step),
        StepKind::Drag => drag_copy(step),
    }
}

fn multi_select_copy(step: &Step) -> (String, String) {
    let items: &[SelectionItem] = step
        .detail
        .as_ref()
        .map(|d| d.selection.as_slice())
        .unwrap_or(&[]);
    if items.is_empty() {
        return ("多选操作".into(), "在界面中调整了选项的选择状态。".into());
    }
    let first = &items[0];
    let name = if first.name.trim().is_empty() { "选项" } else { first.name.trim() };
    let selected_count = items
        .iter()
        .filter(|it| matches!(it.state.as_str(), "selected" | "checked" | "indeterminate"))
        .count();
    let title = match first.state.as_str() {
        "checked" => format!("勾选「{name}」"),
        "unchecked" => format!("取消勾选「{name}」"),
        "indeterminate" => format!("切换勾选「{name}」"),
        "deselected" => format!("取消选中「{name}」"),
        "selected" if items.len() > 1 => format!("多选（已选 {selected_count} 项）"),
        "selected" => format!("选中「{name}」"),
        _ => format!("选择「{name}」"),
    };
    let mut parts: Vec<String> = Vec::new();
    for it in items.iter().take(12) {
        let n = if it.name.trim().is_empty() { "未命名项" } else { it.name.trim() };
        let r = if it.role.trim().is_empty() {
            String::new()
        } else {
            format!("（{}）", it.role.trim())
        };
        parts.push(format!(
            "{}{}：{}",
            n,
            r,
            crate::domain::selection_state_label(&it.state)
        ));
    }
    let mut desc = format!("选择项：{}", parts.join("、"));
    if selected_count > 1 {
        desc.push_str(&format!("；当前共选中 {selected_count} 项"));
    }
    if let Some(t) = &step.target {
        if !t.path.is_empty() {
            desc.push_str(&format!("（位置：{}）", t.path));
        }
    }
    desc.push('。');
    (title, desc)
}

fn text_select_copy(step: &Step) -> (String, String) {
    let text = step
        .detail
        .as_ref()
        .and_then(|d| d.selected_text.as_deref())
        .unwrap_or("")
        .trim();
    if text.is_empty() {
        return ("选中文字".into(), "在界面中选中了一段文字。".into());
    }
    let compact: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let snippet: String = compact.chars().take(18).collect();
    let title = if compact.chars().count() > 18 {
        format!("选中文字「{snippet}…」")
    } else {
        format!("选中文字「{snippet}」")
    };
    let mut desc = format!("选中文本内容：「{text}」");
    if let Some(t) = &step.target {
        let place = if !t.path.is_empty() {
            t.path.as_str()
        } else {
            t.label().unwrap_or("")
        };
        if !place.is_empty() {
            desc.push_str(&format!("（位置：{place}）"));
        }
    }
    desc.push('。');
    (title, desc)
}

fn zoom_copy(step: &Step) -> (String, String) {
    let zoom = step.detail.as_ref().and_then(|d| d.zoom.as_ref());
    let direction = zoom.map(|z| z.direction.as_str()).unwrap_or("in");
    let method = zoom.map(|z| z.method.as_str()).unwrap_or("");
    let delta = zoom.map(|z| z.delta).unwrap_or(0.0);
    let title = match direction {
        "out" => "缩小视图",
        "reset" => "重置缩放",
        _ => "放大视图",
    };
    let how = match method {
        "ctrl+wheel" => format!(
            "使用 Ctrl + 滚轮{}视图{}",
            if direction == "out" { "缩小" } else { "放大" },
            if delta != 0.0 {
                format!("（滚轮 {:+}）", delta as i32)
            } else {
                String::new()
            }
        ),
        "pinch" => format!(
            "使用触控板捏合{}视图",
            if direction == "out" { "缩小" } else { "放大" }
        ),
        "shortcut" => format!(
            "使用缩放快捷键{}视图",
            match direction {
                "out" => "缩小",
                "reset" => "重置",
                _ => "放大",
            }
        ),
        _ => match direction {
            "out" => "缩小当前视图".into(),
            "reset" => "重置当前视图缩放".into(),
            _ => "放大当前视图".into(),
        },
    };
    let mut desc = format!("{how}。");
    if let Some(t) = &step.target {
        if let Some(label) = t.label() {
            desc.push_str(&format!("目标：{label}。"));
        }
    }
    (title.into(), desc)
}

fn drag_copy(step: &Step) -> (String, String) {
    let drag = step.detail.as_ref().and_then(|d| d.drag.as_ref());
    let role_name = step.target.as_ref().and_then(|t| match t.role.as_str() {
        "UIA:50015" | "UIA:50027" => Some("滑块"),
        "UIA:50014" => Some("滚动条"),
        "UIA:50004" => Some("输入框"),
        "UIA:50020" | "UIA:50030" => Some("文本"),
        _ => None,
    });
    let title = key_of(&step.target)
        .map(|k| format!("拖动「{k}」"))
        .or_else(|| role_name.map(|k| format!("拖动「{k}」")))
        .unwrap_or_else(|| "拖动界面元素".into());
    let mut desc = match drag {
        Some(d) => format!(
            "从 ({:.0}, {:.0}) 拖动到 ({:.0}, {:.0})。",
            d.from_x, d.from_y, d.to_x, d.to_y
        ),
        None => "拖动界面元素调整位置或数值。".into(),
    };
    if let Some(t) = &step.target {
        if !t.path.is_empty() {
            desc.push_str(&format!("位置：{}。", t.path));
        }
    }
    (title, desc)
}

/// 生成"红色圆圈"自动标注（比例坐标）。
///
/// **圆心固定在点击点**，保证红圈始终落在用户实际点击的位置。半径优先参考被点
/// 控件的外框（取其长边一半），但当控件界明显过大（例如 AX 只命中了整块
/// `AXScrollArea` 容器，覆盖大半个屏幕）时，说明它不是真正的目标控件，此时退回
/// 固定半径，避免画出占满全屏的巨型圆圈。
fn auto_circle_annotation_at(
    cx: f64,
    cy: f64,
    target: &Option<TargetInfo>,
    frame: Rect,
    shape: AnnotationType,
) -> Option<Annotation> {
    // 参考控件界决定半径，但排除"容器级"超大界。
    let control_radius = target
        .as_ref()
        .and_then(|t| t.bounds)
        .filter(|b| !b.is_empty())
        .and_then(|b| {
            // 用"控件长边相对画面宽度"判断是否为容器，比面积比更不受宽高比影响：
            // 滚动区、分栏、整窗这类容器长边通常接近或超过画面宽度的一半；
            // 真正的按钮/图标/菜单项都很小。超过 35% 视为容器，用固定半径。
            let longest = b.w.max(b.h);
            if longest > frame.w * 0.35 {
                None
            } else {
                // 半径取长边一半 + 15% 边距，并夹在 [14px, 120px] 之间。
                Some((longest / 2.0 * 1.15).clamp(14.0, 120.0))
            }
        });

    let radius = control_radius.unwrap_or(46.0_f64.max(46.0));
    let circle = Rect::new(cx - radius, cy - radius, radius * 2.0, radius * 2.0);

    Some(Annotation {
        id: uuid::Uuid::now_v7().to_string(),
        kind: shape,
        r: circle.to_fraction(frame),
        confidence: 1.0,
    })
}

/// 用给定屏幕矩形生成矩形标注（比例坐标，略作夹取）。
pub(crate) fn annotation_rect(rect: Rect, frame: Rect) -> Option<Annotation> {
    if rect.is_empty() || frame.w <= 0.0 || frame.h <= 0.0 {
        return None;
    }
    let mut frac = rect.to_fraction(frame);
    frac = frac.inflate(0.003);
    frac.x = frac.x.max(0.0);
    frac.y = frac.y.max(0.0);
    frac.w = frac.w.min(1.0 - frac.x);
    frac.h = frac.h.min(1.0 - frac.y);
    if frac.w <= 0.0 || frac.h <= 0.0 {
        return None;
    }
    Some(Annotation {
        id: uuid::Uuid::now_v7().to_string(),
        kind: AnnotationType::Rect,
        r: frac,
        confidence: 1.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Rect, StepKind};

    fn frame() -> Rect {
        Rect::new(0.0, 0.0, 1920.0, 1080.0)
    }

    fn raw_click(kind: StepKind, t_ms: u64) -> RawClick {
        RawClick {
            kind,
            x: 100.0,
            y: 100.0,
            t_ms,
            target: None,
            shot_file: None,
            frame_bounds: frame(),
            screen_index: 0,
            scale_factor: 1.0,
            pre_action: true,
        }
    }

    fn raw_key(combo: &str, t_ms: u64) -> RawKey {
        RawKey {
            combo: combo.to_string(),
            t_ms,
            shot_file: None,
            frame_bounds: frame(),
            screen_index: 0,
            scale_factor: 1.0,
        }
    }

    fn raw_zoom(t_ms: u64) -> RawZoom {
        RawZoom {
            direction: "in".into(),
            method: "ctrl+wheel".into(),
            delta: 120.0,
            x: 100.0,
            y: 100.0,
            t_ms,
            target: None,
            shot_file: None,
            frame_bounds: frame(),
            screen_index: 0,
            scale_factor: 1.0,
            pre_action: true,
        }
    }

    #[test]
    fn scroll_merges_within_window_and_resets_on_other_step() {
        let mut rec = StepRecorder::new();
        let mut doc = Document::new("t");
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Scroll, 1_000), &[]).is_some());
        // 800ms 内的连续滚动合并，只保留第一帧。
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Scroll, 1_500), &[]).is_none());
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Scroll, 1_700), &[]).is_none());
        // 距上次被接受的滚动超过 800ms，重新成步。
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Scroll, 1_900), &[]).is_some());
        // 非滚动操作打断滚动序列，下次滚动立即可成步。
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Click, 2_000), &[]).is_some());
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Scroll, 2_100), &[]).is_some());
        assert_eq!(doc.steps.len(), 4);
    }

    #[test]
    fn zoom_merges_within_window_and_click_resets() {
        let mut rec = StepRecorder::new();
        let mut doc = Document::new("t");
        assert!(rec.push_zoom(&mut doc, raw_zoom(1_000)).is_some());
        assert!(rec.push_zoom(&mut doc, raw_zoom(1_500)).is_none());
        // 普通点击打断缩放序列。
        assert!(rec.push_click(&mut doc, raw_click(StepKind::Click, 1_600), &[]).is_some());
        assert!(rec.push_zoom(&mut doc, raw_zoom(1_700)).is_some());
        assert_eq!(doc.steps.len(), 3);
    }

    #[test]
    fn key_filter_drops_shift_only_and_bare_keys() {
        let mut rec = StepRecorder::new();
        let mut doc = Document::new("t");
        assert!(rec.push_key(&mut doc, raw_key("Shift+A", 1_000)).is_none());
        assert!(rec.push_key(&mut doc, raw_key("⇧A", 1_100)).is_none());
        assert!(rec.push_key(&mut doc, raw_key("S", 1_200)).is_none());
        assert!(rec.push_key(&mut doc, raw_key("Ctrl+S", 1_300)).is_some());
        assert!(rec.push_key(&mut doc, raw_key("⌘S", 1_400)).is_some());
        assert!(rec.push_key(&mut doc, raw_key("Ctrl+Shift+A", 1_500)).is_some());
        assert_eq!(doc.steps.len(), 3);
        assert_eq!(doc.steps[0].kind, StepKind::KeyPress);
        assert_eq!(doc.steps[0].key.as_deref(), Some("Ctrl+S"));
    }

    #[test]
    fn click_without_target_still_records_with_annotation() {
        let mut rec = StepRecorder::new();
        let mut doc = Document::new("t");
        let idx = rec.push_click(&mut doc, raw_click(StepKind::Click, 5_000), &[]).unwrap();
        let step = &doc.steps[idx];
        assert_eq!(step.title, "点击界面");
        assert!(step.annotation.is_some());
        // 时间戳相对录制起点。
        assert_eq!(step.t_ms, 0);
        let idx2 = rec.push_click(&mut doc, raw_click(StepKind::Click, 5_250), &[]).unwrap();
        assert_eq!(doc.steps[idx2].t_ms, 250);
    }
}
