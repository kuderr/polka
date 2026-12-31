use super::super::{Curve, Region, BAD_BLOCK};
use super::{field, rounded, Canvas, Mode, Path, PathBuilder, Result, Value};
use anyhow::{ensure, Context};

fn cubic(path: &mut PathBuilder, [[ax, ay], [bx, by], [cx, cy], [dx, dy]]: Curve) {
    if path.last_point() != Some(tiny_skia::Point::from_xy(ax as f32, ay as f32)) {
        path.move_to(ax as f32, ay as f32);
    }
    path.cubic_to(
        bx as f32, by as f32, cx as f32, cy as f32, dx as f32, dy as f32,
    );
}

pub(in super::super) fn curve_path(curve: Curve) -> Option<Path> {
    let mut path = PathBuilder::new();
    cubic(&mut path, curve);
    path.finish()
}

fn middle(a: [f64; 2], b: [f64; 2]) -> [f64; 2] {
    [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]
}

// Clip *before* dashing. Otherwise a 1px crop crossing a line millions of
// units long can allocate the dash geometry for the entire invisible scene.
fn visible_curve(
    path: &mut PathBuilder,
    curve: Curve,
    limits: [f64; 2],
    radius: f64,
    depth: u8,
) -> f64 {
    for axis in 0..2 {
        if curve.iter().all(|p| p[axis] <= -radius)
            || curve.iter().all(|p| p[axis] >= limits[axis] + radius)
        {
            return 0.;
        }
    }
    let length: f64 = curve
        .windows(2)
        .map(|p| (p[0][0] - p[1][0]).hypot(p[0][1] - p[1][1]))
        .sum();
    if depth == 0
        || length < 0.5
        || curve.iter().all(|p| {
            p[0] >= -radius
                && p[1] >= -radius
                && p[0] <= limits[0] + radius
                && p[1] <= limits[1] + radius
        })
    {
        cubic(path, curve);
        return length.max(1.);
    }
    let [a, b, c, d] = curve;
    let (ab, bc, cd) = (middle(a, b), middle(b, c), middle(c, d));
    let (u, v) = (middle(ab, bc), middle(bc, cd));
    let m = middle(u, v);
    visible_curve(path, [a, ab, u, m], limits, radius, depth - 1)
        + visible_curve(path, [m, v, cd, d], limits, radius, depth - 1)
}

impl Canvas<'_> {
    pub(in super::super) fn wire(&mut self, edge: &Value, world: Curve) -> Result<bool> {
        let curve = world.map(|p| self.point(p));
        let [a, b, c, d] = curve;
        let s = self.scale as f32;
        let color = self.theme.pen("wire", field(edge, "tone"));
        let width = (2. * s).max(0.9);
        let mut line = PathBuilder::new();
        let length = visible_curve(
            &mut line,
            curve,
            [self.width() as f64, self.height() as f64],
            width as f64 / 2.,
            20,
        );
        self.charge(length * (width as f64 + 2.))?;
        if let Some(path) = line.finish() {
            self.stroke(&path, color, 255, width, edge["dashed"] == true);
        }
        let [x, y] = d.map(|p| p as f32);
        if edge["plain"] != true
            && x >= -64.
            && y >= -64.
            && x <= self.width() as f32 + 64.
            && y <= self.height() as f32 + 64.
        {
            let (dx, dy) = match field(edge, "end") {
                "t" => (0., -1.),
                "b" => (0., 1.),
                "r" => (1., 0.),
                _ => (-1., 0.),
            };
            let r = (6. * s).max(2.);
            let mut arrow = PathBuilder::new();
            arrow.move_to(x, y);
            arrow.line_to(x + (2. * dx - dy) * r, y + (2. * dy + dx) * r);
            arrow.line_to(x + (2. * dx + dy) * r, y + (2. * dy - dx) * r);
            arrow.close();
            if let Some(path) = arrow.finish() {
                self.fill(&path, color, 255);
            }
        }
        let text = field(edge, "text").trim();
        // The label follows the t=.5 point of the same cubic as React Flow.
        let [x, y] = [0, 1].map(|i| ((a[i] + 3. * b[i] + 3. * c[i] + d[i]) * 0.125) as f32);
        let tagged =
            !self.pins.is_empty() && edge["tagIds"].as_array().is_some_and(|ids| !ids.is_empty());
        if text.is_empty() || 13. * s < 5. {
            if tagged && length > 0. {
                self.badges(edge, [x - 20. * s, y, 150. * s, 28. * s])?;
            }
            return Ok(length > 0.);
        }
        let size = 13. * s;
        let measured = self.fonts.measure(text, size);
        let w = measured.min(197. * s) + 18. * s;
        let lines = if self.mode == Mode::Overview {
            1.
        } else {
            (measured / (197. * s))
                .ceil()
                .max(text.lines().count() as f32)
                .clamp(1., 4.)
        };
        let h = (19. * lines + 8.) * s;
        if x + w / 2. < 0.
            || x - w / 2. > self.width() as f32
            || y + h / 2. < 0.
            || y - h / 2. > self.height() as f32
        {
            return Ok(length > 0.);
        }
        self.charge((w * h) as f64)?;
        if let Some(path) = rounded([x - w / 2., y - h / 2., w, h], 8. * s) {
            self.fill(&path, self.theme.rgb(0xffffff, 0x17181a), 255);
            self.stroke(&path, self.theme.border(), 255, s, false);
        }
        self.text(
            text,
            [x - w / 2. + 7. * s, y - h / 2., w - 14. * s, h],
            size,
            self.theme.text(),
            false,
            true,
        )?;
        if tagged {
            self.badges(edge, [x - 20. * s, y + h / 2., 150. * s, 28. * s])?;
        }
        Ok(true)
    }

    pub(super) fn ink(&mut self, node: &Value, area: Region) -> Result<()> {
        let points = node["points"].as_array().context(BAD_BLOCK)?;
        ensure!(!points.is_empty() && points.len() <= 200_000, BAD_BLOCK);
        let weight = node["weight"].as_f64().filter(|n| *n > 0.).unwrap_or(4.);
        ensure!(weight <= 64., BAD_BLOCK);
        let width = (weight * self.scale).max(0.85) as f32;
        let rgb = self.theme.pen("ink", field(node, "tone"));
        let mut last: Option<[f32; 2]> = None;
        // Bound Skia's temporary stroke outlines even for very long drawings.
        for chunk in points.chunks(256) {
            let mut path = PathBuilder::new();
            if let Some([x, y]) = last {
                path.move_to(x, y);
            }
            for p in chunk {
                let x = p[0].as_f64().context(BAD_BLOCK)?;
                let y = p[1].as_f64().context(BAD_BLOCK)?;
                ensure!(x.abs() <= 100_000. && y.abs() <= 100_000., BAD_BLOCK);
                let [x, y] = self.point([area.x + x, area.y + y]).map(|v| v as f32);
                if let Some([u, v]) = last {
                    self.charge(((x - u).hypot(y - v) * (width + 2.)) as f64)?;
                    path.line_to(x, y);
                } else {
                    path.move_to(x, y);
                    if points.len() == 1 {
                        self.dot(x, y, width / 2., rgb);
                    }
                }
                last = Some([x, y]);
            }
            if let Some(path) = path.finish() {
                self.stroke(&path, rgb, 255, width, false);
            }
        }
        Ok(())
    }
}
