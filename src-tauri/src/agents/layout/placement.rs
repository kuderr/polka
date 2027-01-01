//! Layer directed dependencies, order parallel branches, then test the actual
//! connectors. Never synthesize steps, duplicate shared cards or reverse rows.
use super::{
    diagnostics,
    geometry::{Ports, Rect},
    graph::{Drawing, Graph},
};
use std::collections::{BTreeMap, VecDeque};

const H_GAP: f64 = 144.;
const V_GAP: f64 = 118.;
const BOUND: f64 = 1_000_000.;

struct Group {
    width: f64,
    above: f64,
    below: f64,
    notes: Vec<(usize, f64)>,
}

struct Layers<'a> {
    graph: &'a Graph,
    groups: Vec<Group>,
    attached: Vec<bool>,
    rank: Vec<usize>,
    columns: Vec<Vec<usize>>,
    separate: Vec<usize>,
    x: Vec<f64>,
    y: Vec<f64>,
    lanes: BTreeMap<usize, f64>,
}

impl<'a> Layers<'a> {
    fn new(graph: &'a Graph) -> Self {
        let n = graph.nodes.len();
        let mut this = Self {
            graph,
            groups: graph
                .original
                .nodes
                .iter()
                .map(|r| Group {
                    width: r.w,
                    above: r.h / 2.,
                    below: r.h / 2.,
                    notes: vec![],
                })
                .collect(),
            attached: vec![false; n],
            rank: vec![0; n],
            columns: vec![],
            separate: vec![],
            x: vec![0.; n],
            y: vec![0.; n],
            lanes: BTreeMap::new(),
        };
        this.group_notes();
        this.ranks();
        this.horizontal();
        this.vertical();
        this
    }

    // Treat only unambiguous side notes as annotations. A goal with an
    // outgoing dependency or a note in the middle of a chain stays a step.
    fn group_notes(&mut self) {
        let g = self.graph;
        let mut continues = vec![false; g.nodes.len()];
        for e in &g.edges {
            if e.directed && !e.feedback && !g.nodes[e.to].note {
                continues[e.from] = true;
            }
        }
        for (i, node) in g.nodes.iter().enumerate() {
            if !node.note || node.fixed || g.incident[i].len() != 1 {
                continue;
            }
            let e = &g.edges[g.incident[i][0]];
            let parent = e.other(i);
            let owner = &g.nodes[parent];
            if owner.note
                || (e.directed && (e.to != i || !continues[parent]))
                || node.lane.zip(owner.lane).is_some_and(|(a, b)| a != b)
            {
                continue;
            }
            let group = &mut self.groups[parent];
            let rect = g.original.nodes[i];
            let gap = (e.label.h + 46.).max(88.);
            let offset = match group.notes.len() {
                0 => {
                    let d = group.below + gap + rect.h / 2.;
                    group.below = d + rect.h / 2.;
                    d
                }
                1 => {
                    let d = group.above + gap + rect.h / 2.;
                    group.above = d + rect.h / 2.;
                    -d
                }
                _ => continue,
            };
            group.width = group.width.max(rect.w).max(e.label.w);
            group.notes.push((i, offset));
            self.attached[i] = true;
        }
    }

    fn ranks(&mut self) {
        let g = self.graph;
        let mut assigned = vec![false; g.nodes.len()];
        for &i in &g.order {
            if self.attached[i] {
                continue;
            }
            for &k in &g.incident[i] {
                let e = &g.edges[k];
                if !e.directed || e.feedback || e.from != i || self.attached[e.to] {
                    continue;
                }
                self.rank[e.to] = self.rank[e.to].max(self.rank[i] + 1);
                assigned[i] = true;
                assigned[e.to] = true;
            }
        }
        // Plain connectors mean proximity, never a prerequisite. Expand out
        // from existing directed paths before handling plain-only components.
        let mut queue: VecDeque<_> = (0..g.nodes.len()).filter(|&i| assigned[i]).collect();
        for seed in 0..=g.nodes.len() {
            if queue.is_empty() && seed != 0 {
                let i = seed - 1;
                if assigned[i] || self.attached[i] || g.nodes[i].ink {
                    continue;
                }
                if g.incident[i]
                    .iter()
                    .all(|&k| self.attached[g.edges[k].other(i)])
                {
                    self.separate.push(i);
                    continue;
                }
                assigned[i] = true;
                queue.push_back(i);
            }
            while let Some(i) = queue.pop_front() {
                for &k in &g.incident[i] {
                    let e = &g.edges[k];
                    let j = e.other(i);
                    if !e.directed && !assigned[j] && !self.attached[j] {
                        self.rank[j] = self.rank[i] + 1;
                        assigned[j] = true;
                        queue.push_back(j);
                    }
                }
            }
        }
        for (i, &used) in assigned.iter().enumerate() {
            if used {
                if self.columns.len() <= self.rank[i] {
                    self.columns.resize(self.rank[i] + 1, vec![]);
                }
                self.columns[self.rank[i]].push(i);
            }
        }
    }

    fn horizontal(&mut self) {
        let g = self.graph;
        let mut positions = vec![0.; self.columns.len()];
        let mut anchors = vec![];
        let mut left = 0.;
        let mut fans = vec![[0_usize; 2]; g.nodes.len()];
        for e in &g.edges {
            let (mut a, mut b) = (e.from, e.to);
            if self.rank[a] > self.rank[b] {
                std::mem::swap(&mut a, &mut b);
            }
            if !self.attached[a] && !self.attached[b] && self.rank[a] + 1 == self.rank[b] {
                fans[a][1] += 1;
                fans[b][0] += 1;
            }
        }
        for (r, column) in self.columns.iter().enumerate() {
            let mut width: f64 = 0.;
            let mut gap = H_GAP;
            let mut fixed = vec![];
            for &i in column {
                width = width.max(self.groups[i].width);
                if g.nodes[i].fixed {
                    fixed.push(g.original.nodes[i].center()[0]);
                }
                for &k in &g.incident[i] {
                    let edge = &g.edges[k];
                    let other = edge.other(i);
                    if !self.attached[other] && self.rank[other] > r {
                        // Captions are centered between the actual ports.
                        // A wider attached note may overhang its parent on
                        // one side, shifting the available space off-center.
                        let source = self.groups[i].width - g.original.nodes[i].w;
                        let target = self.groups[other].width - g.original.nodes[other].w;
                        gap = gap.max(edge.label.w + 44. + (source - target).abs() / 2.);
                        // Sibling curves approach each other's captions near
                        // the middle of a fan. Widen this gap, not every step.
                        if edge.label.w > 0. && self.rank[other] == r + 1 {
                            let siblings = fans[i][1].max(fans[other][0]).saturating_sub(1).min(8);
                            gap = gap.max((edge.label.w + 24.) * siblings as f64);
                        }
                    }
                }
            }
            positions[r] = left + width / 2.;
            left += width + gap;
            if !fixed.is_empty() {
                fixed.sort_by(f64::total_cmp);
                anchors.push((r, fixed[fixed.len() / 2] - positions[r]));
            }
        }
        // Interpolate the offset between anchors. Preserve the natural pitch
        // outside the anchored interval and when the anchors are reversed.
        for (r, column) in self.columns.iter().enumerate() {
            let next = anchors.partition_point(|(rank, _)| *rank < r);
            let delta = match (
                next.checked_sub(1).map(|p| anchors[p]),
                anchors.get(next).copied(),
            ) {
                (Some((a, u)), Some((b, v))) if positions[b] + v > positions[a] + u => {
                    u + (v - u) * (positions[r] - positions[a]) / (positions[b] - positions[a])
                }
                (Some((_, u)), _) => u,
                (_, Some((_, v))) => v,
                _ => 0.,
            };
            for &i in column {
                self.x[i] = if g.nodes[i].fixed {
                    g.original.nodes[i].center()[0]
                } else {
                    positions[r] + delta
                };
            }
        }
    }

    fn vertical(&mut self) {
        let g = self.graph;
        // Reserve a consistent band for each used pin, including columns
        // where that topic has no lesson. Several tags share a single node.
        for column in &self.columns {
            let mut heights = BTreeMap::<usize, f64>::new();
            for &i in column {
                if let Some(tag) = g.nodes[i].lane {
                    let group = &self.groups[i];
                    *heights.entry(tag).or_default() += group.above + group.below + V_GAP;
                }
            }
            for (lane, h) in heights {
                let height = self.lanes.entry(lane).or_default();
                *height = height.max(h);
            }
        }
        let mut top = -self.lanes.values().sum::<f64>() * 0.5;
        for height in self.lanes.values_mut() {
            let center = top + *height / 2.;
            top += *height;
            *height = center;
        }
        // Center the bands on the user's actual anchors. Otherwise a fork
        // placed far from the origin would send every branch to one side.
        let mut offsets: Vec<_> = self
            .columns
            .iter()
            .flatten()
            .filter(|&&i| g.nodes[i].fixed)
            .map(|&i| {
                g.original.nodes[i].center()[1]
                    - g.nodes[i].lane.map_or(0., |lane| self.lanes[&lane])
            })
            .collect();
        if !offsets.is_empty() {
            offsets.sort_by(f64::total_cmp);
            let origin = offsets[offsets.len() / 2];
            self.y.fill(origin);
            for center in self.lanes.values_mut() {
                *center += origin;
            }
        }
        for r in 0..self.columns.len() {
            self.pack(r, None);
        }
        // Alternate stable barycentric sweeps to untangle a fork and its
        // join. A pinned direction or fixed position outranks the heuristic.
        for _ in 0..3 {
            for r in 0..self.columns.len() {
                self.pack(r, Some(true));
            }
            for r in (0..self.columns.len()).rev() {
                self.pack(r, Some(false));
            }
        }
    }

    fn pack(&mut self, r: usize, forward: Option<bool>) {
        let g = self.graph;
        let mut keys = Vec::new();
        for &i in &self.columns[r] {
            let mut sum = 0.;
            let mut count = 0;
            if let Some(left) = forward {
                for &k in &g.incident[i] {
                    let edge = &g.edges[k];
                    let j = edge.other(i);
                    if !edge.feedback
                        && !self.attached[j]
                        && self.rank[j] != r
                        && (self.rank[j] < r) == left
                    {
                        sum += self.y[j];
                        count += 1;
                    }
                }
            }
            let barycenter = if count == 0 {
                self.y[i]
            } else {
                sum / f64::from(count)
            };
            let target = if g.nodes[i].fixed {
                g.original.nodes[i].center()[1]
            } else if let Some(tag) = g.nodes[i].lane {
                self.lanes[&tag]
            } else {
                barycenter
            };
            keys.push((i, target, barycenter));
        }
        keys.sort_by(|a, b| {
            a.1.total_cmp(&b.1)
                .then(a.2.total_cmp(&b.2))
                .then(a.0.cmp(&b.0))
        });
        // Project targets onto the required separations with the pooled
        // adjacent violators algorithm. Each pool shares a vertical shift.
        let mut offsets = vec![];
        let mut pools: Vec<(usize, f64, f64)> = vec![];
        let mut offset = 0.;
        for (idx, &(i, target, _)) in keys.iter().enumerate() {
            if idx > 0 {
                offset += self.groups[keys[idx - 1].0].below + V_GAP + self.groups[i].above;
            }
            offsets.push(offset);
            let mut weight = if g.nodes[i].fixed { 1e9 } else { 1. };
            let mut sum = weight * (target - offset);
            while let Some(&(_, s, w)) = pools.last() {
                if s / w <= sum / weight {
                    break;
                }
                pools.pop();
                sum += s;
                weight += w;
            }
            pools.push((idx + 1, sum, weight));
        }
        let mut start = 0;
        for (end, sum, weight) in pools {
            for k in start..end {
                let (i, target, _) = keys[k];
                self.y[i] = if g.nodes[i].fixed {
                    target
                } else {
                    sum / weight + offsets[k]
                };
            }
            start = end;
        }
    }

    fn separate(&mut self) {
        let g = self.graph;
        self.separate.sort_by_key(|&i| g.nodes[i].lane);
        let mut legend = Vec::new();
        let mut free = Vec::new();
        for &i in &self.separate {
            if g.nodes[i].fixed {
                [self.x[i], self.y[i]] = g.original.nodes[i].center();
            } else if !self.columns.is_empty() && g.nodes[i].note {
                legend.push(i);
            } else {
                free.push(i);
            }
        }
        let mut top = f64::INFINITY;
        let mut bottom = f64::NEG_INFINITY;
        let mut left = f64::INFINITY;
        for &i in self.columns.iter().flatten() {
            top = top.min(self.y[i] - self.groups[i].above);
            bottom = bottom.max(self.y[i] + self.groups[i].below);
            left = left.min(self.x[i] - self.groups[i].width / 2.);
        }
        if self.columns.is_empty() {
            left = 0.;
            bottom = -V_GAP;
        }
        // Unconnected headings form a small legend on the entry side. A
        // compact grid of independent cards makes no claim about their order.
        for (items, margin) in [(&legend, true), (&free, false)] {
            if items.is_empty() {
                continue;
            }
            let cols = if margin {
                items.len().div_ceil(8)
            } else {
                ((items.len() as f64 * 1.35).sqrt().ceil() as usize).min(items.len())
            };
            let mut widths = vec![0_f64; cols];
            for (k, &i) in items.iter().enumerate() {
                widths[k % cols] = widths[k % cols].max(self.groups[i].width);
            }
            let mut y = if margin { top } else { bottom + V_GAP };
            for row in items.chunks(cols) {
                let mut x = if margin {
                    left - widths.iter().sum::<f64>() - H_GAP * cols as f64
                } else {
                    left
                };
                let mut h: f64 = 0.;
                for (&i, &w) in row.iter().zip(&widths) {
                    self.x[i] = x + w / 2.;
                    self.y[i] = y + self.groups[i].above;
                    x += w + H_GAP;
                    h = h.max(self.groups[i].above + self.groups[i].below);
                }
                y += h + V_GAP;
            }
        }
    }

    fn draw(&self) -> Drawing {
        let g = self.graph;
        let mut drawing = g.original.clone();
        let mut anchored = false;
        for (i, node) in g.nodes.iter().enumerate() {
            if self.attached[i] || node.ink {
                continue;
            }
            anchored |= node.fixed;
            let rect = &mut drawing.nodes[i];
            if !node.fixed {
                rect.x = self.x[i] - rect.w / 2.;
                rect.y = self.y[i] - rect.h / 2.;
            }
            for &(j, dy) in &self.groups[i].notes {
                let note = &mut drawing.nodes[j];
                note.x = self.x[i] - note.w / 2.;
                note.y = self.y[i] + dy - note.h / 2.;
            }
        }
        // A 3,000-step chain can exceed a million units. Translate it as a
        // whole instead of folding it over or pinning every step to the edge.
        let shift = |axis: fn(&Rect) -> f64| {
            let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
            for (i, r) in drawing.nodes.iter().enumerate() {
                if !g.nodes[i].fixed {
                    low = low.min(axis(r));
                    high = high.max(axis(r));
                }
            }
            if anchored || !low.is_finite() {
                0.
            } else if high - low > BOUND {
                -0.5 * (low + high)
            } else {
                -low
            }
        };
        let dx = shift(|r| r.x);
        let dy = shift(|r| r.y);
        for (i, r) in drawing.nodes.iter_mut().enumerate() {
            if !g.nodes[i].fixed {
                r.x = ((r.x + dx) * 10.).round() / 10.;
                r.y = ((r.y + dy) * 10.).round() / 10.;
            }
        }
        finish(g, &mut drawing);
        drawing
    }

    // Consecutive A→C, B→D, C→E shortcuts cannot all pass along one
    // baseline. Try a second row for the affected steps. Both rows keep
    // increasing X and every original dependency remains in place.
    fn shortcut_rows(&self, base: &Drawing) -> Option<Drawing> {
        let mut spans = vec![false; self.columns.len()];
        for e in &self.graph.edges {
            let a = self.rank[e.from].min(self.rank[e.to]);
            let b = self.rank[e.from].max(self.rank[e.to]);
            if b == a + 2
                && !self.attached[e.from]
                && !self.attached[e.to]
                && self.columns[a..=b].iter().all(|c| c.len() == 1)
            {
                spans[a + 1] = true;
            }
        }
        if !spans.windows(2).any(|s| s[0] && s[1]) {
            return None;
        }
        let mut trial = base.clone();
        let mut i = 0;
        while i < spans.len() {
            if !spans[i] {
                i += 1;
                continue;
            }
            let first = i - 1;
            while spans[i] {
                i += 1;
            }
            if i - first < 3 {
                continue;
            }
            let columns = &self.columns[first..=i];
            let pitch = columns
                .iter()
                .map(|c| {
                    let unit = &self.groups[c[0]];
                    unit.above + unit.below + V_GAP
                })
                .fold(0., f64::max);
            for c in columns.iter().skip(1).step_by(2) {
                let node = c[0];
                if self.graph.nodes[node].fixed {
                    continue;
                }
                trial.nodes[node].y += pitch;
                for &(j, _) in &self.groups[node].notes {
                    trial.nodes[j].y += pitch;
                }
            }
        }
        finish(self.graph, &mut trial);
        Some(trial)
    }

    // Test a bypass lane on each side of a long edge. Moving an intermediate
    // step and its attached notes together can keep a shortcut or return path
    // clear without changing the graph or inventing waypoints.
    fn bypass(&self, base: &Drawing, sign: f64) -> Drawing {
        use super::geometry::Path;
        let mut trial = base.clone();
        let mut fuel = 200_000;
        let mut returns = Vec::new();
        for (k, e) in self.graph.edges.iter().enumerate() {
            if self.attached[e.from] || self.attached[e.to] {
                continue;
            }
            let a = self.rank[e.from].min(self.rank[e.to]);
            let b = self.rank[e.from].max(self.rank[e.to]);
            if b <= a + 1 {
                // In a two-way exchange, give the return its own ports.
                // Offset one endpoint so the curve clears both top edges.
                let source = &self.graph.nodes[e.from];
                let target = &self.graph.nodes[e.to];
                if e.feedback
                    && !(source.fixed && target.fixed)
                    && source.missing.is_none()
                    && target.missing.is_none()
                {
                    if trial.nodes[e.from].y == trial.nodes[e.to].y {
                        let free = if source.fixed { e.to } else { e.from };
                        trial.nodes[free].y += sign * 72.;
                        for &(j, _) in &self.groups[free].notes {
                            trial.nodes[j].y += sign * 72.;
                        }
                    }
                    returns.push(k);
                }
                continue;
            }
            let path = Path::new(
                trial.nodes[e.from],
                trial.nodes[e.to],
                trial.ports[k],
                e.label,
            );
            for &i in self.columns[a + 1..b].iter().flatten() {
                if fuel == 0 {
                    return base.clone();
                }
                fuel -= 1;
                if self.graph.nodes[i].fixed {
                    continue;
                }
                let unit = &self.groups[i];
                let [x, y] = trial.nodes[i].center();
                let mut area = Rect {
                    x: x - unit.width / 2. - 16.,
                    y: y - unit.above - 32.,
                    w: unit.width + 32.,
                    h: unit.above + unit.below + 64.,
                };
                let mut delta = 0.;
                for _ in 0..6 {
                    if path.hit(area, &mut fuel).is_none() && path.label.overlap(area).is_none() {
                        break;
                    }
                    let step = sign * (area.h * 0.5).ceil();
                    area.y += step;
                    delta += step;
                }
                if fuel == 0 {
                    return base.clone();
                }
                trial.nodes[i].y += delta;
                for &(j, _) in &unit.notes {
                    trial.nodes[j].y += delta;
                }
            }
        }
        finish(self.graph, &mut trial);
        for k in returns {
            trial.ports[k] = if sign > 0. { ("t", "t") } else { ("b", "b") };
        }
        trial
    }
}

pub(super) fn ports(a: Rect, b: Rect) -> Ports {
    let [x, y] = a.center();
    let [u, v] = b.center();
    if a.right() <= b.x {
        ("r", "l")
    } else if b.right() <= a.x {
        ("l", "r")
    } else if a.bottom() <= b.y {
        ("b", "t")
    } else if b.bottom() <= a.y {
        ("t", "b")
    } else if (u - x).abs() > (v - y).abs() {
        if u > x {
            ("r", "l")
        } else {
            ("l", "r")
        }
    } else if v > y {
        ("b", "t")
    } else {
        ("t", "b")
    }
}

// Fixed positions can be anywhere, including inside another column. Use
// their occupied Y intervals to find the nearest free position in this lane.
fn clear_y(rect: Rect, occupied: &[Rect]) -> Option<f64> {
    let intervals = || {
        occupied
            .iter()
            .filter(|r| rect.x < r.right() + 18. && r.x < rect.right() + 18.)
            .map(|r| (r.y - rect.h - 18., r.bottom() + 18.))
    };
    let y = rect.y.clamp(-BOUND, BOUND);
    if !intervals().any(|(a, b)| y > a && y < b) {
        return Some(y);
    }
    let mut runs: Vec<_> = intervals().collect();
    runs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut low = f64::NEG_INFINITY;
    let mut high = f64::NEG_INFINITY;
    for (a, b) in runs {
        if a >= high {
            if y > low && y < high {
                break;
            }
            low = a;
        }
        high = high.max(b);
    }
    let up = (low * 10.).floor() / 10.;
    let down = (high * 10.).ceil() / 10.;
    if up >= -BOUND && (down > BOUND || y - up < down - y) {
        Some(up)
    } else if down <= BOUND {
        Some(down)
    } else {
        None
    }
}

fn finish(g: &Graph, drawing: &mut Drawing) {
    let mut occupied: Vec<_> = g
        .nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.fixed)
        .map(|(i, _)| drawing.nodes[i])
        .collect();
    let mut free: Vec<_> = (0..g.nodes.len()).filter(|&i| !g.nodes[i].fixed).collect();
    free.sort_by(|&i, &j| drawing.nodes[i].y.total_cmp(&drawing.nodes[j].y));
    for i in free {
        let r = &mut drawing.nodes[i];
        if r.x.abs() > BOUND || r.y.abs() > BOUND {
            drawing.unplaced.push(i);
        }
        r.x = r.x.clamp(-BOUND, BOUND);
        if let Some(y) = clear_y(*r, &occupied) {
            r.y = y;
        } else {
            *r = g.original.nodes[i];
            if drawing.unplaced.last() != Some(&i) {
                drawing.unplaced.push(i);
            }
        }
        occupied.push(*r);
    }
    for (k, e) in g.edges.iter().enumerate() {
        let a = &g.nodes[e.from];
        let b = &g.nodes[e.to];
        if a.missing.is_some() || b.missing.is_some() || (a.fixed && b.fixed) {
            continue;
        }
        drawing.ports[k] = ports(drawing.nodes[e.from], drawing.nodes[e.to]);
    }
}

pub(super) fn propose(graph: &Graph) -> Drawing {
    let mut layers = Layers::new(graph);
    layers.separate();
    let base = layers.draw();
    if !base.unplaced.is_empty()
        || !graph
            .edges
            .iter()
            .any(|e| e.feedback || layers.rank[e.from].abs_diff(layers.rank[e.to]) > 1)
    {
        return base;
    }
    let Some(mut best_cost) = diagnostics::score(graph, &base) else {
        return base;
    };
    if best_cost == 0 {
        return base;
    }
    let mut best = base.clone();
    for trial in layers
        .shortcut_rows(&base)
        .into_iter()
        .chain([1., -1.].into_iter().map(|sign| layers.bypass(&base, sign)))
    {
        if trial.unplaced.is_empty() {
            if let Some(cost) = diagnostics::score(graph, &trial) {
                if cost < best_cost {
                    best = trial;
                    best_cost = cost;
                    if cost == 0 {
                        break;
                    }
                }
            }
        }
    }
    best
}
