use super::{redactions_from, RawClick, RawKey, RawRedaction};
use crate::domain::{
    Annotation, AnnotationType, Document, Shot, ShotMode, Step, StepKind, TargetInfo,
};
use crate::privacy;

/// 把平台事件加工成 `Step` 追加进文档，并负责噪声过滤与文案初稿。
pub struct StepRecorder {
    origin_ms: Option<u64>,
    /// 连续滚动合并窗口：同一区域、短时间内的滚动折叠成一个步骤。
    last_scroll: Option<(String, u64)>,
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
            last_scroll: None,
        }
    }

    pub fn reset(&mut self) {
        self.origin_ms = None;
        self.last_scroll = None;
    }

    fn rel(&mut self, t: u64) -> u64 {
        let origin = *self.origin_ms.get_or_insert(t);
        t.saturating_sub(origin)
    }

    /// 返回新步骤；被过滤（噪声）或合并进旧步骤时返回 `None`。
    pub fn push_click(&mut self, doc: &mut Document, click: RawClick, redact: &[RawRedaction]) -> Option<usize> {
        let t_ms = self.rel(click.t_ms);
        let shot = click.shot_file.map(|file| Shot {
            file,
            screen_index: click.screen_index,
            scale_factor: click.scale_factor,
            frame_bounds: click.frame_bounds,
            mode: if click.pre_action { ShotMode::Pre } else { ShotMode::Current },
        });

        let annotation = click
            .target
            .as_ref()
            .and_then(|t| t.bounds)
            .filter(|b| !b.is_empty())
            .map(|b| Annotation {
                id: uuid::Uuid::now_v7().to_string(),
                kind: AnnotationType::Rect,
                r: b.to_fraction(click.frame_bounds),
                confidence: 1.0,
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
            redactions,
            note: String::new(),
            hidden: false,
            t_ms,
        };
        self.fill_text(&mut step);

        // 连续滚动合并：同一画面内 1.5 秒内的滚动视为一次。
        if step.kind == StepKind::Scroll {
            let screen = step.shot.as_ref().map(|s| s.screen_index).unwrap_or(0).to_string();
            if let Some((prev, last_t)) = &self.last_scroll {
                if *prev == screen && t_ms.saturating_sub(*last_t) < 1500 {
                    self.last_scroll = Some((screen, t_ms));
                    return None;
                }
            }
            self.last_scroll = Some((screen, t_ms));
        } else {
            self.last_scroll = None;
        }

        if step.kind == StepKind::Type {
            // 普通打字不单独成步：内容敏感且噪声大，由快捷键步骤承载意图。
            return None;
        }

        doc.steps.push(step);
        doc.touch();
        Some(doc.steps.len() - 1)
    }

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