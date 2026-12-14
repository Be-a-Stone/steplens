//! PDF 导出：把每一页（封面 / 每个步骤）光栅化为图片，再用一个极小的
//! PDF 写入器把 JPEG 页图片嵌入。这样无需在 PDF 里嵌入中文字体，导出的
//! 中文（标题、说明、截图上的文字标注）都能稳定显示。

use image::{imageops, Rgba, RgbaImage};

use super::render::{resize_to_fit, Renderer};
use super::ExportError;
use crate::domain::{Document, Step};

// A4 比例（约 150 DPI）。页面内容最终按此位图嵌入 PDF。
const PAGE_W: u32 = 1240;
const PAGE_H: u32 = 1754;
const MARGIN: i32 = 96;

const INK: Rgba<u8> = Rgba([26, 29, 33, 255]);
const MUTED: Rgba<u8> = Rgba([107, 114, 128, 255]);
const BORDER: Rgba<u8> = Rgba([226, 229, 234, 255]);

pub fn to_pdf(
    doc: &Document,
    load_shot: &dyn Fn(&str) -> Option<Vec<u8>>,
) -> Result<Vec<u8>, ExportError> {
    let renderer = Renderer::new();
    let mut pages: Vec<(u32, u32, Vec<u8>)> = Vec::new();

    let cover = render_cover(&renderer, doc);
    pages.push(encode_page(cover)?);

    for (n, step) in doc.visible_steps() {
        let page = render_step(&renderer, n, step, load_shot);
        pages.push(encode_page(page)?);
    }

    Ok(write_pdf(&pages))
}

fn white_page() -> RgbaImage {
    RgbaImage::from_pixel(PAGE_W, PAGE_H, Rgba([255, 255, 255, 255]))
}

fn content_width() -> f32 {
    (PAGE_W as i32 - MARGIN * 2) as f32
}

/// 画一段可折行的文字，返回结束后的纵坐标。
#[allow(clippy::too_many_arguments)]
fn draw_wrapped(
    r: &Renderer,
    img: &mut RgbaImage,
    text: &str,
    x: i32,
    mut y: i32,
    px: f32,
    color: Rgba<u8>,
    bold: bool,
    line_factor: f32,
) -> i32 {
    for line in r.wrap(text, px, content_width()) {
        r.draw_line(img, x, y, px, color, bold, &line);
        y += (px * line_factor).round() as i32;
    }
    y
}

fn render_cover(r: &Renderer, doc: &Document) -> RgbaImage {
    let mut page = white_page();
    let title = if doc.title.trim().is_empty() {
        "StepLens 文档"
    } else {
        doc.title.trim()
    };
    let mut y = 240;
    y = draw_wrapped(r, &mut page, title, MARGIN, y, 60.0, INK, true, 1.25);
    y += 28;

    let mut meta = Vec::new();
    if !doc.capture.app_name.trim().is_empty() {
        meta.push(doc.capture.app_name.trim().to_string());
    }
    meta.push(format!("{} 个步骤", doc.visible_steps().count()));
    draw_wrapped(r, &mut page, &meta.join(" · "), MARGIN, y, 26.0, MUTED, false, 1.5);

    let footer = format!("由 StepLens 生成 · {}", doc.updated_at);
    draw_wrapped(
        r,
        &mut page,
        &footer,
        MARGIN,
        PAGE_H as i32 - MARGIN - 20,
        18.0,
        MUTED,
        false,
        1.2,
    );
    page
}

fn render_step(
    r: &Renderer,
    n: usize,
    step: &Step,
    load_shot: &dyn Fn(&str) -> Option<Vec<u8>>,
) -> RgbaImage {
    let mut page = white_page();
    let mut y = MARGIN;

    let title = if step.title.trim().is_empty() {
        format!("步骤 {n}")
    } else {
        step.title.trim().to_string()
    };
    y = draw_wrapped(r, &mut page, &format!("{n}. {title}"), MARGIN, y, 38.0, INK, true, 1.3);
    y += 16;

    if !step.description.trim().is_empty() {
        y = draw_wrapped(r, &mut page, step.description.trim(), MARGIN, y, 24.0, MUTED, false, 1.5);
        y += 14;
    }

    if let Some(shot) = &step.shot {
        if let Some(bytes) = load_shot(&shot.file) {
            if let Some(img) = r.render_shot(&bytes, step) {
                let avail_h = (PAGE_H as i32 - MARGIN - y).max(120) as u32;
                let scaled = resize_to_fit(&img, content_width() as u32, avail_h);
                let (dw, dh) = scaled.dimensions();
                let x = MARGIN + ((PAGE_W as i32 - MARGIN * 2) - dw as i32) / 2;
                imageops::overlay(&mut page, &scaled, x as i64, y as i64);
                draw_border(&mut page, x - 1, y - 1, dw as i32 + 2, dh as i32 + 2, BORDER);
            }
        }
    }

    page
}

fn draw_border(img: &mut RgbaImage, x: i32, y: i32, w: i32, h: i32, color: Rgba<u8>) {
    if w <= 0 || h <= 0 {
        return;
    }
    let (iw, ih) = img.dimensions();
    // 上/下/左/右四条 1px 边。
    for px in x..x + w {
        put(img, px, y, color, iw, ih);
        put(img, px, y + h - 1, color, iw, ih);
    }
    for py in y..y + h {
        put(img, x, py, color, iw, ih);
        put(img, x + w - 1, py, color, iw, ih);
    }
}

fn put(img: &mut RgbaImage, x: i32, y: i32, color: Rgba<u8>, iw: u32, ih: u32) {
    if x >= 0 && y >= 0 && (x as u32) < iw && (y as u32) < ih {
        img.put_pixel(x as u32, y as u32, color);
    }
}

fn encode_page(img: RgbaImage) -> Result<(u32, u32, Vec<u8>), ExportError> {
    let (w, h) = img.dimensions();
    let rgb = image::DynamicImage::ImageRgba8(img).to_rgb8();
    let mut buf = Vec::new();
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 82);
    enc.encode_image(&rgb)
        .map_err(|e| ExportError::Pdf(e.to_string()))?;
    Ok((w, h, buf))
}

/// 极简 PDF 写入器：每页一张满版 JPEG（DCTDecode）。
fn write_pdf(pages: &[(u32, u32, Vec<u8>)]) -> Vec<u8> {
    let n = pages.len();
    let total = 2 + n * 3;
    let mut offsets = vec![0usize; total];
    let mut out: Vec<u8> = Vec::new();
    out.extend_from_slice(b"%PDF-1.4\n");

    write_obj(
        &mut out,
        &mut offsets,
        1,
        b"<< /Type /Catalog /Pages 2 0 R >>\n",
    );

    let kids = (0..n)
        .map(|i| format!("{} 0 R", 3 + i * 3))
        .collect::<Vec<_>>()
        .join(" ");
    let pages_dict = format!("<< /Type /Pages /Kids [{}] /Count {} >>\n", kids, n);
    write_obj(&mut out, &mut offsets, 2, pages_dict.as_bytes());

    for (i, (iw, ih, jpg)) in pages.iter().enumerate() {
        let base = 3u32 + i as u32 * 3;
        let wpt = 595.28f64;
        let hpt = wpt * *ih as f64 / (*iw as f64).max(1.0);

        let page_dict = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {wpt:.2} {hpt:.2}] /Resources << /XObject << /Im0 {} 0 R >> >> /Contents {} 0 R >>\n",
            base + 2,
            base + 1,
        );
        write_obj(&mut out, &mut offsets, base, page_dict.as_bytes());

        let content = format!("q {wpt:.2} 0 0 {hpt:.2} 0 0 cm /Im0 Do Q");
        let content_obj = format!(
            "<< /Length {} >>\nstream\n{}\nendstream\n",
            content.len(),
            content
        );
        write_obj(&mut out, &mut offsets, base + 1, content_obj.as_bytes());

        let mut img = Vec::new();
        img.extend_from_slice(
            format!(
                "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
                iw,
                ih,
                jpg.len()
            )
            .as_bytes(),
        );
        img.extend_from_slice(jpg);
        img.extend_from_slice(b"\nendstream\n");
        write_obj(&mut out, &mut offsets, base + 2, &img);
    }

    let xref_pos = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", total + 1).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in &offsets {
        out.extend_from_slice(format!("{:010} 00000 n \n", off).as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            total + 1,
            xref_pos
        )
        .as_bytes(),
    );
    out
}

fn write_obj(out: &mut Vec<u8>, offsets: &mut [usize], num: u32, data: &[u8]) {
    offsets[num as usize - 1] = out.len();
    out.extend_from_slice(format!("{num} 0 obj\n").as_bytes());
    out.extend_from_slice(data);
    if !data.ends_with(b"\n") {
        out.push(b'\n');
    }
    out.extend_from_slice(b"endobj\n");
}
