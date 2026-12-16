use steplens_core::events::{
    RawClick, RawDrag, RawKey, RawSelection, RawTextSelect, RawZoom, StepRecorder,
};
use steplens_core::export::{to_html, to_markdown};
use steplens_core::{
    AnnotationType, Document, Rect, ScreenInfo, SelectionItem, StepDetail, StepKind, TargetInfo,
    TextAnnotation, ZoomInfo,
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
    assert_eq!(ann.kind, AnnotationType::Ellipse, "自动标注应为红色圆圈（椭圆）");

    // 圆心应落在控件中心 (250, 240)，即比例坐标 (250/3456, 240/2234)。
    let cx = ann.r.x + ann.r.w / 2.0;
    let cy = ann.r.y + ann.r.h / 2.0;
    assert!((cx - 250.0 / 3456.0).abs() < 1e-6, "圆心 x 应位于点击控件中心");
    assert!((cy - 240.0 / 2234.0).abs() < 1e-6, "圆心 y 应位于点击控件中心");

    // 圆圈在物理像素层面是正圆：比例宽 * 画面宽 ≈ 比例高 * 画面高。
    let px_w = ann.r.w * 3456.0;
    let px_h = ann.r.h * 2234.0;
    assert!((px_w - px_h).abs() < 1e-6, "标注在物理像素下应为正圆");

    assert_eq!(step.t_ms, 0);
}

#[test]
fn continuous_scrolls_coalesce_into_one_step() {
    let mut doc = Document::new("连续滚动");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let mut s = click(10.0, 10.0, None, 0);
    s.kind = StepKind::Scroll;
    s.shot_file = Some("a.png".into());
    assert!(rec.push_click(&mut doc, s.clone(), &[]).is_some());

    // 800ms 合并窗口内的高频滚动应被丢弃，不生成新步骤。
    s.t_ms = 200;
    s.shot_file = Some("b.png".into());
    assert!(rec.push_click(&mut doc, s.clone(), &[]).is_none());
    s.t_ms = 600;
    s.shot_file = Some("c.png".into());
    assert!(rec.push_click(&mut doc, s, &[]).is_none());

    assert_eq!(doc.steps.len(), 1, "一次滚动手势只应生成一个步骤");
}

#[test]
fn scrolls_far_apart_each_become_step() {
    let mut doc = Document::new("分开滚动");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let mut s = click(10.0, 10.0, None, 0);
    s.kind = StepKind::Scroll;
    s.shot_file = Some("a.png".into());
    assert!(rec.push_click(&mut doc, s.clone(), &[]).is_some());

    // 超过合并窗口的两次滚动仍是两个步骤。
    s.t_ms = 900;
    s.shot_file = Some("b.png".into());
    assert!(rec.push_click(&mut doc, s, &[]).is_some());

    assert_eq!(doc.steps.len(), 2);
}

#[test]
fn consecutive_clicks_each_become_step() {
    let mut doc = Document::new("多次点击");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();

    // 三次不同位置的点击，即使时间很接近，也必须各自生成一个步骤。
    let positions = [(100.0, 120.0), (400.0, 500.0), (800.0, 300.0)];
    for (i, (x, y)) in positions.iter().enumerate() {
        let mut c = click(*x, *y, None, (i as u64) * 100);
        c.shot_file = Some(format!("shot-{i}.png"));
        let idx = rec
            .push_click(&mut doc, c, &[])
            .unwrap_or_else(|| panic!("第 {i} 次点击应生成步骤"));
        assert_eq!(idx, i, "步骤下标应依次递增");
    }
    assert_eq!(doc.steps.len(), 3, "三次点击应产生三个独立步骤");
    // 每个步骤都带红圈、且圆心对应各自的点击位置。
    for (step, (x, y)) in doc.steps.iter().zip(positions.iter()) {
        let ann = step.annotation.as_ref().expect("每步都应有自动红圈");
        let cx = ann.r.x + ann.r.w / 2.0;
        let cy = ann.r.y + ann.r.h / 2.0;
        assert!((cx - x / 3456.0).abs() < 1e-6);
        assert!((cy - y / 2234.0).abs() < 1e-6);
    }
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

#[test]
fn text_annotations_appear_in_exports() {
    let mut doc = Document::new("文字标注");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    rec.push_click(
        &mut doc,
        click(250.0, 240.0, Some(Rect::new(100.0, 200.0, 300.0, 80.0)), 0),
        &[],
    );
    doc.steps[0].text_annotations.push(TextAnnotation {
        id: "t1".into(),
        text: "注意这里".into(),
        x: 0.1,
        y: 0.2,
        size: 0.03,
    });

    let html = to_html(&doc);
    assert!(html.contains("textmark"), "HTML 应包含文字标注层");
    assert!(html.contains("注意这里"));

    let md = to_markdown(&doc);
    assert!(md.contains("标注：注意这里"), "Markdown 应附带标注文本");
}

#[test]
fn circle_falls_back_to_click_point_when_no_control() {
    let mut doc = Document::new("无控件");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    // 无 target：只有点击坐标 (500, 600)。
    let idx = rec
        .push_click(&mut doc, click(500.0, 600.0, None, 0), &[])
        .expect("step recorded");
    let ann = doc.steps[idx].annotation.as_ref().expect("auto annotation");
    assert_eq!(ann.kind, AnnotationType::Ellipse);
    let cx = ann.r.x + ann.r.w / 2.0;
    let cy = ann.r.y + ann.r.h / 2.0;
    assert!((cx - 500.0 / 3456.0).abs() < 1e-6);
    assert!((cy - 600.0 / 2234.0).abs() < 1e-6);
}
#[test]
fn circle_centered_on_click_when_control_is_huge_container() {
    let mut doc = Document::new("容器级控件");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    // AX 命中的是整屏 ScrollArea（3400x2000，远超画面 40%）。
    let huge = Rect::new(0.0, 0.0, 3400.0, 2000.0);
    let idx = rec
        .push_click(&mut doc, click(800.0, 500.0, Some(huge), 0), &[])
        .expect("step recorded");
    let ann = doc.steps[idx].annotation.as_ref().expect("auto annotation");
    let cx = ann.r.x + ann.r.w / 2.0;
    let cy = ann.r.y + ann.r.h / 2.0;
    // 圆心必须仍在点击点，而不是容器中心。
    assert!((cx - 800.0 / 3456.0).abs() < 1e-6);
    assert!((cy - 500.0 / 2234.0).abs() < 1e-6);
    // 半径应退回到固定小圆（约 46px），不能是半屏。
    let px_radius = ann.r.w * 3456.0 / 2.0;
    assert!(px_radius < 100.0, "容器级控件不应画出大圆，实际半径 {px_radius}");
}

#[test]
fn annotation_shape_is_configurable() {
    let mut doc = Document::new("方形圈选");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    rec.set_annotation_shape(AnnotationType::Rect);
    let idx = rec
        .push_click(&mut doc, click(100.0, 100.0, None, 0), &[])
        .expect("step recorded");
    let ann = doc.steps[idx].annotation.as_ref().expect("auto annotation");
    assert_eq!(ann.kind, AnnotationType::Rect, "设置为方形后应生成矩形标注");
}

#[test]
fn medium_container_uses_fixed_radius() {
    let mut doc = Document::new("中等容器");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    // 分栏视图这类中等容器（Retina 2x 下约 1480px，长边超过画面宽 35%）应退回固定半径。
    let mid = Rect::new(400.0, 200.0, 1480.0, 1480.0);
    let idx = rec
        .push_click(&mut doc, click(1000.0, 800.0, Some(mid), 0), &[])
        .expect("step recorded");
    let ann = doc.steps[idx].annotation.as_ref().expect("auto annotation");
    let cx = ann.r.x + ann.r.w / 2.0;
    let cy = ann.r.y + ann.r.h / 2.0;
    assert!((cx - 1000.0 / 3456.0).abs() < 1e-6);
    assert!((cy - 800.0 / 2234.0).abs() < 1e-6);
    // 固定半径 46px（直径 92px），不能是 740px 的容器半径。
    let px_diameter = ann.r.w * 3456.0;
    assert!(px_diameter < 120.0, "中等容器应退回固定半径，实际直径 {px_diameter}");
}


#[test]
fn selection_steps_record_items_and_states() {
    let mut doc = Document::new("多选");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let raw = RawSelection {
        x: 250.0,
        y: 240.0,
        t_ms: 1000,
        items: vec![
            SelectionItem { name: "选项 A".into(), role: "复选框".into(), state: "checked".into() },
            SelectionItem { name: "选项 B".into(), role: "复选框".into(), state: "unchecked".into() },
        ],
        target: Some(TargetInfo {
            role: "UIA:50002".into(),
            name: "选项 A".into(),
            description: String::new(),
            path: "设置 > 选项 A".into(),
            bounds: Some(Rect::new(200.0, 220.0, 40.0, 40.0)),
        }),
        shot_file: Some("sel.png".into()),
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
        pre_action: true,
    };
    let idx = rec.push_selection(&mut doc, raw).expect("selection step");
    let step = &doc.steps[idx];
    assert_eq!(step.kind, StepKind::MultiSelect);
    let detail = step.detail.as_ref().expect("detail");
    assert_eq!(detail.selection.len(), 2);
    assert_eq!(detail.selection[0].state, "checked");
    assert!(step.title.contains("勾选"), "title={}", step.title);
    assert!(step.description.contains("选项 A"), "desc={}", step.description);
    assert!(step.description.contains("已勾选"), "desc={}", step.description);
    assert!(!detail.is_empty());

    // 序列化保持 camelCase 且可回读。
    let json = serde_json::to_string(step).unwrap();
    assert!(json.contains("\"detail\""));
    assert!(json.contains("\"selection\""));
    let back: steplens_core::Step = serde_json::from_str(&json).unwrap();
    assert_eq!(back.detail.unwrap().selection[0].name, "选项 A");
}

#[test]
fn text_select_step_uses_rect_annotation_and_detail() {
    let mut doc = Document::new("选中文字");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let raw = RawTextSelect {
        text: "这是一段被选中的文字内容".into(),
        rect: Some(Rect::new(100.0, 200.0, 300.0, 40.0)),
        x: 100.0,
        y: 200.0,
        t_ms: 2000,
        target: Some(TargetInfo {
            role: "UIA:50020".into(),
            name: "正文".into(),
            description: String::new(),
            path: "文档 > 正文".into(),
            bounds: Some(Rect::new(80.0, 180.0, 800.0, 400.0)),
        }),
        shot_file: Some("text.png".into()),
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
        pre_action: false,
    };
    let idx = rec.push_text_select(&mut doc, raw).expect("text select step");
    let step = &doc.steps[idx];
    assert_eq!(step.kind, StepKind::TextSelect);
    assert_eq!(
        step.detail.as_ref().unwrap().selected_text.as_deref(),
        Some("这是一段被选中的文字内容")
    );
    assert!(step.title.starts_with("选中文字"), "title={}", step.title);
    assert!(step.description.contains("这是一段被选中的文字内容"));
    assert!(step.description.contains("文档 > 正文"));
    let ann = step.annotation.as_ref().expect("rect annotation");
    assert_eq!(ann.kind, AnnotationType::Rect);
    // 导出包含选中文本与详情行。
    let md = to_markdown(&doc);
    assert!(md.contains("这是一段被选中的文字内容"), "md={md}");
    let html = to_html(&doc);
    assert!(html.contains("class=\"detail\""));
    assert!(html.contains("这是一段被选中的文字内容"));
}

#[test]
fn zoom_directions_and_coalescing() {
    let mut doc = Document::new("缩放");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let make_zoom = |t: u64, dir: &str, method: &str, delta: f64| RawZoom {
        direction: dir.into(),
        method: method.into(),
        delta,
        x: 500.0,
        y: 400.0,
        t_ms: t,
        target: None,
        shot_file: Some(format!("z-{t}.png")),
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
        pre_action: true,
    };
    let idx = rec.push_zoom(&mut doc, make_zoom(1000, "in", "ctrl+wheel", 120.0)).expect("zoom step");
    let step = &doc.steps[idx];
    assert_eq!(step.kind, StepKind::Zoom);
    assert_eq!(step.title, "放大视图");
    assert!(step.description.contains("Ctrl + 滚轮"));
    let z = step.detail.as_ref().unwrap().zoom.as_ref().unwrap();
    assert_eq!(z.direction, "in");
    assert_eq!(z.method, "ctrl+wheel");
    assert_eq!(z.delta, 120.0);

    // 800ms 内连续缩放合并为一步。
    assert!(rec.push_zoom(&mut doc, make_zoom(1200, "in", "ctrl+wheel", 120.0)).is_none());
    assert_eq!(doc.steps.len(), 1);

    // 间隔后不同方向生成新步骤。
    let idx = rec.push_zoom(&mut doc, make_zoom(2500, "out", "shortcut", 0.0)).expect("zoom out step");
    assert_eq!(doc.steps[idx].title, "缩小视图");
    assert!(doc.steps[idx].description.contains("快捷键"));
    assert_eq!(doc.steps.len(), 2);
}

#[test]
fn drag_step_records_from_to_and_detail() {
    let mut doc = Document::new("拖动");
    doc.screens.push(screen());
    let mut rec = StepRecorder::new();
    let raw = RawDrag {
        from_x: 400.0,
        from_y: 500.0,
        to_x: 700.0,
        to_y: 650.0,
        t_ms: 3000,
        target: Some(TargetInfo {
            role: "UIA:50015".into(),
            name: "音量".into(),
            description: String::new(),
            path: "设置 > 音量".into(),
            bounds: Some(Rect::new(380.0, 480.0, 400.0, 40.0)),
        }),
        shot_file: Some("drag.png".into()),
        frame_bounds: Rect::new(0.0, 0.0, 3456.0, 2234.0),
        screen_index: 0,
        scale_factor: 2.0,
        pre_action: false,
    };
    let idx = rec.push_drag(&mut doc, raw).expect("drag step");
    let step = &doc.steps[idx];
    assert_eq!(step.kind, StepKind::Drag);
    assert_eq!(step.title, "拖动「音量」");
    assert!(step.description.contains("从 (400, 500) 拖动到 (700, 650)"));
    let d = step.detail.as_ref().unwrap().drag.as_ref().unwrap();
    assert_eq!((d.from_x, d.to_y), (400.0, 650.0));
}

#[test]
fn legacy_document_without_detail_deserializes() {
    let old = r#"{
        "schemaVersion": 1,
        "id": "doc-1",
        "title": "旧文档",
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": "2026-01-01T00:00:00Z",
        "steps": [{
            "id": "s1",
            "kind": "click",
            "title": "点击",
            "description": "点击界面",
            "shot": null,
            "target": null,
            "annotation": null,
            "manualAnnotations": [],
            "textAnnotations": [],
            "redactions": [],
            "note": "",
            "hidden": false,
            "tMs": 0
        }]
    }"#;
    let doc: Document = serde_json::from_str(old).unwrap();
    assert_eq!(doc.steps.len(), 1);
    assert!(doc.steps[0].detail.is_none());
    // 旧设置/文档模型新增字段保持兼容。
    let empty_detail = StepDetail::default();
    assert!(empty_detail.is_empty());
    let zoom = ZoomInfo { direction: "in".into(), method: "pinch".into(), delta: 1.0 };
    assert_eq!(zoom.method, "pinch");
}
