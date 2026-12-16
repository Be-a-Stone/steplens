use std::io::Cursor;

use steplens_core::export::{to_docx, to_pdf};
use steplens_core::{
    Annotation, AnnotationType, Document, Rect, Redaction, Shot, Step, StepKind, TextAnnotation,
};

fn png_shot() -> Vec<u8> {
    let img = image::RgbaImage::from_pixel(480, 270, image::Rgba([235, 238, 243, 255]));
    let mut buf = Vec::new();
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
        .expect("encode test png");
    buf
}

fn step(title: &str, desc: &str) -> Step {
    Step {
        id: title.into(),
        kind: StepKind::Click,
        title: title.into(),
        description: desc.into(),
        key: None,
        shot: Some(Shot {
            file: format!("{title}.png"),
            screen_index: 0,
            scale_factor: 2.0,
            frame_bounds: Rect::new(0.0, 0.0, 960.0, 540.0),
            mode: steplens_core::ShotMode::Pre,
        }),
        target: None,
        annotation: Some(Annotation {
            id: "auto".into(),
            kind: AnnotationType::Ellipse,
            r: Rect::new(0.4, 0.3, 0.1, 0.1),
            confidence: 1.0,
        }),
        manual_annotations: vec![Annotation {
            id: "m".into(),
            kind: AnnotationType::Rect,
            r: Rect::new(0.1, 0.1, 0.2, 0.2),
            confidence: 1.0,
        }],
        text_annotations: vec![TextAnnotation {
            id: "t".into(),
            text: "注意这里".into(),
            x: 0.5,
            y: 0.5,
            size: 0.04,
        }],
        redactions: vec![Redaction {
            id: "r".into(),
            r: Rect::new(0.6, 0.6, 0.2, 0.1),
            kind: steplens_core::RedactionKind::Blur,
        }],
        note: String::new(),
        hidden: false,
        t_ms: 0,
        detail: None,
    }
}

fn doc() -> Document {
    let mut d = Document::new("导出测试文档");
    d.capture.app_name = "Numbers".into();
    d.steps.push(step("点击「导出」", "在工具栏点击导出按钮。"));
    let mut hidden = step("隐藏步骤", "不应出现在导出中。");
    hidden.hidden = true;
    d.steps.push(hidden);
    d.steps.push(step("选择周期", "选择本月。"));
    d
}

#[test]
fn docx_export_is_zip_and_non_empty() {
    let d = doc();
    let bytes = to_docx(&d, &|_f: &str| Some(png_shot())).expect("docx");
    assert!(bytes.starts_with(b"PK"), "docx 应是 zip 容器");
    assert!(bytes.len() > 2000, "docx 应包含图片内容");

    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).expect("open docx zip");
    let names: Vec<String> = (0..zip.len())
        .map(|i| zip.by_index(i).unwrap().name().to_string())
        .collect();
    assert!(names.iter().any(|n| n == "word/document.xml"), "含正文");
    assert!(
        names.iter().any(|n| n.starts_with("word/media/")),
        "docx 应内嵌合成后的截图：{names:?}"
    );
}

#[test]
fn pdf_export_is_well_formed() {
    let d = doc();
    let bytes = to_pdf(&d, &|_f: &str| Some(png_shot())).expect("pdf");
    assert!(bytes.starts_with(b"%PDF-1.4"), "PDF 头");
    assert!(bytes.ends_with(b"%%EOF\n"), "PDF 尾");

    // 封面 + 2 个可见步骤 = 3 页。
    let text = String::from_utf8_lossy(&bytes);
    assert!(text.contains("/Type /Page"), "包含页面对象");
    assert!(text.contains("/Count 3"), "页数应为可见步骤 + 封面：{}", text.len());

    // startxref 必须指向 xref 表，验证字节偏移正确。
    let idx = text.rfind("startxref\n").expect("startxref") + "startxref\n".len();
    let num: usize = text[idx..]
        .lines()
        .next()
        .unwrap()
        .trim()
        .parse()
        .expect("xref offset");
    assert_eq!(&bytes[num..num + 4], b"xref", "startxref 应指向 xref");
}

#[test]
fn export_without_shots_still_succeeds() {
    let mut d = doc();
    for s in &mut d.steps {
        s.shot = None;
    }
    let docx = to_docx(&d, &|_f: &str| None).expect("docx without shots");
    assert!(docx.starts_with(b"PK"));
    let pdf = to_pdf(&d, &|_f: &str| None).expect("pdf without shots");
    assert!(pdf.starts_with(b"%PDF"));
}
