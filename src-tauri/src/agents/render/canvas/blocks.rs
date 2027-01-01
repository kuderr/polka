use super::{field, rounded, Canvas, Mode, Path, PathBuilder, Rect, Region, Result, Value};

fn shape(kind: &str, area: [f32; 4], s: f32) -> Option<Path> {
    let [x, y, w, h] = area;
    match kind {
        "ellipse" => PathBuilder::from_oval(Rect::from_xywh(x, y, w, h)?),
        "diamond" => {
            let mut p = PathBuilder::new();
            p.move_to(x + w / 2., y);
            p.line_to(x + w, y + h / 2.);
            p.line_to(x + w / 2., y + h);
            p.line_to(x, y + h / 2.);
            p.close();
            p.finish()
        }
        "note" => rounded(area, 6. * s),
        "card" => rounded(area, 12. * s),
        _ => rounded(area, 14. * s),
    }
}

impl Canvas<'_> {
    pub(in super::super) fn node(&mut self, n: &Value, rect: Region) -> Result<()> {
        let kind = field(n, "kind");
        let [x, y] = self.point([rect.x, rect.y]).map(|v| v as f32);
        let s = self.scale as f32;
        let (w, h) = (rect.width as f32 * s, rect.height as f32 * s);
        let area = [x, y, w, h];
        if kind == "ink" {
            self.ink(n, rect)?;
            return self.badges(n, [x, y + h, w, 28. * s]);
        }
        let visible = |x: f32, w: f32, max: u32| ((x + w).min(max as f32) - x.max(0.)).max(0.);
        self.charge((visible(x, w, self.width()) * visible(y, h, self.height())) as f64)?;
        let tone = field(n, "tone");
        let (paper, label) = self.theme.paper(tone);
        let card = kind == "card";
        let simple = kind == "text";
        let note = kind == "note";
        let hidden = n["unavailable"] == true || n["link_unavailable"] == true;
        if !simple {
            if let Some(path) = shape(kind, area, s) {
                if card || hidden {
                    self.fill(&path, self.theme.card(), 255);
                    self.stroke(&path, self.theme.border(), 255, s.max(0.8), false);
                } else {
                    self.fill(&path, paper, 255);
                    self.stroke(&path, 0x171d25, 32, s.max(0.7), false);
                }
            }
        }
        if hidden {
            // Do not lay out any supplied text, link target, marks or IDs.
            return self.text(
                "⊘",
                area,
                (26. * s).min(h / 2.),
                self.theme.secondary(),
                false,
                true,
            );
        }
        let badges = !self.pins.is_empty()
            && w > 38. * s
            && h > 42. * s
            && (n["common"] == true
                || n["direction_ids"]
                    .as_array()
                    .is_some_and(|ids| !ids.is_empty()));
        let bottom = if badges && note { 26. * s } else { 0. };
        if card {
            self.card(n, area)?;
        } else if n["link"].is_object() {
            let title = field(n, "link_title");
            let body = field(n, "text");
            let caption = if title.is_empty() { body } else { title };
            let arrow = if n["node_missing"] == true {
                "↗ ?"
            } else {
                "↗"
            };
            self.text(
                &format!("{arrow}  {caption}"),
                [
                    x + 14. * s,
                    y + 12. * s,
                    w - 28. * s,
                    (h - 20. * s - bottom).min(46. * s),
                ],
                17. * s,
                label,
                true,
                false,
            )?;
            if self.mode == Mode::Detail && caption != body {
                self.text(
                    body,
                    [x + 14. * s, y + 62. * s, w - 28. * s, h - 72. * s - bottom],
                    14. * s,
                    label,
                    false,
                    false,
                )?;
            }
        } else {
            let (left, top) = match kind {
                "diamond" => (0.20 * w, 0.30 * h),
                "ellipse" => (0.13 * w, 0.19 * h),
                "text" => (15. * s, 8. * s),
                _ => (15. * s, 14. * s),
            };
            let size = if simple { 22. * s } else { 16. * s };
            let rgb = if simple {
                self.theme.pen("text", tone)
            } else {
                label
            };
            self.text(
                field(n, "text"),
                [x + left, y + top, w - left * 2., h - top * 2. - bottom],
                size,
                rgb,
                simple,
                !simple && !note,
            )?;
        }
        if badges {
            let band = if note || card {
                area
            } else {
                [x, y + h, w, 28. * s]
            };
            self.badges(n, band)?;
        }
        Ok(())
    }

    fn card(&mut self, n: &Value, [x, y, w, h]: [f32; 4]) -> Result<()> {
        let s = self.scale as f32;
        let title = field(n, "title");
        let preview = field(n, "preview").trim();
        let body = if preview.is_empty() {
            field(n, "description").trim()
        } else {
            preview
        };
        let note = n["material_kind"] == "note";
        let marked = n["done"] == true;
        let pad = 12. * s;
        let footer = 66. * s;
        let detail = self.mode == Mode::Detail && h >= footer + 42. * s && s >= 0.36;
        let top = if detail { y + h - footer } else { y + 10. * s };
        let title = if title.is_empty() { body } else { title };
        let width = w - pad * 2. - if marked { 22. * s } else { 0. };
        if detail {
            let ph = h - footer;
            let bg = if note {
                self.theme.rgb(0xfff4d5, 0x3a3021)
            } else {
                self.theme.rgb(0xf4f5f5, 0x242629)
            };
            if let Some(path) = rounded([x + s, y + s, w - 2. * s, ph - s], 11. * s) {
                self.fill(&path, bg, 255);
            }
            let color = if note {
                self.theme.rgb(0x664d24, 0xf1d99f)
            } else {
                self.theme.text()
            };
            if !body.is_empty() && body != title {
                self.text(
                    body,
                    [x + pad, y + pad, w - pad * 2., ph - pad * 2.],
                    14. * s,
                    color,
                    false,
                    false,
                )?;
            } else {
                let icon = match field(n, "material_kind") {
                    "image" => "▧",
                    "link" => "↗",
                    _ => "≡",
                };
                self.text(
                    icon,
                    [x, y, w, ph],
                    (28. * s).min(ph * 0.6),
                    self.theme.secondary(),
                    false,
                    true,
                )?;
            }
            self.text(
                title,
                [x + pad, top + 6. * s, width, 37. * s],
                14. * s,
                self.theme.text(),
                true,
                false,
            )?;
        } else {
            // Keep the title legible on a large overview even when notes and
            // detailed preview text would collapse to indistinguishable dots.
            let size = (19. * s).max(8.).min(h * 0.35);
            if size >= 4. && width >= size {
                let (title, size) = self.fonts.title(title, width, size);
                self.text(
                    &title,
                    [x + pad, top + pad, width, h - 46. * s],
                    size,
                    self.theme.text(),
                    true,
                    false,
                )?;
            }
        }
        if let Some(id) = n["item"].as_i64() {
            let label = format!("#{id}");
            let size = 12. * s;
            let tw = self.fonts.measure(&label, size).ceil() + 1.;
            if w > tw + pad * 2. && h > 60. * s {
                self.text(
                    &label,
                    [x + w - tw - pad, y + h - 22. * s, tw, 17. * s],
                    size,
                    self.theme.secondary(),
                    false,
                    false,
                )?;
            }
        }
        if marked && w > 50. * s && h > 42. * s {
            let (cx, cy) = (x + w - 20. * s, top + 17. * s);
            self.dot(cx, cy, 10. * s, 0x147d52);
            let mut check = PathBuilder::new();
            check.move_to(cx - 4.5 * s, cy);
            check.line_to(cx - 1. * s, cy + 3.5 * s);
            check.line_to(cx + 5. * s, cy - 4. * s);
            if let Some(check) = check.finish() {
                self.stroke(&check, 0xffffff, 255, 2. * s, false);
            }
        }
        Ok(())
    }

    pub(super) fn badges(&mut self, n: &Value, [x, y, w, h]: [f32; 4]) -> Result<()> {
        let s = self.scale as f32;
        let mut left = x + 12. * s;
        let cy = y + h - 14. * s;
        let common = n["common"] == true;
        let ids = n["direction_ids"].as_array();
        let right = x + w
            - if n["kind"] == "card" {
                84. * s
            } else {
                12. * s
            };
        for pin in self.pins {
            if !common && !ids.is_some_and(|ids| ids.iter().any(|id| *id == pin.tag)) {
                continue;
            }
            if left + 16. * s > right {
                break;
            }
            let fill = if common { self.theme.text() } else { pin.rgb };
            self.dot(left + 8. * s, cy, 8. * s, fill);
            let luma = (fill >> 16) * 299 + (fill >> 8 & 255) * 587 + (fill & 255) * 114;
            let color = if luma > 148_000 { 0x151719 } else { 0xffffff };
            let text = if common {
                "*".to_string()
            } else {
                pin.number.to_string()
            };
            self.text(
                &text,
                [left, cy - 8. * s, 16. * s, 16. * s],
                if text.len() >= 3 { 8. * s } else { 10. * s },
                color,
                true,
                true,
            )?;
            if common {
                break;
            }
            left += 20. * s;
        }
        Ok(())
    }
}
