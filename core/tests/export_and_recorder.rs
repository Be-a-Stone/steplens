use steplens_core::events::{RawClick, RawKey, StepRecorder};
use steplens_core::export::{to_html, to_markdown};
use steplens_core::{
    AnnotationType, Document, Rect, ScreenInfo, StepKind, TargetInfo,
};

fn screen() -> ScreenInfo {
    ScreenInfo {
        index: 0,
        scale_factor: 2.0,
        x: 0.0,
        y: 0.0,
        w: 3456.0,
        h: 2234.0,
    }
}

fn click(x: f64, y: f64, bounds: Option<Rect>, t: u64) -> RawClick {
    RawClick {
        kind: StepKind::Click,
        x,
        y,
        t_ms: t,
        target: bounds.map(|b| TargetInfo {
            role: "AXButton".into(),
            name: "导出".into(),
            description: String::new(),
            path: "主窗口 > 工具栏".into(),
            bounds: Some(b),
        }),
        shot_file: Some(format!("shot-{t}.png")),
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
        pre_action: true,
    }
}

#[test]
fn rect_fraction_roundtrip() {
    let frame = Rect::new(0.0, 0.0, 1000.0, 500.0);
    let r = Rect::new(250.0, 100.0, 100.0, 50.0);
    let f = r.to_fraction(frame);
    assert!((f.x - 0.25).abs() < 1e-9);
    assert!((f.y - 0.2).abs() < 1e-9);
    assert!((f.w - 0.1).abs() < 1e-9);
    assert!((f.h - 0.1).abs() < 1e-9);
}

#[test]
fn recorder_builds_annotation_and_copy() {
    let mut doc = Document::new("测试文档");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();

    let rb = Rect::new(100.0, 200.0, 300.0, 80.0);
    let idx = rec
        .push_click(&mut doc, click(250.0, 240.0, Some(rb), 1000), &[])
        .expect("step recorded");
    let step = &doc.steps[idx];

    assert_eq!(step.title, "点击「导出」");
    let ann = step.annotation.as_ref().expect("auto annotation");
    assert_eq!(ann.kind, AnnotationType::Rect);
    assert!((ann.r.w - 300.0 / 3456.0).abs() < 1e-9);
    assert_eq!(step.t_ms, 0);
}

#[test]
fn consecutive_scrolls_merge() {
    let mut doc = Document::new("滚动");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let mut s = click(10.0, 10.0, None, 0);
    s.kind = StepKind::Scroll;
    s.shot_file = Some("a.png".into());
    assert!(rec.push_click(&mut doc, s.clone(), &[]).is_some());
    s.t_ms = 500;
    s.shot_file = Some("b.png".into());
    assert!(rec.push_click(&mut doc, s, &[]).is_none());
    assert_eq!(doc.steps.len(), 1);
}

#[test]
fn type_events_are_dropped_but_shortcuts_kept() {
    let mut doc = Document::new("键盘");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let typed = click(0.0, 0.0, None, 0);
    let mut typed = typed;
    typed.kind = StepKind::Type;
    typed.shot_file = None;
    assert!(rec.push_click(&mut doc, typed, &[]).is_none());

    let k = RawKey {
        combo: "⌘S".into(),
        t_ms: 100,
        shot_file: None,
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
    };
    assert!(rec.push_key(&mut doc, k).is_some());
    assert_eq!(doc.steps[0].title, "按下 ⌘S");

    let bare = RawKey {
        combo: "a".into(),
        t_ms: 200,
        shot_file: None,
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
    };
    assert!(rec.push_key(&mut doc, bare).is_none());
}

#[test]
fn exports_contain_steps_and_shots() {
    let mut doc = Document::new("如何导出报表");
    doc.screens.push(screen());
    doc.capture.app_name = "Numbers".into();
    let mut rec = StepRecorder::new();
    rec.push_click(&mut doc, click(250.0, 240.0, Some(Rect::new(100.0, 200.0, 300.0, 80.0)), 0), &[]);

    let md = to_markdown(&doc);
    assert!(md.contains("# 如何导出报表"));
    assert!(md.contains("## 1. 点击「导出」"));
    assert!(md.contains("shots/shot-0.png"));

    let html = to_html(&doc);
    assert!(html.contains("<title>如何导出报表</title>"));
    assert!(html.contains("class=\"mark auto\""));
    assert!(html.contains("shots/shot-0.png"));
}