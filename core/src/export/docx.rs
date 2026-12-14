//! Word（.docx）导出：标题 + 每步编号/说明 + 已合成标注的截图。

use std::io::Cursor;

use docx_rs::{Docx, Paragraph, Pic, Run, RunFonts};

use super::render::Renderer;
use super::ExportError;
use crate::domain::Document;

/// Word 正文最大图片宽度（EMU，约 6.1 英寸）。
const MAX_IMAGE_EMU: u64 = 5_600_000;

pub fn to_docx(
    doc: &Document,
    load_shot: &dyn Fn(&str) -> Option<Vec<u8>>,
) -> Result<Vec<u8>, ExportError> {
    let renderer = Renderer::new();
    let fonts = || {
        RunFonts::new()
            .ascii("Microsoft YaHei")
            .hi_ansi("Microsoft YaHei")
            .east_asia("Microsoft YaHei")
    };

    let title = if doc.title.trim().is_empty() {
        "StepLens 文档".to_string()
    } else {
        doc.title.trim().to_string()
    };

    let mut out = Docx::new().default_fonts(fonts()).add_paragraph(
        Paragraph::new().add_run(
            Run::new()
                .add_text(title.as_str())
                .bold()
                .size(40)
                .fonts(fonts()),
        ),
    );

    let mut meta = Vec::new();
    if !doc.capture.app_name.trim().is_empty() {
        meta.push(doc.capture.app_name.trim().to_string());
    }
    meta.push(format!("{} 个步骤", doc.visible_steps().count()));
    if let Some(date) = doc.updated_at.split('T').next() {
        meta.push(date.to_string());
    }
    out = out.add_paragraph(
        Paragraph::new().add_run(
            Run::new()
                .add_text(meta.join(" · "))
                .size(20)
                .color("666666")
                .fonts(fonts()),
        ),
    );

    for (n, step) in doc.visible_steps() {
        let step_title = if step.title.trim().is_empty() {
            format!("步骤 {n}")
        } else {
            step.title.trim().to_string()
        };
        out = out.add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(format!("{n}. {step_title}"))
                    .bold()
                    .size(28)
                    .fonts(fonts()),
            ),
        );

        if !step.description.trim().is_empty() {
            out = out.add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text(step.description.trim())
                        .size(22)
                        .color("444444")
                        .fonts(fonts()),
                ),
            );
        }

        if let Some(shot) = &step.shot {
            if let Some(bytes) = load_shot(&shot.file) {
                if let Some(img) = renderer.render_shot(&bytes, step) {
                    let (w, h) = img.dimensions();
                    if w > 0 && h > 0 {
                        let mut png = Vec::new();
                        image::DynamicImage::ImageRgba8(img)
                            .write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png)
                            .map_err(|e| ExportError::Docx(e.to_string()))?;
                        let w_emu = MAX_IMAGE_EMU as u32;
                        let h_emu = (MAX_IMAGE_EMU * h as u64 / w as u64).max(1) as u32;
                        out = out.add_paragraph(
                            Paragraph::new()
                                .add_run(Run::new().add_image(Pic::new(&png).size(w_emu, h_emu))),
                        );
                    }
                }
            }
        }

        // 步骤之间留白。
        out = out.add_paragraph(Paragraph::new());
    }

    let mut cursor = Cursor::new(Vec::new());
    out.build()
        .pack(&mut cursor)
        .map_err(|e| ExportError::Docx(e.to_string()))?;
    Ok(cursor.into_inner())
}
