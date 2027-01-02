use super::*;
use crate::store::{generation, Library};
use serde_json::{json, Value};
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

fn archive(parts: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn doc(body: &str) -> Vec<u8> {
    archive(&[
        ("_rels/.rels", br#"<Relationships><Relationship Id="root" Type="r/officeDocument" Target="word/document.xml"/></Relationships>"#),
        ("word/document.xml",format!("<w:document><w:body>{body}</w:body></w:document>").as_bytes())
    ])
}

#[test]
fn paragraphs_keep_text_and_ignore_instructions_and_deletions() -> Result<()> {
    let file = doc(
        r#"<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>A &amp; B</w:t><w:tab/><w:t>&#x4E2D;</w:t></w:r></w:p>
        <w:p><w:r><w:instrText>URL</w:instrText><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink><w:r><w:t>this</w:t></w:r></w:hyperlink><w:del><w:r><w:t>gone</w:t></w:r></w:del></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>one</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"#,
    );
    let parsed = serde_json::to_value(parse(&file, "docx")?)?;
    assert_eq!(
        parsed["blocks"],
        json!([
            {"kind":"text","level":1,"text":"A & B\t中"},
            {"kind":"text","level":0,"text":"See this"},
            {"kind":"table","rows":[["one"]]}
        ])
    );
    assert!(parse(&file, "docm").is_err());
    assert!(parse(&file, "xlsx").is_err());
    Ok(())
}

#[test]
fn package_is_bounded_and_invalid_xml_fails_closed() {
    assert!(parse(b"not an archive", "pptx").is_err());
    let mut bytes = doc("<p><t>Hello</t></p>");
    bytes.pop();
    assert!(parse(&bytes, "docx").is_err());
    assert!(Package::open(&archive(&[("../outside", b"a")])).is_err());
    // The writer refuses duplicates, so change both local and directory names.
    let mut repeated = archive(&[("part1", b"1"), ("part2", b"2")]);
    while let Some(at) = repeated.windows(5).position(|w| w == b"part2") {
        repeated[at + 4] = b'1';
    }
    assert!(Package::open(&repeated).is_err());
    let mut declared = doc("<p><t>Hello</t></p>");
    let count = declared.len() - 22 + 8;
    declared[count..count + 4].copy_from_slice(&[0x01, 0x10, 0x01, 0x10]);
    assert!(Package::open(&declared).is_err());
    let big = archive(&[("_rels/.rels", &vec![b' '; 6 * MB + 1])]);
    assert!(parse(&big, "pptx").is_err());
    for bytes in [
        "<!DOCTYPE f [<!ENTITY x SYSTEM 'file:///no'>]><f>&x;</f>",
        "<f>&entity;</f>",
        "<x/> <y/>",
        "<x><x></x>",
        "<x><a></x>",
        &"<x>".repeat(65),
        &format!("<root>{}</root>", "<a/>".repeat(128_000)),
    ] {
        assert!(xml::parse(bytes.as_bytes()).is_err());
    }
}

#[test]
fn only_embedded_rasters_survive_relationships() -> Result<()> {
    let mut img = Cursor::new(Vec::new());
    image::RgbImage::new(4, 4).write_to(&mut img, image::ImageFormat::Png)?;
    let bytes = archive(&[
        (
            "ppt/slides/_rels/slide1.xml.rels",
            br#"<Relationships>
          <Relationship Id="a" Type="r/image" Target="../media/a.png"/>
          <Relationship Id="b" Type="r/image" Target="../../../../private"/>
          <Relationship Id="c" Type="r/image" Target="file:///ignored"/>
          <Relationship Id="d" Type="r/image" Target="../media/b.png"/>
          <Relationship Id="e" Type="r/image" Target="../media/a.png" TargetMode="External"/>
          <Relationship Id="f" Type="r/image" Target="//host/share"/>
          <Relationship Id="g" Type="r/hyperlink" Target="../media/a.png"/>
          <Relationship Id="h" Type="r/image" Target="https://example.invalid/x"/>
        </Relationships>"#,
        ),
        ("ppt/media/a.png", img.get_ref()),
        ("ppt/media/b.png", b"<svg><script>alert()</script></svg>"),
    ]);
    let mut pack = Package::open(&bytes)?;
    let links = pack.links("ppt/slides/slide1.xml")?;
    for id in ["a", "b", "c", "d", "e", "f", "g", "h", "a"] {
        let blip = xml::parse(format!(r#"<blip r:embed="{id}" />"#).as_bytes())?;
        assert_eq!(pack.image(&blip, &links), (id == "a").then_some(0));
    }
    assert_eq!(pack.images.len(), 1);
    assert!(pack.images[0].starts_with("data:image/"));
    Ok(())
}

fn workbook(sheet: &str, shared: &str) -> Vec<u8> {
    archive(&[
        ("_rels/.rels",br#"<Relationships><Relationship Id="r" Type="r/officeDocument" Target="xl/workbook.xml"/></Relationships>"#),
        ("xl/workbook.xml",br#"<workbook><sheets><sheet name="Skip" state="hidden" r:id="h"/><sheet name="Read" r:id="s"/></sheets></workbook>"#),
        ("xl/_rels/workbook.xml.rels",br#"<Relationships><Relationship Id="s" Type="r/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="t" Type="r/sharedStrings" Target="sharedStrings.xml"/></Relationships>"#),
        ("xl/sharedStrings.xml",format!("<sst><si><t>{shared}</t></si></sst>").as_bytes()),
        ("xl/worksheets/sheet1.xml",format!("<worksheet><sheetData>{sheet}</sheetData></worksheet>").as_bytes())
    ])
}

#[test]
fn sheets_preserve_sparse_coordinates_and_only_cached_values() -> Result<()> {
    let bytes = workbook(
        r#"<row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2"><f>1+1</f><v>2</v></c><c r="D2"><f>HYPERLINK()</f></c><c r="E2" t="inlineStr"><is><t>007</t></is></c></row><row r="3" hidden="1"><c r="A3"><v>1</v></c></row>"#,
        "Label",
    );
    let file = serde_json::to_value(parse(&bytes, "xlsx")?)?;
    assert_eq!(
        file["sheets"],
        json!([{"name":"Read", "rows":[[],["","Label","2","","007"]]}])
    );
    Ok(())
}

#[test]
fn workbook_rejects_large_dimensions_and_shared_string_amplification() {
    for cell in [
        r#"<row r="1048576"><c r="A1048576"><v>1</v></c></row>"#,
        r#"<row><c r="XFD1"><v>1</v></c></row>"#,
        r#"<row><c r="B1"><v>1</v></c><c r="A1"><v>1</v></c></row>"#,
    ] {
        assert!(parse(&workbook(cell, ""), "xlsx").is_err());
    }
    let bytes = workbook(
        &format!("<row>{}</row>", r#"<c t="s"><v>0</v></c>"#.repeat(300)),
        &"x".repeat(10_000),
    );
    assert!(parse(&bytes, "xlsx").is_err());
}

#[test]
fn deck_uses_relationship_order_and_layout_geometry() -> Result<()> {
    let bytes=archive(&[
        ("_rels/.rels",br#"<Relationships><Relationship Id="r" Type="r/officeDocument" Target="/ppt/presentation.xml"/></Relationships>"#),
        ("ppt/presentation.xml",br#"<p:presentation><p:sldSz cx="12192000" cy="6858000"/><p:sldIdLst><p:sldId id="234" r:id="b"/><p:sldId id="235" r:id="a"/></p:sldIdLst></p:presentation>"#),
        ("ppt/_rels/presentation.xml.rels",br#"<Relationships><Relationship Id="a" Type="r/slide" Target="slides/slide1.xml"/><Relationship Id="b" Type="r/slide" Target="slides/slide2.xml"/></Relationships>"#),
        ("ppt/slides/slide1.xml",br#"<sld><cSld><spTree/></cSld></sld>"#),
        ("ppt/slides/slide2.xml",br#"<sld><cSld><spTree><sp><nvSpPr><nvPr><ph type="title"/></nvPr></nvSpPr><txBody><p><r><rPr b="1" sz="2800"/><t>First</t></r></p></txBody></sp></spTree></cSld></sld>"#),
        ("ppt/slides/_rels/slide2.xml.rels",br#"<Relationships><Relationship Id="t" Type="r/slideLayout" Target="../slideLayouts/l.xml"/></Relationships>"#),
        ("ppt/slideLayouts/l.xml",br#"<sldLayout><cSld><spTree><sp><nvSpPr><nvPr><ph type="title"/></nvPr></nvSpPr><spPr><xfrm><off x="35000" y="45000"/><ext cx="200000" cy="500000"/></xfrm></spPr></sp></spTree></cSld></sldLayout>"#)
    ]);
    let file = serde_json::to_value(parse(&bytes, "pptx")?)?;
    assert_eq!(file["kind"], "slides");
    let first = &file["slides"][0]["shapes"][0];
    assert_eq!(first["bounds"], json!([35000., 45000., 200000., 500000.]));
    assert_eq!(first["lines"][0]["text"], "First");
    assert_eq!(first["lines"][0]["size"], 28. * 12700.);
    assert_eq!(file["slides"][1]["shapes"], json!([]));
    Ok(())
}

#[test]
fn read_requires_the_live_library_card_and_matching_bytes() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let lib = Library::open(dir.path().into())?;
    let data = doc("<p><t>Hello</t></p>");
    lib.upload(0, "Report.DOCX", 0, &data, 0)?;
    let generation = generation(&*lib.conn()?)?;
    let source = || Source {
        id: 1,
        generation: generation.clone(),
    };
    let name = hash(&data);
    let contents: Value = serde_json::from_slice(&preview(&lib, &name, source())?)?;
    assert_eq!(contents["kind"], "document");
    assert!(preview(&lib, &name, Source { id: 2, ..source() }).is_err());
    assert!(preview(
        &lib,
        &name,
        Source {
            generation: "old".into(),
            ..source()
        }
    )
    .is_err());
    assert!(preview(&lib, "../outside", source()).is_err());
    lib.conn()?.execute("UPDATE items SET trashed=1", [])?;
    assert!(preview(&lib, &name, source()).is_err());
    lib.conn()?.execute("UPDATE items SET trashed=0", [])?;
    std::fs::write(lib.file(&name)?, doc("<p><t>Other</t></p>"))?;
    assert!(preview(&lib, &name, source()).is_err());
    Ok(())
}
