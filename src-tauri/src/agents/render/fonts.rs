//! No system font lookup. Noto Sans handles Latin and Cyrillic. GNU Unifont
//! covers CJK and other BMP characters even on an empty headless Linux image.
//! See fonts.LICENSE for the embedded faces.
use super::TOO_COMPLEX;
use anyhow::{ensure, Result};
use tiny_skia::{Path, PathBuilder, Rect};
use ttf_parser::{Face, GlyphId, OutlineBuilder};
use unicode_normalization::UnicodeNormalization;

pub(super) struct Fonts {
    regular: Face<'static>,
    bold: Face<'static>,
    remaining: usize,
}

enum Glyph {
    Outline(GlyphId),
    Bitmap(&'static unifont::Glyph),
}

struct Letter {
    ch: char,
    glyph: Glyph,
    width: f32,
}

impl Letter {
    fn new(face: &Face, ch: char, size: f32) -> Self {
        let glyph = if let Some(id) = face.glyph_index(ch) {
            Glyph::Outline(id)
        } else if let Some(bitmap) = unifont::get_glyph(ch) {
            Glyph::Bitmap(bitmap)
        } else {
            Glyph::Outline(face.glyph_index('�').unwrap_or(GlyphId(0)))
        };
        let width = match glyph {
            Glyph::Outline(id) => {
                face.glyph_hor_advance(id).unwrap_or_default() as f32 / face.units_per_em() as f32
            }
            Glyph::Bitmap(b) => b.get_width() as f32 / 16.,
        } * size;
        Self { ch, glyph, width }
    }

    fn trace(&self, face: &Face, path: &mut PathBuilder, x: f32, baseline: f32, size: f32) {
        match self.glyph {
            Glyph::Outline(id) => {
                let mut pen = Pen {
                    path,
                    x,
                    baseline,
                    unit: size / face.units_per_em() as f32,
                };
                face.outline_glyph(id, &mut pen);
            }
            Glyph::Bitmap(bitmap) => {
                // Add continuous runs, so antialiasing introduces no seams
                // between adjacent pixels along the same horizontal stroke.
                let unit = size / 16.;
                for row in 0..16 {
                    let mut col = 0;
                    while col < bitmap.get_width() {
                        let start = col;
                        while bitmap.get_pixel(col, row) {
                            col += 1;
                        }
                        if start < col {
                            if let Some(r) = Rect::from_xywh(
                                x + start as f32 * unit,
                                baseline + (row as f32 - 13.5) * unit,
                                (col - start) as f32 * unit,
                                unit,
                            ) {
                                path.push_rect(r);
                            }
                        }
                        col += 1;
                    }
                }
            }
        }
    }
}

struct Pen<'a> {
    path: &'a mut PathBuilder,
    x: f32,
    baseline: f32,
    unit: f32,
}

impl OutlineBuilder for Pen<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        self.path
            .move_to(self.x + x * self.unit, self.baseline - y * self.unit);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.path
            .line_to(self.x + x * self.unit, self.baseline - y * self.unit);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.path.quad_to(
            self.x + x1 * self.unit,
            self.baseline - y1 * self.unit,
            self.x + x * self.unit,
            self.baseline - y * self.unit,
        );
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.path.cubic_to(
            self.x + x1 * self.unit,
            self.baseline - y1 * self.unit,
            self.x + x2 * self.unit,
            self.baseline - y2 * self.unit,
            self.x + x * self.unit,
            self.baseline - y * self.unit,
        );
    }
    fn close(&mut self) {
        self.path.close();
    }
}

impl Fonts {
    pub(super) fn new() -> Self {
        Self {
            regular: Face::parse(ttf_noto_sans::REGULAR, 0).expect("bundled Noto Sans"),
            bold: Face::parse(ttf_noto_sans::BOLD, 0).expect("bundled Noto Sans Bold"),
            remaining: 160_000,
        }
    }

    pub(super) fn measure(&self, text: &str, size: f32) -> f32 {
        text.chars()
            .take(256)
            .nfc()
            .map(|ch| Letter::new(&self.regular, ch, size).width)
            .sum()
    }

    // At overview zoom a long word may be only one or two letters wider than
    // the entire card. Fit it first, then ellipsize that word rather than
    // strand the last letters on the next line. Allow normal CJK line breaks.
    pub(super) fn title(&self, text: &str, width: f32, size: f32) -> (String, f32) {
        let mut label: String = text.chars().take(256).nfc().collect();
        let width_of = |word: &str| {
            word.chars()
                .map(|c| Letter::new(&self.bold, c, 1.).width)
                .sum::<f32>()
        };
        if label.contains(" · ") && width_of(&label) * size > width {
            label = label.replace(" · ", "\n");
        }
        let can_wrap = |word: &str| word.chars().any(|c| c >= '\u{2e80}');
        let mut longest = label
            .split_whitespace()
            .filter(|w| !can_wrap(w))
            .map(width_of)
            .fold(0., f32::max);
        if let Some((heading, _)) = label.split_once('\n') {
            let first = width_of(heading);
            if first * size * 0.8 <= width {
                longest = longest.max(first);
            }
        }
        let size = if longest > 0. {
            ((width - 0.1) / longest).clamp(size * 0.8, size)
        } else {
            size
        };
        if longest * size <= width {
            return (label, size);
        }
        let mut output = String::new();
        for word in label.split_whitespace() {
            if !output.is_empty() {
                output.push(' ');
            }
            if can_wrap(word) || width_of(word) * size <= width {
                output.push_str(word);
            } else {
                let mut used = width_of("…") * size;
                for ch in word.chars() {
                    used += Letter::new(&self.bold, ch, size).width;
                    if used > width {
                        break;
                    }
                    output.push(ch);
                }
                output.push('…');
            }
        }
        (output, size)
    }

    fn wrap(
        &self,
        text: &str,
        width: f32,
        size: f32,
        bold: bool,
        limit: usize,
    ) -> (Vec<Letter>, Vec<std::ops::Range<usize>>) {
        let face = if bold { &self.bold } else { &self.regular };
        let mut letters: Vec<_> = text
            .chars()
            .take(1025)
            .nfc()
            .filter_map(|ch| match ch {
                '\t' => Some(' '),
                '\n' => Some(ch),
                '\u{fe0e}' | '\u{fe0f}' | '\u{200d}' => None,
                c if c.is_control() => None,
                c => Some(c),
            })
            .map(|ch| Letter::new(face, ch, size))
            .collect();
        if letters.len() == 1025 {
            letters[1024] = Letter::new(face, '…', size);
        }
        let mut lines = Vec::new();
        let mut start = 0;
        while start < letters.len() && lines.len() < limit {
            let (mut width_used, mut last_space, mut end) = (0., None, start);
            while let Some(letter) = letters.get(end) {
                if letter.ch == '\n' {
                    break;
                }
                if width_used + letter.width > width {
                    end = last_space.unwrap_or(end);
                    break;
                }
                if letter.ch.is_whitespace() {
                    last_space = Some(end);
                }
                width_used += letter.width;
                end += 1;
            }
            let mut next = end;
            if letters.get(next).is_some_and(|l| l.ch == '\n') {
                next += 1;
            }
            while letters.get(next).is_some_and(|l| l.ch == ' ') {
                next += 1;
            }
            if lines.len() + 1 == limit && next < letters.len() {
                let dots = Letter::new(face, '…', size);
                let mut total: f32 = letters[start..end].iter().map(|l| l.width).sum();
                while end > start && total + dots.width > width {
                    end -= 1;
                    total -= letters[end].width;
                }
                letters[end] = dots;
                end += 1;
            }
            lines.push(start..end);
            start = next.max(start + 1);
        }
        (letters, lines)
    }

    pub(super) fn legend_lines(&self, name: &str, width: f32) -> usize {
        self.wrap(name, width, 15., false, 12).1.len().max(1)
    }

    pub(super) fn layout(
        &mut self,
        text: &str,
        area: [f32; 4],
        size: f32,
        bold: bool,
        center: bool,
    ) -> Result<Option<Path>> {
        let [x, y, width, height] = area;
        let leading = size * 1.3;
        let limit = ((height / leading + 0.01).floor() as usize).min(32);
        if size < 4. || limit == 0 || width < size || text.is_empty() {
            return Ok(None);
        }
        let face = if bold { &self.bold } else { &self.regular };
        let (letters, lines) = self.wrap(text, width, size, bold, limit);
        let mut path = PathBuilder::new();
        let mut baseline = y
            + size
            + if center {
                (height - lines.len() as f32 * leading) / 2.
            } else {
                0.
            };
        for range in lines {
            let line = &letters[range];
            let mut left = x + if center {
                (width - line.iter().map(|l| l.width).sum::<f32>()) / 2.
            } else {
                0.
            };
            for letter in line {
                let cost = if matches!(letter.glyph, Glyph::Bitmap(_)) {
                    8
                } else {
                    1
                };
                ensure!(self.remaining >= cost, TOO_COMPLEX);
                self.remaining -= cost;
                letter.trace(face, &mut path, left, baseline, size);
                left += letter.width;
            }
            baseline += leading;
        }
        Ok(path.finish())
    }
}
