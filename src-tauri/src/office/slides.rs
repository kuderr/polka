//! PresentationML preview. Draw in document order and preserve slide geometry.
//! Measurements are in the package's EMUs until the UI scales to its viewport.
use super::{package::Links, xml::Node, Package};
use crate::store::MB;
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use std::collections::HashMap;

const PRESENTATION: &str = "ppt/presentation.xml";
const POINT: f64 = 12700.;
type Bounds = [f64; 4];
type Layout = HashMap<String, Bounds>;
type Palette = HashMap<String, String>;

#[derive(Serialize)]
pub(super) struct Deck {
    width: f64,
    height: f64,
    slides: Vec<Slide>,
}

#[derive(Serialize)]
struct Slide {
    background: Option<String>,
    image: Option<usize>,
    shapes: Vec<Shape>,
}

#[derive(Serialize)]
struct Shape {
    bounds: Bounds,
    inset: Bounds,
    angle: f64,
    image: Option<usize>,
    fill: Option<String>,
    oval: bool,
    anchor: &'static str,
    lines: Vec<Line>,
}

#[derive(Serialize)]
struct Line {
    text: String,
    size: f64,
    bold: bool,
    italic: bool,
    serif: bool,
    align: &'static str,
    color: Option<String>,
}

fn number(node: &Node, key: &str) -> Option<f64> {
    Some(f64::from(node.attr(key)?.parse::<i32>().ok()?))
}

fn rect(t: &Node, off: &str, ext: &str) -> Option<Bounds> {
    let p = t.child(off)?;
    let dim = t.child(ext)?;
    let w = number(dim, "cx")?;
    let h = number(dim, "cy")?;
    (w > 0. && h > 0.).then_some([number(p, "x")?, number(p, "y")?, w, h])
}

fn placeholder(node: &Node) -> Option<&Node> {
    node.path(&["nvSpPr", "nvPr", "ph"])
        .or_else(|| node.path(&["nvPicPr", "nvPr", "ph"]))
}

// Most standard title and content boxes inherit their position by index.
// Cache just those rectangles, never the template text.
fn layout(root: &Node) -> Layout {
    let mut result = Layout::new();
    if let Some(tree) = root.path(&["cSld", "spTree"]) {
        for node in tree.each("sp") {
            let Some(ph) = placeholder(node) else {
                continue;
            };
            let index = ph.attr("idx").unwrap_or("0");
            if let Some(bounds) = node
                .path(&["spPr", "xfrm"])
                .and_then(|t| rect(t, "off", "ext"))
            {
                if index.len() <= 16 && result.len() < 128 {
                    result.insert(index.to_owned(), bounds);
                }
            }
        }
    }
    result
}

fn rgb(node: &Node) -> Option<String> {
    let value = node
        .child("srgbClr")
        .and_then(|n| n.attr("val"))
        .or_else(|| node.child("sysClr")?.attr("lastClr"))?;
    (value.len() == 6 && value.bytes().all(|b| b.is_ascii_hexdigit())).then(|| format!("#{value}"))
}

fn theme(package: &mut Package, rels: &Links) -> Result<Palette> {
    let mut colors = Palette::new();
    if let Some(path) = rels.first("theme") {
        let root = package.xml(path)?;
        if let Some(scheme) = root.path(&["themeElements", "clrScheme"]) {
            for color in &scheme.children {
                if let Some(value) = rgb(color) {
                    colors.insert(color.name.clone(), value);
                }
            }
        }
    }
    Ok(colors)
}

fn color(node: &Node, palette: &Palette) -> Option<String> {
    if node
        .find("alpha")
        .is_some_and(|a| a.attr("val") == Some("0"))
    {
        return None;
    }
    if let Some(value) = rgb(node) {
        return Some(value);
    }
    let key = match node.child("schemeClr")?.attr("val")? {
        "bg1" => "lt1",
        "bg2" => "lt2",
        "tx1" => "dk1",
        "tx2" => "dk2",
        key => key,
    };
    palette.get(key).cloned()
}

fn line(p: &Node, title: bool, palette: &Palette) -> Option<Line> {
    let mut text = p.plain();
    if text.trim().is_empty() {
        return None;
    }
    let style = p.find("rPr").or_else(|| p.find("defRPr"));
    let attr = |name| style.and_then(|r| r.attr(name));
    let props = p.child("pPr");
    let align = match props.and_then(|n| n.attr("algn")) {
        Some("ctr") => "center",
        Some("r") => "right",
        _ => "left",
    };
    if props.is_some_and(|n| n.child("buChar").is_some()) {
        text.insert_str(0, "• ");
    }
    let size = style
        .and_then(|r| number(r, "sz"))
        .map(|sz| (sz / 100.).clamp(4., 400.))
        .unwrap_or(if title { 36. } else { 18. })
        * POINT;
    Some(Line {
        text,
        size,
        align,
        bold: matches!(attr("b"), Some("1" | "true")) || title && attr("b").is_none(),
        italic: matches!(attr("i"), Some("1" | "true")),
        serif: matches!(
            style
                .and_then(|r| r.child("latin"))
                .and_then(|n| n.attr("typeface")),
            Some(
                "Times New Roman"
                    | "Georgia"
                    | "Cambria"
                    | "Garamond"
                    | "Palatino"
                    | "Book Antiqua"
            )
        ),
        color: style
            .and_then(|n| n.child("solidFill"))
            .and_then(|n| color(n, palette)),
    })
}

#[derive(Default)]
struct Budget {
    shapes: usize,
    lines: usize,
    text: usize,
}

struct Canvas<'a> {
    width: f64,
    height: f64,
    palette: &'a Palette,
    layout: &'a Layout,
    rels: &'a Links,
    shapes: Vec<Shape>,
    budget: &'a mut Budget,
}

// [x,y,sx,sy] maps a group's internal coordinates into slide coordinates.
fn transform([x, y, w, h]: Bounds, [dx, dy, sx, sy]: Bounds) -> Bounds {
    [x * sx + dx, y * sy + dy, w * sx, h * sy]
}

impl Canvas<'_> {
    fn draw(&mut self, tree: &Node, group: Bounds, package: &mut Package) -> Result<()> {
        for node in &tree.children {
            if package.poster
                && node.children.iter().any(|props| {
                    props.name.starts_with("nv")
                        && matches!(
                            props.child("cNvPr").and_then(|n| n.attr("hidden")),
                            Some("1" | "true" | "on")
                        )
                })
            {
                continue;
            }
            match node.name.as_str() {
                "grpSp" => {
                    let mut next = group;
                    if let Some(t) = node.path(&["grpSpPr", "xfrm"]) {
                        if let (Some(outer), Some([ox, oy, ow, oh])) =
                            (rect(t, "off", "ext"), rect(t, "chOff", "chExt"))
                        {
                            let [x, y, w, h] = transform(outer, group);
                            next = [x - ox * w / ow, y - oy * h / oh, w / ow, h / oh];
                            ensure!(next.iter().all(|v| v.abs() < 1e13), "group scale");
                        }
                    }
                    self.draw(node, next, package)?;
                    continue;
                }
                "sp" | "pic" | "graphicFrame" => (),
                _ => continue,
            }
            ensure!(
                self.shapes.len() < 400 && self.budget.shapes < 6_000,
                "too many shapes"
            );
            let ph = placeholder(node);
            let title = matches!(ph.and_then(|n| n.attr("type")), Some("title" | "ctrTitle"));
            let body = node.child("txBody");
            let mut lines = Vec::new();
            if let Some(text) = body {
                lines.extend(text.each("p").filter_map(|p| line(p, title, self.palette)));
            } else if let Some(table) = node.path(&["graphic", "graphicData", "tbl"]) {
                for row in table.each("tr") {
                    let text = row
                        .each("tc")
                        .map(Node::plain)
                        .collect::<Vec<_>>()
                        .join("\t");
                    lines.push(Line {
                        text,
                        size: 14. * POINT,
                        bold: lines.is_empty(),
                        italic: false,
                        serif: false,
                        align: "left",
                        color: None,
                    });
                }
            }
            self.budget.lines += lines.len();
            self.budget.text += lines.iter().map(|l| l.text.len()).sum::<usize>();
            ensure!(
                self.budget.lines <= 12_000 && self.budget.text <= 2 * MB,
                "too much text"
            );

            let fill = node
                .path(&["spPr", "solidFill"])
                .and_then(|n| color(n, self.palette));
            let image = node
                .child("blipFill")
                .or_else(|| node.path(&["spPr", "blipFill"]))
                .and_then(|n| package.image(n, self.rels));
            if lines.is_empty() && image.is_none() && fill.is_none() {
                continue;
            }
            let t = node.path(&["spPr", "xfrm"]).or_else(|| node.child("xfrm"));
            let bounds = t
                .and_then(|n| rect(n, "off", "ext"))
                .map(|b| transform(b, group))
                .or_else(|| self.layout.get(ph?.attr("idx").unwrap_or("0")).copied())
                .unwrap_or_else(|| {
                    let (y, h) = if title { (0.05, 0.18) } else { (0.25, 0.7) };
                    [
                        self.width * 0.06,
                        self.height * y,
                        self.width * 0.88,
                        self.height * h,
                    ]
                });
            let [x, y, w, h] = bounds;
            ensure!(
                x.abs() <= 8. * self.width
                    && y.abs() <= 8. * self.height
                    && w <= 16. * self.width
                    && h <= 16. * self.height,
                "shape size"
            );
            let angle = t.and_then(|n| number(n, "rot")).unwrap_or_default() / 60000.;
            let oval = node
                .path(&["spPr", "prstGeom"])
                .and_then(|n| n.attr("prst"))
                == Some("ellipse");
            let props = body.and_then(|n| n.child("bodyPr"));
            let pad = |key, default| {
                props
                    .and_then(|n| number(n, key))
                    .unwrap_or(default)
                    .clamp(0., self.width / 4.)
            };
            let inset = if lines.is_empty() {
                [0.; 4]
            } else {
                [
                    pad("tIns", 45720.),
                    pad("rIns", 91440.),
                    pad("bIns", 45720.),
                    pad("lIns", 91440.),
                ]
            };
            let anchor = match props.and_then(|n| n.attr("anchor")) {
                Some("b") => "end",
                Some("ctr") => "center",
                _ => "start",
            };
            self.budget.shapes += 1;
            self.shapes.push(Shape {
                bounds,
                inset,
                angle,
                image,
                fill,
                oval,
                anchor,
                lines,
            });
        }
        Ok(())
    }
}

pub(super) fn read(package: &mut Package) -> Result<Deck> {
    let root = package.xml(PRESENTATION)?;
    let size = root.child("sldSz").context("slide size")?;
    let width = number(size, "cx").context("slide width")?;
    let height = number(size, "cy").context("slide height")?;
    ensure!(
        (500_000.0..=60_000_000.).contains(&width) && (0.2..=5.).contains(&(width / height)),
        "slide aspect"
    );
    let rels = package.links(PRESENTATION)?;
    let palette = theme(package, &rels)?;
    let mut layouts = HashMap::new();
    let empty = Layout::new();
    let mut budget = Budget::default();
    let mut slides = Vec::new();
    for id in root.child("sldIdLst").context("slide list")?.each("sldId") {
        let path = rels.target(id.link(), "slide").context("missing slide")?;
        ensure!(
            path.starts_with("ppt/slides/") && path.ends_with(".xml") && slides.len() < 240,
            "slide limit"
        );
        let sld = package.xml(path)?;
        // Never replace a hidden title slide with a later slide on the shelf.
        ensure!(
            !package.poster || !matches!(sld.attr("show"), Some("0" | "false" | "off")),
            "hidden first slide"
        );
        let content = sld.child("cSld").context("slide content")?;
        let links = package.links(path)?;
        let template = if let Some(part) = links.first("slideLayout") {
            if !layouts.contains_key(part) {
                layouts.insert(part.to_owned(), layout(&package.xml(part)?));
            }
            &layouts[part]
        } else {
            &empty
        };
        let bg = content.path(&["bg", "bgPr"]);
        let background = bg
            .and_then(|b| b.child("solidFill"))
            .and_then(|n| color(n, &palette));
        let image = bg
            .and_then(|b| b.child("blipFill"))
            .and_then(|n| package.image(n, &links));
        let mut canvas = Canvas {
            width,
            height,
            palette: &palette,
            layout: template,
            rels: &links,
            shapes: Vec::new(),
            budget: &mut budget,
        };
        canvas.draw(
            content.child("spTree").context("slide tree")?,
            [0., 0., 1., 1.],
            package,
        )?;
        slides.push(Slide {
            background,
            image,
            shapes: canvas.shapes,
        });
        if package.poster {
            break;
        }
    }
    ensure!(!slides.is_empty(), "no slides");
    Ok(Deck {
        width,
        height,
        slides,
    })
}
