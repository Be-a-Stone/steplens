//! 把截图与各类标注合成为位图，供 docx / pdf 复用。
//!
//! 标注坐标都是相对截图画面的比例坐标，这里乘以真实图片尺寸后绘制。
//! 中文文字需要系统字体；找不到字体时跳过文字叠加（其余标注仍正常）。

use ab_glyph::{Font, FontVec, PxScale, ScaleFont};
use image::{imageops::FilterType, Rgba, RgbaImage};
use imageproc::drawing::draw_text_mut;

use crate::domain::{Annotation, AnnotationType, Rect, Step};

/// 自动圈选（红）与手动标注（蓝）的描边颜色，与 HTML 导出一致。
const AUTO_COLOR: Rgba<u8> = Rgba([232, 69, 44, 255]);
const MANUAL_COLOR: Rgba<u8> = Rgba([47, 111, 237, 255]);
/// 文字标注底色（深色半透明），与 HTML 导出的 `.textmark` 一致。
const TEXT_BG: (u8, u8, u8) = (20, 24, 30);
const TEXT_BG_ALPHA: f32 = 0.82;

pub struct Renderer {
    font: Option<FontVec>,
}

impl Renderer {
    pub fn new() -> Self {
        Self { font: load_cjk_font() }
    }

    pub fn has_font(&self) -> bool {
        self.font.is_some()
    }

    /// 把某一步骤的截图连同标注合成为 RGBA 位图。解码失败返回 None。
    pub fn render_shot(&self, bytes: &[u8], step: &Step) -> Option<RgbaImage> {
        let mut img = image::load_from_memory(bytes).ok()?.to_rgba8();
        let (w, h) = img.dimensions();
        let wf = w as f32;
        let hf = h as f32;
        let thickness = (wf / 260.0).clamp(2.0, 6.0);

        if let Some(ann) = &step.annotation {
            stroke_annotation(&mut img, ann, AUTO_COLOR, thickness, wf, hf);
        }
        for ann in &step.manual_annotations {
            stroke_annotation(&mut img, ann, MANUAL_COLOR, thickness, wf, hf);
        }
        for red in &step.redactions {
            fill_redaction(&mut img, &red.r, wf, hf);
        }
        for t in &step.text_annotations {
            self.draw_text_annotation(&mut img, &t.text, t.x, t.y, t.size, wf, hf);
        }
        Some(img)
    }

    /// 单行文字宽度（像素）。
    pub fn text_width(&self, text: &str, px: f32) -> f32 {
        let Some(font) = &self.font else {
            return text.chars().count() as f32 * px * 0.6;
        };
        let scaled = font.as_scaled(PxScale::from(px));
        text.chars()
            .map(|c| scaled.h_advance(font.glyph_id(c)))
            .sum()
    }

    /// 按可用宽度折行，尊重显式换行。
    pub fn wrap(&self, text: &str, px: f32, max_width: f32) -> Vec<String> {
        let mut out = Vec::new();
        for raw in text.split('\n') {
            if raw.is_empty() {
                out.push(String::new());
                continue;
            }
            let mut line = String::new();
            let mut width = 0.0f32;
            for ch in raw.chars() {
                let cw = self.text_width(&ch.to_string(), px);
                if width + cw > max_width && !line.is_empty() {
                    out.push(std::mem::take(&mut line));
                    width = 0.0;
                }
                line.push(ch);
                width += cw;
            }
            out.push(line);
        }
        if out.is_empty() {
            out.push(String::new());
        }
        out
    }

    /// 在图片上画一行文字；`bold` 用轻微重绘模拟加粗。
    pub fn draw_line(
        &self,
        img: &mut RgbaImage,
        x: i32,
        y: i32,
        px: f32,
        color: Rgba<u8>,
        bold: bool,
        text: &str,
    ) {
        let Some(font) = &self.font else { return };
        let scale = PxScale::from(px);
        draw_text_mut(img, color, x, y, scale, font, text);
        if bold {
            let off = (px / 22.0).max(1.0) as i32;
            draw_text_mut(img, color, x + off, y, scale, font, text);
        }
    }

    fn draw_text_annotation(
        &self,
        img: &mut RgbaImage,
        text: &str,
        fx: f64,
        fy: f64,
        fsize: f64,
        wf: f32,
        hf: f32,
    ) {
        if text.trim().is_empty() || !self.has_font() {
            return;
        }
        let px = ((fsize as f32) * wf).clamp(8.0, wf);
        let max_w = 0.7 * wf;
        let lines = self.wrap(text, px, max_w);
        let line_h = px * 1.35;
        let pad_x = px * 0.4;
        let pad_y = px * 0.12;
        let max_line_w = lines
            .iter()
            .map(|l| self.text_width(l, px))
            .fold(0.0f32, f32::max);
        let bw = max_line_w + pad_x * 2.0;
        let bh = line_h * lines.len() as f32 + pad_y * 2.0;
        let bx = (fx as f32 * wf).round() as i32;
        let by = (fy as f32 * hf).round() as i32;
        fill_rect_blend(
            img,
            bx,
            by,
            bw.round() as i32,
            bh.round() as i32,
            TEXT_BG,
            TEXT_BG_ALPHA,
        );
        for (i, line) in lines.iter().enumerate() {
            if line.is_empty() {
                continue;
            }
            let ty = by + (pad_y + i as f32 * line_h).round() as i32;
            self.draw_line(
                img,
                bx + pad_x.round() as i32,
                ty,
                px,
                Rgba([255, 255, 255, 255]),
                false,
                line,
            );
        }
    }
}

fn stroke_annotation(
    img: &mut RgbaImage,
    ann: &Annotation,
    color: Rgba<u8>,
    thickness: f32,
    wf: f32,
    hf: f32,
) {
    let r = ann.r;
    let x = r.x as f32 * wf;
    let y = r.y as f32 * hf;
    let w = r.w as f32 * wf;
    let h = r.h as f32 * hf;
    if w <= 1.0 || h <= 1.0 {
        return;
    }
    match ann.kind {
        AnnotationType::Ellipse => {
            stroke_ellipse(img, x, y, w, h, thickness, color);
        }
        AnnotationType::Rect => {
            stroke_rect(img, x.round() as i32, y.round() as i32, w.round() as i32, h.round() as i32, thickness.round().max(1.0) as i32, color);
        }
    }
}

fn fill_redaction(img: &mut RgbaImage, r: &Rect, wf: f32, hf: f32) {
    let x = (r.x as f32 * wf).round() as i32;
    let y = (r.y as f32 * hf).round() as i32;
    let w = (r.w as f32 * wf).round() as i32;
    let h = (r.h as f32 * hf).round() as i32;
    // 与 CSS `background:#111; opacity:.92` 接近：向近黑混合 92%。
    fill_rect_blend(img, x, y, w, h, (17, 17, 17), 0.92);
}

fn fill_rect_blend(img: &mut RgbaImage, x: i32, y: i32, w: i32, h: i32, rgb: (u8, u8, u8), alpha: f32) {
    if w <= 0 || h <= 0 {
        return;
    }
    let (iw, ih) = img.dimensions();
    let x0 = x.max(0) as u32;
    let y0 = y.max(0) as u32;
    let x1 = (x + w).clamp(0, iw as i32) as u32;
    let y1 = (y + h).clamp(0, ih as i32) as u32;
    let a = alpha.clamp(0.0, 1.0);
    for py in y0..y1 {
        for px in x0..x1 {
            let p = img.get_pixel_mut(px, py);
            p[0] = (p[0] as f32 * (1.0 - a) + rgb.0 as f32 * a).round() as u8;
            p[1] = (p[1] as f32 * (1.0 - a) + rgb.1 as f32 * a).round() as u8;
            p[2] = (p[2] as f32 * (1.0 - a) + rgb.2 as f32 * a).round() as u8;
            p[3] = 255;
        }
    }
}

fn stroke_rect(img: &mut RgbaImage, x: i32, y: i32, w: i32, h: i32, th: i32, color: Rgba<u8>) {
    let th = th.max(1);
    fill_rect(img, x, y, w, th, color);
    fill_rect(img, x, y + h - th, w, th, color);
    fill_rect(img, x, y, th, h, color);
    fill_rect(img, x + w - th, y, th, h, color);
}

fn fill_rect(img: &mut RgbaImage, x: i32, y: i32, w: i32, h: i32, color: Rgba<u8>) {
    if w <= 0 || h <= 0 {
        return;
    }
    let (iw, ih) = img.dimensions();
    let x0 = x.max(0) as u32;
    let y0 = y.max(0) as u32;
    let x1 = (x + w).clamp(0, iw as i32) as u32;
    let y1 = (y + h).clamp(0, ih as i32) as u32;
    for py in y0..y1 {
        for px in x0..x1 {
            img.put_pixel(px, py, color);
        }
    }
}

fn stroke_ellipse(img: &mut RgbaImage, x: f32, y: f32, w: f32, h: f32, th: f32, color: Rgba<u8>) {
    let cx = x + w / 2.0;
    let cy = y + h / 2.0;
    let rx = (w / 2.0).max(1.0);
    let ry = (h / 2.0).max(1.0);
    let inner_rx = (rx - th).max(0.5);
    let inner_ry = (ry - th).max(0.5);
    let (iw, ih) = img.dimensions();
    let x0 = (cx - rx - 1.0).floor().max(0.0) as u32;
    let y0 = (cy - ry - 1.0).floor().max(0.0) as u32;
    let x1 = (cx + rx + 1.0).ceil().min(iw as f32) as u32;
    let y1 = (cy + ry + 1.0).ceil().min(ih as f32) as u32;
    for py in y0..y1 {
        for px in x0..x1 {
            let dx = px as f32 + 0.5 - cx;
            let dy = py as f32 + 0.5 - cy;
            let outer = (dx / rx).powi(2) + (dy / ry).powi(2);
            let inner = (dx / inner_rx).powi(2) + (dy / inner_ry).powi(2);
            if outer <= 1.0 && inner >= 1.0 {
                img.put_pixel(px, py, color);
            }
        }
    }
}

/// 供 PDF 页面把截图缩放到给定区域。
pub fn resize_to_fit(img: &RgbaImage, max_w: u32, max_h: u32) -> RgbaImage {
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return img.clone();
    }
    let scale = (max_w as f32 / w as f32)
        .min(max_h as f32 / h as f32)
        .min(1.0);
    let nw = ((w as f32 * scale).round() as u32).max(1);
    let nh = ((h as f32 * scale).round() as u32).max(1);
    if nw == w && nh == h {
        img.clone()
    } else {
        image::imageops::resize(img, nw, nh, FilterType::Lanczos3)
    }
}

fn load_cjk_font() -> Option<FontVec> {
    // (路径, TTC 索引)。优先无衬线中文字体。
    let candidates: &[(&str, u32)] = &[
        // Windows
        ("C:/Windows/Fonts/msyh.ttc", 0),
        ("C:/Windows/Fonts/msyh.ttf", 0),
        ("C:/Windows/Fonts/simhei.ttf", 0),
        ("C:/Windows/Fonts/simsun.ttc", 0),
        ("C:/Windows/Fonts/Deng.ttf", 0),
        // macOS
        ("/System/Library/Fonts/PingFang.ttc", 0),
        ("/System/Library/Fonts/STHeiti Light.ttc", 0),
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", 0),
        // Linux
        ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
        ("/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc", 0),
        ("/usr/share/fonts/truetype/wqy/wqy-microhei.ttc", 0),
    ];
    for (path, index) in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            if let Ok(font) = FontVec::try_from_vec_and_index(bytes, *index) {
                return Some(font);
            }
        }
    }
    None
}
