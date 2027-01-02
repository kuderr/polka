//! Flowing document view. Preserve paragraph, drawing and table order without
//! attempting to reproduce Word pagination.
use super::{excerpt, package::Links, xml::Node, Package, POSTER_ROWS};
use anyhow::{ensure, Context, Result};
use serde::Serialize;

const DOCUMENT: &str = "word/document.xml";
const POSTER_BLOCKS: usize = 8;

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub(super) enum Block {
    Text { text: String, level: u8 },
    Image { image: usize, alt: String },
    Table { rows: Vec<Vec<String>> },
}

fn flush(out: &mut Vec<Block>, text: &mut String, level: u8, poster: bool) {
    if !text.trim().is_empty() {
        if poster {
            text.truncate(excerpt(text, 1024).len());
        }
        out.push(Block::Text {
            text: std::mem::take(text),
            level,
        });
    }
    text.clear();
}

// Runs can be nested in hyperlinks, fields or content controls. A link
// contributes its label only. Field instructions and deleted text stay out.
fn run(
    node: &Node,
    text: &mut String,
    level: u8,
    out: &mut Vec<Block>,
    package: &mut Package,
    rels: &Links,
) -> Result<()> {
    ensure!(out.len() < 5_000, "too many blocks");
    match node.name.as_str() {
        "t" => text.push_str(&node.text),
        "tab" => text.push('\t'),
        "br" | "cr" => text.push('\n'),
        "drawing" => {
            // A paragraph before the drawing may fill the last visible block.
            if package.poster && out.len() + 1 == POSTER_BLOCKS && !text.trim().is_empty() {
                flush(out, text, level, true);
                return Ok(());
            }
            if let Some(image) = package.image(node, rels) {
                flush(out, text, level, package.poster);
                let alt = node
                    .find("docPr")
                    .and_then(|n| n.attr("descr"))
                    .unwrap_or_default()
                    .to_owned();
                out.push(Block::Image { image, alt });
            }
        }
        "del" | "moveFrom" | "Fallback" | "pPr" | "rPr" | "object" => {}
        "r" if node.path(&["rPr", "vanish"]).is_some() => {}
        _ => {
            for child in &node.children {
                if package.poster && out.len() >= POSTER_BLOCKS {
                    break;
                }
                run(child, text, level, out, package, rels)?;
            }
        }
    }
    Ok(())
}

fn body(
    node: &Node,
    out: &mut Vec<Block>,
    cells: &mut usize,
    package: &mut Package,
    rels: &Links,
) -> Result<()> {
    ensure!(out.len() < 5_000, "too many blocks");
    match node.name.as_str() {
        "p" => {
            let style = node
                .path(&["pPr", "pStyle"])
                .and_then(|s| s.attr("val"))
                .unwrap_or_default()
                .to_ascii_lowercase();
            let level = match style.as_str() {
                "title" | "heading1" => 1,
                "heading2" | "subtitle" => 2,
                name if name.starts_with("heading") => 3,
                _ => 0,
            };
            let mut text = String::new();
            run(node, &mut text, level, out, package, rels)?;
            flush(out, &mut text, level, package.poster);
        }
        "tbl" => {
            let mut rows = Vec::new();
            for row in node.each("tr") {
                if package.poster && rows.len() >= POSTER_ROWS {
                    break;
                }
                if package.poster && row.path(&["trPr", "hidden"]).is_some() {
                    continue;
                }
                let mut values = Vec::new();
                for cell in row.each("tc") {
                    if package.poster && values.len() >= 12 {
                        break;
                    }
                    *cells += 1;
                    ensure!(*cells <= 10_000 && values.len() < 256, "table size");
                    let mut value = cell
                        .each("p")
                        .map(|p| p.paragraph(package.poster))
                        .collect::<Vec<_>>()
                        .join("\n");
                    if package.poster {
                        value.truncate(excerpt(&value, 128).len());
                    }
                    values.push(value);
                }
                if !values.is_empty() {
                    rows.push(values);
                }
            }
            if !rows.is_empty() {
                out.push(Block::Table { rows });
            }
        }
        "body" | "sdt" | "sdtContent" | "customXml" | "ins" | "moveTo" => {
            for child in &node.children {
                if package.poster && out.len() >= POSTER_BLOCKS {
                    break;
                }
                body(child, out, cells, package, rels)?;
            }
        }
        _ => (),
    }
    Ok(())
}

pub(super) fn read(package: &mut Package) -> Result<Vec<Block>> {
    let root = package.xml(DOCUMENT)?;
    let rels = package.links(DOCUMENT)?;
    let mut blocks = Vec::new();
    body(
        root.child("body").context("no body")?,
        &mut blocks,
        &mut 0,
        package,
        &rels,
    )?;
    ensure!(!blocks.is_empty(), "no readable document content");
    Ok(blocks)
}
