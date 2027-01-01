//! Offline MCP PNGs. Only the already-authorized snapshot enters this module.
//! Rasterization, text layout and compression run after releasing the DB lock.
mod canvas;
mod fonts;
#[cfg(test)]
mod tests;

use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use rmcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

use canvas::{Canvas, Legend};

#[derive(Debug, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RenderBoard {
    /// Live board ID from library_overview.
    #[schemars(range(min = 1))]
    pub(super) id: i64,
    /// Optional guard against switching libraries.
    pub(super) generation: Option<String>,
    /// Optional guard against a board edit since read_board.
    pub(super) expected_version: Option<i64>,
    /// Restrict to a direction pinned on this board before cropping.
    #[schemars(range(min = 1))]
    pub(super) tag_id: Option<i64>,
    /// Overview emphasizes titles. Detail adds text previews. Crops default to detail.
    mode: Option<Mode>,
    /// Defaults to light.
    theme: Option<Theme>,
    /// Crop in board coordinates. Mutually exclusive with node_ids.
    region: Option<Region>,
    /// Fit just these blocks and their internal connections. Pass one ID to inspect a block.
    #[schemars(length(min = 1, max = 3000))]
    node_ids: Option<Vec<String>>,
    /// Requested pixels per board unit, 0.001 to 4. Fitted down to the image limits.
    #[schemars(range(min = 0.001, max = 4.0))]
    scale: Option<f64>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct Region {
    #[schemars(range(min = -1_500_000, max = 1_500_000))]
    x: f64,
    #[schemars(range(min = -1_500_000, max = 1_500_000))]
    y: f64,
    #[schemars(range(min = 1, max = 3_000_000))]
    width: f64,
    #[schemars(range(min = 1, max = 3_000_000))]
    height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Overview,
    Detail,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
enum Theme {
    #[default]
    Light,
    Dark,
}

pub(super) fn run(snapshot: Value, tool: &str, args: &Value) -> Result<Value> {
    ensure!(tool == "render_board", "Неизвестный инструмент MCP");
    let request = RenderBoard::deserialize(args)?;
    render(snapshot, request)
}

const BAD_BLOCK: &str = "Некорректный элемент доски";
const TOO_COMPLEX: &str = "Для такого изображения выберите меньшую область или масштаб";
const MAX_PNG: usize = 4 * 1024 * 1024;
type Curve = [[f64; 2]; 4];

fn field<'a>(object: &'a Value, key: &str) -> &'a str {
    object[key].as_str().unwrap_or_default()
}

impl Region {
    fn block(n: &Value) -> Result<Self> {
        let r = Self {
            x: n["x"].as_f64().context(BAD_BLOCK)?,
            y: n["y"].as_f64().context(BAD_BLOCK)?,
            width: n["w"].as_f64().context(BAD_BLOCK)?,
            height: n["h"].as_f64().context(BAD_BLOCK)?,
        };
        ensure!(
            r.x.abs() <= 1e6
                && r.y.abs() <= 1e6
                && (1.0..=16384.0).contains(&r.width)
                && (1.0..=16384.0).contains(&r.height),
            BAD_BLOCK
        );
        Ok(r)
    }

    fn rect(self) -> [f64; 4] {
        [self.x, self.y, self.width, self.height]
    }

    fn extend(&mut self, r: Self) {
        let x = self.x.min(r.x);
        let y = self.y.min(r.y);
        self.width = (self.x + self.width).max(r.x + r.width) - x;
        self.height = (self.y + self.height).max(r.y + r.height) - y;
        self.x = x;
        self.y = y;
    }

    fn padded(self, pad: f64) -> Self {
        Self {
            x: self.x - pad,
            y: self.y - pad,
            width: self.width + 2. * pad,
            height: self.height + 2. * pad,
        }
    }

    fn intersects(&self, other: Self) -> bool {
        self.x < other.x + other.width
            && self.x + self.width > other.x
            && self.y < other.y + other.height
            && self.y + self.height > other.y
    }
}

impl RenderBoard {
    fn selection(&self) -> Result<Option<HashSet<&str>>> {
        ensure!(
            self.region.is_none() || self.node_ids.is_none(),
            "Укажите только один параметр, region или node_ids"
        );
        if let Some(r) = self.region {
            ensure!(
                r.x.abs() <= 1.5e6
                    && r.y.abs() <= 1.5e6
                    && (1.0..=3e6).contains(&r.width)
                    && (1.0..=3e6).contains(&r.height),
                "Проверьте координаты и размеры области доски"
            );
        }
        if let Some(scale) = self.scale {
            ensure!(
                (0.001..=4.0).contains(&scale),
                "Укажите масштаб от 0,001 до 4"
            );
        }
        let Some(ids) = &self.node_ids else {
            return Ok(None);
        };
        let mut selected = HashSet::new();
        ensure!(
            (1..=3000).contains(&ids.len())
                && ids
                    .iter()
                    .all(|id| !id.is_empty() && id.len() <= 72 && selected.insert(id.as_str())),
            "Укажите от 1 до 3000 разных блоков"
        );
        Ok(Some(selected))
    }
}

fn render(snapshot: Value, req: RenderBoard) -> Result<Value> {
    let selected = req.selection()?;
    let mode = req
        .mode
        .unwrap_or(if selected.is_some() || req.region.is_some() {
            Mode::Detail
        } else {
            Mode::Overview
        });
    let theme = req.theme.unwrap_or_default();
    let scene = &snapshot["scene"];
    let nodes = scene["nodes"].as_array().context(BAD_BLOCK)?;
    let edges = scene["edges"].as_array().context(BAD_BLOCK)?;
    ensure!(nodes.len() <= 3000 && edges.len() <= 5000, BAD_BLOCK);
    let mut by_id = HashMap::new();
    let mut bounds: Option<Region> = None;
    let mut common = false;
    for node in nodes {
        let id = field(node, "id");
        if selected.as_ref().is_some_and(|s| !s.contains(id)) {
            continue;
        }
        let rect = Region::block(node)?;
        by_id.insert(id, rect);
        bounds.get_or_insert(rect).extend(rect);
        common |= node["common"] == true
            && node["unavailable"] != true
            && node["link_unavailable"] != true;
    }
    ensure!(
        !selected.is_some_and(|s| s.len() != by_id.len()),
        "Блок не найден в выбранной области доски"
    );
    let mut wires = Vec::new();
    for edge in edges {
        let (Some(a), Some(b)) = (by_id.get(field(edge, "from")), by_id.get(field(edge, "to")))
        else {
            continue;
        };
        let curve =
            super::layout::wire_curve(a.rect(), b.rect(), field(edge, "start"), field(edge, "end"));
        // Backward-facing ports can push part of a curve outside both blocks.
        if let Some(b) = bounds.as_mut() {
            if let Some(path) = canvas::curve_path(curve) {
                let r = path.compute_tight_bounds().unwrap_or(path.bounds());
                b.extend(Region {
                    x: r.x() as f64,
                    y: r.y() as f64,
                    width: r.width() as f64,
                    height: r.height() as f64,
                });
            }
        }
        wires.push((edge, curve));
    }

    let mut region = req.region.unwrap_or_else(|| {
        bounds.map(|b| b.padded(72.)).unwrap_or(Region {
            x: 0.,
            y: 0.,
            width: 480.,
            height: 240.,
        })
    });
    let pins = canvas::pins(scene);
    let fonts = fonts::Fonts::new();
    // Fit a full, wrapping legend above auto-framed content. Explicit crops
    // stay exact and still receive the complete legend in metadata.
    let legend = (req.region.is_none() && !pins.is_empty())
        .then(|| Legend::fit(&mut region, &pins, common, &fonts));
    let (side, preferred) = if mode == Mode::Overview {
        (2048_f64, 1.5)
    } else {
        (3072_f64, 2.)
    };
    let scale = req
        .scale
        .unwrap_or(preferred)
        .min(side / region.width)
        .min(side / region.height)
        .min((3_000_000.0 / (region.width * region.height)).sqrt());
    let mut canvas = Canvas::new(region, scale, theme, mode, &pins, fonts)?;
    let mut edge_count = 0;
    for (edge, curve) in wires {
        edge_count += usize::from(canvas.wire(edge, curve)?);
    }
    let mut node_count = 0;
    for node in nodes {
        if let Some(&rect) = by_id.get(field(node, "id")) {
            if region.intersects(rect) {
                canvas.node(node, rect)?;
                node_count += 1;
            }
        }
    }
    if let Some(legend) = legend {
        canvas.legend(legend)?;
    }
    let png = canvas.encode()?;
    ensure!(png.len() <= MAX_PNG, TOO_COMPLEX);
    let mut response = json!({
        "id": snapshot["id"], "generation": snapshot["generation"], "version": snapshot["version"],
        "region": region, "scale": scale, "width": canvas.width(), "height": canvas.height(),
        "theme": theme, "mode": mode, "node_count": node_count, "edge_count": edge_count,
        "tag_id": req.tag_id, "pins": pins
    });
    response["png_base64"] = Value::String(STANDARD.encode(png));
    Ok(response)
}
