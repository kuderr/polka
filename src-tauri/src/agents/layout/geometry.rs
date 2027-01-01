//! Geometry shared with the PNG renderer. Coordinates are in board units.
type Point = [f64; 2];
type Cubic = [Point; 4];
pub(super) type Ports = (&'static str, &'static str);

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn center(self) -> Point {
        [self.x + self.w * 0.5, self.y + self.h * 0.5]
    }
    pub fn bounds(self) -> [f64; 4] {
        [self.x, self.y, self.w, self.h]
    }
    pub fn right(self) -> f64 {
        self.x + self.w
    }
    pub fn bottom(self) -> f64 {
        self.y + self.h
    }
    pub fn touches(self, other: Self) -> bool {
        self.x <= other.right()
            && other.x <= self.right()
            && self.y <= other.bottom()
            && other.y <= self.bottom()
    }
    pub fn overlap(self, other: Self) -> Option<Point> {
        let l = self.x.max(other.x);
        let r = self.right().min(other.right());
        let t = self.y.max(other.y);
        let b = self.bottom().min(other.bottom());
        (l < r && t < b).then_some([(l + r) * 0.5, (t + b) * 0.5])
    }
}

/// Same cubic and port defaults as getBezierPath in src/board/picture.ts.
pub(in super::super) fn wire_curve(from: [f64; 4], to: [f64; 4], start: &str, end: &str) -> Cubic {
    fn port([x, y, w, h]: [f64; 4], side: &str, right: bool) -> (Point, Point) {
        let normal = match side {
            "t" => [0., -1.],
            "b" => [0., 1.],
            "r" => [1., 0.],
            "l" => [-1., 0.],
            _ if right => [1., 0.],
            _ => [-1., 0.],
        };
        (
            [
                x + w * (1. + normal[0]) * 0.5,
                y + h * (1. + normal[1]) * 0.5,
            ],
            normal,
        )
    }
    fn control([x, y]: Point, [nx, ny]: Point, [tx, ty]: Point) -> Point {
        let d = (tx - x) * nx + (ty - y) * ny;
        let offset = if d < 0. { 6.25 * (-d).sqrt() } else { d * 0.5 };
        [x + nx * offset, y + ny * offset]
    }
    let (a, u) = port(from, start, true);
    let (b, v) = port(to, end, false);
    [a, control(a, u, b), control(b, v, a), b]
}

#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Label {
    pub w: f64,
    pub h: f64,
}

impl Label {
    pub fn measure(text: &str) -> Self {
        // Estimate the wrapped .wire-text box without platform font access.
        // Include padding and the border inside its 215 px maximum width.
        if text.trim().is_empty() {
            return Self::default();
        }
        let mut lines = 1;
        let mut width: f64 = 0.;
        let mut line = 0.;
        for c in text.chars() {
            let advance = match c {
                '\n' => 0.,
                ' ' | '.' | 'i' | 'l' | ',' | ':' | '!' | '|' => 4.,
                '\t' => 32.,
                'W' | 'M' | 'm' | 'w' | '@' => 12.,
                '\u{2e80}'.. => 13.,
                _ => 8.,
            };
            if c == '\n' || line + advance > 197. {
                lines += 1;
                line = 0.;
            }
            line += advance;
            width = width.max(line);
        }
        Self {
            w: width + 18.,
            h: 8. + 19. * f64::from(lines),
        }
    }
}

pub(super) struct Path {
    pub bounds: Rect,
    pub label: Rect,
    curve: Cubic,
    points: Vec<Point>,
}
fn mid(a: Point, b: Point) -> Point {
    [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]
}

// Subdivide until the control polygon lies within half a pixel of the
// segment. Limiting depth also bounds memory for extremely long connectors.
fn flatten([a, b, c, d]: Cubic, depth: usize, points: &mut Vec<Point>) {
    let v = sub(d, a);
    let length2 = dot(v, v);
    let near = |p| {
        let u = sub(p, a);
        let t = if length2 == 0. {
            0.
        } else {
            (dot(u, v) / length2).clamp(0., 1.)
        };
        let error = sub(u, [v[0] * t, v[1] * t]);
        dot(error, error) <= 0.25
    };
    if depth == 0 || (near(b) && near(c)) {
        points.push(d);
        return;
    }
    let bc = mid(b, c);
    let ab = mid(a, b);
    let cd = mid(c, d);
    let left = mid(ab, bc);
    let right = mid(bc, cd);
    let center = mid(left, right);
    flatten([a, ab, left, center], depth - 1, points);
    flatten([center, right, cd, d], depth - 1, points);
}

impl Path {
    pub fn new(from: Rect, to: Rect, (start, end): Ports, label: Label) -> Self {
        let curve = wire_curve(from.bounds(), to.bounds(), start, end);
        let [a, b, c, d] = curve;
        let center = mid(mid(mid(a, b), mid(b, c)), mid(mid(b, c), mid(c, d)));
        let mut points = vec![a];
        flatten(curve, 6, &mut points);
        let [mut left, mut top] = a;
        let [mut right, mut bottom] = a;
        for &[x, y] in &points {
            left = left.min(x);
            top = top.min(y);
            right = right.max(x);
            bottom = bottom.max(y);
        }
        Self {
            curve,
            bounds: Rect {
                x: left,
                y: top,
                w: right - left,
                h: bottom - top,
            },
            label: Rect {
                x: center[0] - label.w / 2.,
                y: center[1] - label.h / 2.,
                w: label.w,
                h: label.h,
            },
            points,
        }
    }

    pub fn hit(&self, rect: Rect, fuel: &mut usize) -> Option<Point> {
        if !self.bounds.touches(rect) {
            return None;
        }
        for pair in self.points.windows(2) {
            if *fuel == 0 {
                break;
            }
            *fuel -= 1;
            if let Some(point) = clip(pair[0], pair[1], rect) {
                return Some(point);
            }
        }
        None
    }

    pub fn crossing(&self, other: &Self, fuel: &mut usize) -> Option<Point> {
        if !self.bounds.touches(other.bounds) {
            return None;
        }
        // A fan of arrows often has the same monotone X(t) on each wire.
        // Ordered control points guarantee disjoint interiors, even if
        // approximating each cubic separately would cross near the port.
        for axis in 0..2 {
            let a = &self.curve;
            let b = &other.curve;
            if a[0][axis] == a[3][axis]
                || !(0..4).all(|i| a[i][axis] == b[i][axis])
                || !(a.windows(2).all(|p| p[0][axis] <= p[1][axis])
                    || a.windows(2).all(|p| p[0][axis] >= p[1][axis]))
            {
                continue;
            }
            let other_axis = 1 - axis;
            let above = (0..4).any(|i| a[i][other_axis] < b[i][other_axis]);
            let below = (0..4).any(|i| a[i][other_axis] > b[i][other_axis]);
            if above != below {
                return None;
            }
        }
        let ends = |path: &Self| [path.points[0], path.points[path.points.len() - 1]];
        let shared = |p: Point| {
            ends(self).into_iter().any(|end| {
                let v = sub(p, end);
                dot(v, v) < 1. && ends(other).contains(&end)
            })
        };
        for a in self.points.windows(2) {
            for b in other.points.windows(2) {
                if *fuel == 0 {
                    return None;
                }
                *fuel -= 1;
                if let Some(p) = intersection(a[0], a[1], b[0], b[1]) {
                    // A fan of arrows meeting at a shared port is intentional.
                    if !shared(p) {
                        return Some(p);
                    }
                }
            }
        }
        None
    }
}

fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}
fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn cross(a: Point, b: Point) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

// Clip against the open interior. A connector ending on a port should never
// be reported as cutting through the block unless it actually turns back.
fn clip(a: Point, b: Point, rect: Rect) -> Option<Point> {
    let mut lo: f64 = 0.;
    let mut hi: f64 = 1.;
    let v = sub(b, a);
    let lower = [rect.x + 0.01, rect.y + 0.01];
    let upper = [rect.right() - 0.01, rect.bottom() - 0.01];
    for k in 0..2 {
        if v[k] == 0. {
            if a[k] < lower[k] || a[k] > upper[k] {
                return None;
            }
        } else {
            let p = (lower[k] - a[k]) / v[k];
            let q = (upper[k] - a[k]) / v[k];
            lo = lo.max(p.min(q));
            hi = hi.min(p.max(q));
            if lo > hi {
                return None;
            }
        }
    }
    let t = (lo + hi) * 0.5;
    Some([a[0] + t * v[0], a[1] + t * v[1]])
}

fn intersection(a: Point, b: Point, c: Point, d: Point) -> Option<Point> {
    if (0..2).any(|k| a[k].max(b[k]) < c[k].min(d[k]) || c[k].max(d[k]) < a[k].min(b[k])) {
        return None;
    }
    let r = sub(b, a);
    let s = sub(d, c);
    let delta = sub(c, a);
    let det = cross(r, s);
    let t = if det.abs() < 1e-8 {
        if cross(delta, r).abs() > 1e-8 || dot(r, r) < 1e-8 {
            return None;
        }
        let p = dot(delta, r) / dot(r, r);
        let q = dot(sub(d, a), r) / dot(r, r);
        let lo = p.min(q).max(0.);
        let hi = p.max(q).min(1.);
        if hi <= lo {
            return None;
        }
        (lo + hi) * 0.5
    } else {
        let t = cross(delta, s) / det;
        let u = cross(delta, r) / det;
        if !(0. ..=1.).contains(&t) || !(0. ..=1.).contains(&u) {
            return None;
        }
        t
    };
    Some([a[0] + r[0] * t, a[1] + r[1] * t])
}
