//! Sheets in workbook order. Only cached values are read. Never evaluate
//! formulas, load linked workbooks or interpret strings as markup.
use super::{xml::Node, Package};
use crate::store::MB;
use anyhow::{ensure, Context, Result};
use serde::Serialize;

const BOOK: &str = "xl/workbook.xml";
const COLUMNS: usize = 512;

#[derive(Serialize)]
pub(super) struct Sheet {
    name: String,
    rows: Vec<Vec<String>>,
}

#[derive(Default)]
struct Budget {
    rows: usize,
    cells: usize,
    bytes: usize,
}

fn column(reference: &str, row: usize) -> Result<usize> {
    let (letters, digits) = reference.split_at(
        reference
            .bytes()
            .take_while(u8::is_ascii_alphabetic)
            .count(),
    );
    ensure!(
        (1..=3).contains(&letters.len()) && digits.parse::<usize>()? == row,
        "bad reference"
    );
    Ok(letters.bytes().fold(0, |col, b| {
        col * 26 + (b.to_ascii_uppercase() - b'A' + 1) as usize
    }))
}

fn hidden(node: &Node) -> bool {
    matches!(node.attr("hidden"), Some("1" | "true"))
}

fn values(root: &Node, strings: &[String], budget: &mut Budget) -> Result<Vec<Vec<String>>> {
    ensure!(root.name == "worksheet", "wrong sheet type");
    let mut masked = [false; COLUMNS];
    if let Some(cols) = root.child("cols") {
        for col in cols.each("col").filter(|c| hidden(c)) {
            let from = col.attr("min").context("column")?.parse::<usize>()?;
            let to = col.attr("max").context("column")?.parse::<usize>()?;
            if (1..=COLUMNS).contains(&from) && to >= from {
                masked[from - 1..to.min(COLUMNS)].fill(true);
            }
        }
    }

    let mut rows = Vec::new();
    let mut previous = 0;
    for row in root
        .child("sheetData")
        .context("no sheet data")?
        .each("row")
    {
        let line = row
            .attr("r")
            .map(str::parse::<usize>)
            .transpose()?
            .unwrap_or(previous + 1);
        ensure!(line > previous && line <= 1_048_576, "row order");
        previous = line;
        if hidden(row) {
            continue;
        }
        let mut cells = Vec::new();
        let mut position = 0;
        for cell in row.each("c") {
            let col = match cell.attr("r") {
                Some(r) => column(r, line)?,
                None => position + 1,
            };
            ensure!(col > position, "cell order");
            position = col;
            let stored = cell.child("v").map(|v| v.text.as_str()).unwrap_or_default();
            let inline;
            let value = match cell.attr("t") {
                Some("inlineStr") => {
                    inline = cell.child("is").map(Node::plain).unwrap_or_default();
                    inline.as_str()
                }
                Some("s") if !stored.is_empty() => strings
                    .get(stored.parse::<usize>()?)
                    .context("unknown string")?
                    .as_str(),
                Some("b") if stored == "1" => "TRUE",
                Some("b") if stored == "0" => "FALSE",
                _ => stored,
            };
            if value.is_empty() {
                continue;
            }
            ensure!(col <= COLUMNS && line <= 10_000, "sheet dimensions");
            if masked[col - 1] {
                continue;
            }
            // Charge for every copy of a shared string and every padded cell
            // before allocating, including gaps in sparsely populated sheets.
            budget.bytes += value.len();
            budget.cells += col - cells.len();
            ensure!(
                budget.bytes <= 2 * MB && budget.cells <= 100_000,
                "cell budget"
            );
            cells.resize_with(col - 1, String::new);
            cells.push(value.to_owned());
        }
        if !cells.is_empty() {
            budget.rows += line - rows.len();
            ensure!(budget.rows <= 20_000, "row budget");
            rows.resize_with(line - 1, Vec::new);
            rows.push(cells);
        }
    }
    Ok(rows)
}

pub(super) fn read(package: &mut Package) -> Result<Vec<Sheet>> {
    let book = package.xml(BOOK)?;
    let rels = package.links(BOOK)?;
    let strings = match rels.first("sharedStrings") {
        Some(path) => package
            .xml(path)?
            .each("si")
            .map(Node::plain)
            .collect::<Vec<_>>(),
        None => Vec::new(),
    };
    let mut budget = Budget::default();
    let mut result = Vec::new();
    for sheet in book.child("sheets").context("sheets")?.each("sheet") {
        if sheet.attr("state").is_some_and(|s| s != "visible") {
            continue;
        }
        let Some(path) = rels.target(sheet.link(), "worksheet") else {
            continue;
        };
        ensure!(
            path.starts_with("xl/worksheets/") && path.ends_with(".xml") && result.len() < 64,
            "invalid sheet"
        );
        let name = sheet.attr("name").context("name")?;
        ensure!(name.len() <= 256, "sheet name");
        result.push(Sheet {
            name: name.to_owned(),
            rows: values(&package.xml(path)?, &strings, &mut budget)?,
        });
    }
    ensure!(!result.is_empty(), "no worksheets");
    Ok(result)
}
