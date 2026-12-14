use super::{redactions_from, RawClick, RawKey, RawRedaction};
use crate::domain::{
    Annotation, AnnotationType, Document, Rect, Shot, ShotMode, Step, StepKind, TargetInfo,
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

pub struct StepRecorder {
    origin_ms: Option<u64>,
    /// 自动圈选形状，默认圆形；由设置注入。
    annotation_shape: AnnotationType,
    /// 上一次被接受的滚动步骤时间（相对录制起点），用于合并连续滚动。
    last_scroll_ms: Option<u64>,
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
        }
    }

    pub fn reset(&mut self) {
        self.origin_ms = None;
        self.last_scroll_ms = None;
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

        // 先生成标注（需借用 click 的坐标/控件界），再做字段 move。
        let annotation = auto_circle_annotation(&click, self.annotation_shape);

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
    }
}
/// 生成"红色圆圈"自动标注（比例坐标）。
///
/// **圆心固定在点击点**，保证红圈始终落在用户实际点击的位置。半径优先参考被点
/// 控件的外框（取其长边一半），但当控件界明显过大（例如 AX 只命中了整块
/// `AXScrollArea` 容器，覆盖大半个屏幕）时，说明它不是真正的目标控件，此时退回
/// 固定半径，避免画出占满全屏的巨型圆圈。
fn auto_circle_annotation(click: &RawClick, shape: AnnotationType) -> Option<Annotation> {
    let frame = click.frame_bounds;
    let cx = click.x;
    let cy = click.y;

    // 参考控件界决定半径，但排除"容器级"超大界。
        let control_radius = click
        .target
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
