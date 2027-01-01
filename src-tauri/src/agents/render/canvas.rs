mod blocks;
mod strokes;
pub(super) use strokes::curve_path;

use super::{field, fonts::Fonts, Mode, Region, Theme, TOO_COMPLEX};
use anyhow::{ensure, Context, Result};
use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder};
use serde::Serialize;
use serde_json::Value;
use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Paint, Path, PathBuilder, Pixmap, Rect, Stroke, StrokeDash,
    Transform,
};

// Keep the PNG palette consistent with src/board/board.css and toneFor in
// src/board/scene.ts, including old scenes that used a fill on a pen.
impl Theme {
    fn rgb(self, light: u32, dark: u32) -> u32 {
        if self == Theme::Light {
            light
        } else {
            dark
        }
    }
    fn text(self) -> u32 {
        self.rgb(0x1a1d1e, 0xf2f3f4)
    }
    fn secondary(self) -> u32 {
        self.rgb(0x696e74, 0xa8adb3)
    }
    fn card(self) -> u32 {
        self.rgb(0xffffff, 0x222427)
    }
    fn border(self) -> u32 {
        self.rgb(0xe7e8e9, 0x383b3c)
    }
    fn pen(self, kind: &str, tone: &str) -> u32 {
        match tone {
            "mint" | "green" => self.rgb(0x147d52, 0x57bf90),
            "yellow" | "orange" => self.rgb(0xb3530e, 0xf6a855),
            "rose" | "red" => self.rgb(0xbf3d49, 0xff8381),
            "lilac" | "violet" => self.rgb(0x7655da, 0xb194ff),
            _ if kind == "text" => self.text(),
            _ if kind == "wire" => self.rgb(0x77868c, 0x95a3a8),
            _ => self.rgb(0x59636a, 0xd7dde0),
        }
    }
    fn paper(self, tone: &str) -> (u32, u32) {
        let fill = match tone {
            "mint" | "green" => self.rgb(0xbcead3, 0xa0e3c2),
            "yellow" | "orange" => self.rgb(0xffeca2, 0xf7dc81),
            "rose" | "red" => self.rgb(0xffd0d5, 0xffbdc5),
            "lilac" | "violet" => self.rgb(0xdfd1fe, 0xd7bffa),
            "blue" => self.rgb(0xc5defe, 0xa6ccfd),
            _ => return (self.rgb(0xfffefd, 0x465057), self.text()),
        };
        (fill, 0x262d2b)
    }
}

#[derive(Serialize)]
pub(super) struct Pin<'a> {
    tag: i64,
    name: &'a str,
    number: u64,
    color: String,
    #[serde(skip)]
    rgb: u32,
}

pub(super) fn pins(scene: &Value) -> Vec<Pin<'_>> {
    let palette = [
        0x147d52, 0x7655da, 0xb3530e, 0x3179b4, 0xbf3d49, 0x0d8893, 0x9061a5, 0x86732c,
    ];
    scene["pins"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(i, p)| {
            let tag = p["tag"].as_i64().filter(|n| *n > 0)?;
            let rgb = field(p, "color")
                .strip_prefix('#')
                .filter(|s| s.len() == 6)
                .and_then(|s| u32::from_str_radix(s, 16).ok())
                .unwrap_or(palette[(tag - 1) as usize % palette.len()]);
            Some(Pin {
                tag,
                name: field(p, "name"),
                number: p["number"].as_u64().unwrap_or(i as u64 + 1),
                color: format!("#{rgb:06x}"),
                rgb,
            })
        })
        .collect()
}

fn color(rgb: u32, alpha: u8) -> Color {
    Color::from_rgba8((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, alpha)
}
fn paint(rgb: u32, alpha: u8) -> Paint<'static> {
    let mut p = Paint::default();
    p.set_color(color(rgb, alpha));
    p
}

fn rounded([x, y, w, h]: [f32; 4], radius: f32) -> Option<Path> {
    if w <= 0. || h <= 0. {
        return None;
    }
    let r = radius.min(w / 2.).min(h / 2.);
    let mut p = PathBuilder::new();
    p.move_to(x + r, y);
    p.line_to(x + w - r, y);
    p.quad_to(x + w, y, x + w, y + r);
    p.line_to(x + w, y + h - r);
    p.quad_to(x + w, y + h, x + w - r, y + h);
    p.line_to(x + r, y + h);
    p.quad_to(x, y + h, x, y + h - r);
    p.line_to(x, y + r);
    p.quad_to(x, y, x + r, y);
    p.close();
    p.finish()
}

pub(super) struct Canvas<'a> {
    image: Pixmap,
    fonts: Fonts,
    region: Region,
    scale: f64,
    theme: Theme,
    mode: Mode,
    pins: &'a [Pin<'a>],
    // Cap overdraw separately from dimensions. A tiny crop can intersect
    // thousands of stacked nodes or a dense, deliberately folded ink path.
    remaining: f64,
}

impl<'a> Canvas<'a> {
    pub(super) fn new(
        region: Region,
        scale: f64,
        theme: Theme,
        mode: Mode,
        pins: &'a [Pin<'a>],
        fonts: Fonts,
    ) -> Result<Self> {
        let dimension = |d: f64| ((d * scale - 1e-8).ceil() as u32).max(1);
        let mut image = Pixmap::new(dimension(region.width), dimension(region.height))
            .context("Не удалось подготовить изображение")?;
        image.fill(color(theme.rgb(0xf8f9f8, 0x151719), 255));
        Ok(Self {
            image,
            fonts,
            region,
            scale,
            theme,
            mode,
            pins,
            remaining: 50_000_000.,
        })
    }

    pub(super) fn width(&self) -> u32 {
        self.image.width()
    }
    pub(super) fn height(&self) -> u32 {
        self.image.height()
    }
    pub(super) fn encode(&self) -> Result<Vec<u8>> {
        let mut bytes = vec![];
        // The entire image sits on an opaque background. Premultiplied and
        // straight RGBA are identical, so there is no second pixel buffer.
        PngEncoder::new(&mut bytes)
            .write_image(
                self.image.data(),
                self.width(),
                self.height(),
                ExtendedColorType::Rgba8,
            )
            .context("Не удалось создать PNG")?;
        Ok(bytes)
    }

    fn charge(&mut self, work: f64) -> Result<()> {
        self.remaining -= work;
        ensure!(self.remaining >= 0., TOO_COMPLEX);
        Ok(())
    }

    fn point(&self, [x, y]: [f64; 2]) -> [f64; 2] {
        [
            (x - self.region.x) * self.scale,
            (y - self.region.y) * self.scale,
        ]
    }

    fn fill(&mut self, path: &Path, rgb: u32, alpha: u8) {
        self.image.fill_path(
            path,
            &paint(rgb, alpha),
            FillRule::Winding,
            Transform::identity(),
            None,
        );
    }

    fn stroke(&mut self, path: &Path, rgb: u32, alpha: u8, width: f32, dashed: bool) {
        let style = Stroke {
            width,
            line_cap: if dashed {
                LineCap::Butt
            } else {
                LineCap::Round
            },
            line_join: LineJoin::Round,
            dash: if dashed {
                StrokeDash::new(vec![3. * width, 2.5 * width], 0.)
            } else {
                None
            },
            ..Stroke::default()
        };
        self.image.stroke_path(
            path,
            &paint(rgb, alpha),
            &style,
            Transform::identity(),
            None,
        );
    }

    fn text(
        &mut self,
        text: &str,
        area: [f32; 4],
        size: f32,
        rgb: u32,
        bold: bool,
        center: bool,
    ) -> Result<()> {
        let [x, y, w, h] = area;
        if x + w > 0. && y + h > 0. && x < self.width() as f32 && y < self.height() as f32 {
            if let Some(path) = self.fonts.layout(text, area, size, bold, center)? {
                self.fill(&path, rgb, 255);
            }
        }
        Ok(())
    }

    fn dot(&mut self, x: f32, y: f32, r: f32, rgb: u32) {
        if let Some(p) = PathBuilder::from_circle(x, y, r) {
            self.fill(&p, rgb, 255);
            self.stroke(&p, self.theme.text(), 55, 1., false);
        }
    }

    pub(super) fn legend(&mut self, layout: Legend) -> Result<()> {
        let unit = (layout.unit * self.scale) as f32;
        let cell = self.width() as f32 / layout.columns as f32 - 64. * unit / layout.columns as f32;
        let pos = |i: usize| {
            let row = i / layout.columns;
            (
                32. * unit + (i % layout.columns) as f32 * cell,
                (42. + layout.rows[row]) * unit,
                (layout.rows[row + 1] - layout.rows[row] - 10.) * unit,
            )
        };
        for (i, pin) in self.pins.iter().enumerate() {
            let (x, y, h) = pos(i);
            self.dot(x + 6. * unit, y, 5. * unit, pin.rgb);
            self.text(
                &pin.number.to_string(),
                [x + 16. * unit, y - 9. * unit, 32. * unit, 20. * unit],
                13. * unit,
                self.theme.text(),
                true,
                false,
            )?;
            self.text(
                pin.name,
                [x + 49. * unit, y - 10. * unit, cell - 63. * unit, h],
                15. * unit,
                self.theme.text(),
                false,
                false,
            )?;
        }
        if layout.common {
            // The MCP caller has no interface locale. Use only the numbered
            // directions in the key for the common-entry marker.
            let (x, y, _) = pos(self.pins.len());
            let numbers = if self.pins.len() <= 6 {
                self.pins
                    .iter()
                    .map(|p| p.number.to_string())
                    .collect::<Vec<_>>()
                    .join(" + ")
            } else {
                format!(
                    "{} … {}",
                    self.pins[0].number,
                    self.pins[self.pins.len() - 1].number
                )
            };
            self.text(
                &format!("* = {numbers}"),
                [x, y - 10. * unit, cell - 20. * unit, 21. * unit],
                15. * unit,
                self.theme.text(),
                false,
                false,
            )?;
        }
        Ok(())
    }
}

pub(super) struct Legend {
    unit: f64,
    columns: usize,
    rows: Vec<f32>,
    common: bool,
}

impl Legend {
    // Match directionLegend in src/board/directions/legend.ts. Its dimensions
    // are in board units, so the legend shares both the fit and the pixel cap.
    pub(super) fn fit(region: &mut Region, pins: &[Pin], common: bool, fonts: &Fonts) -> Self {
        let count = pins.len() + usize::from(common);
        let unit = (region.width.max(region.height) / 2800.).max(1.);
        let columns = ((count as f64 / 8.).sqrt().ceil() as usize)
            .max((region.width / (330. * unit)).floor() as usize)
            .max(1);
        let width = region.width.max((330. * columns as f64 + 64.) * unit);
        // Measure with the same word breaks as rasterization. Reserve space
        // for the tallest label in each row, including long CJK tag names.
        let cell = ((width / unit - 64.) / columns as f64) as f32;
        let mut rows = vec![30_f32; count.div_ceil(columns) + 1];
        rows[0] = 0.;
        for (i, pin) in pins.iter().enumerate() {
            let row = i / columns + 1;
            let lines = fonts.legend_lines(pin.name, cell - 64.);
            rows[row] = rows[row].max(10. + lines as f32 * 20.);
        }
        for i in 1..rows.len() {
            rows[i] += rows[i - 1];
        }
        let height = (44. + rows[rows.len() - 1] as f64) * unit;
        region.x -= (width - region.width) / 2.;
        region.width = width;
        region.y -= height;
        region.height += height;
        Self {
            unit,
            columns,
            rows,
            common,
        }
    }
}
