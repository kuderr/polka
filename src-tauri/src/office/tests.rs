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
    let parsed = serde_json::to_value(parse(&file, "docx", false)?)?;
    assert_eq!(
        parsed["blocks"],
        json!([
            {"kind":"text","level":1,"text":"A & B\t中"},
            {"kind":"text","level":0,"text":"See this"},
            {"kind":"table","rows":[["one"]]}
        ])
    );
    assert!(parse(&file, "docm", false).is_err());
    assert!(parse(&file, "xlsx", false).is_err());
    Ok(())
}

#[test]
fn package_is_bounded_and_invalid_xml_fails_closed() {
    assert!(parse(b"not an archive", "pptx", false).is_err());
    let mut bytes = doc("<p><t>Hello</t></p>");
    bytes.pop();
    assert!(parse(&bytes, "docx", false).is_err());
    assert!(Package::open(&archive(&[("../outside", b"a")]), false).is_err());
    // The writer refuses duplicates, so change both local and directory names.
    let mut repeated = archive(&[("part1", b"1"), ("part2", b"2")]);
    while let Some(at) = repeated.windows(5).position(|w| w == b"part2") {
        repeated[at + 4] = b'1';
    }
    assert!(Package::open(&repeated, false).is_err());
    let mut declared = doc("<p><t>Hello</t></p>");
    let count = declared.len() - 22 + 8;
    declared[count..count + 4].copy_from_slice(&[0x01, 0x10, 0x01, 0x10]);
    assert!(Package::open(&declared, false).is_err());
    let big = archive(&[("_rels/.rels", &vec![b' '; 6 * MB + 1])]);
    assert!(parse(&big, "pptx", false).is_err());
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
    let mut pack = Package::open(&bytes, false)?;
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
    let file = serde_json::to_value(parse(&bytes, "xlsx", false)?)?;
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
        assert!(parse(&workbook(cell, ""), "xlsx", false).is_err());
    }
    let bytes = workbook(
        &format!("<row>{}</row>", r#"<c t="s"><v>0</v></c>"#.repeat(300)),
        &"x".repeat(10_000),
    );
    assert!(parse(&bytes, "xlsx", false).is_err());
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
    let file = serde_json::to_value(parse(&bytes, "pptx", false)?)?;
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
        poster: false,
    };
    let name = hash(&data);
    let contents: Value = serde_json::from_slice(&preview(&lib, &name, source())?)?;
    assert_eq!(contents["kind"], "document");
    let poster = || Source {
        poster: true,
        ..source()
    };
    let sample: Value = serde_json::from_slice(&preview(&lib, &name, poster())?)?;
    assert_eq!(contents, sample);
    assert!(preview(&lib, &name, Source { id: 2, ..poster() }).is_err());
    assert!(preview(
        &lib,
        &name,
        Source {
            generation: "old".into(),
            ..poster()
        }
    )
    .is_err());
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
    assert!(preview(&lib, &name, poster()).is_err());
    lib.conn()?.execute("UPDATE items SET trashed=0", [])?;
    std::fs::write(lib.file(&name)?, doc("<p><t>Other</t></p>"))?;
    assert!(preview(&lib, &name, source()).is_err());
    assert!(preview(&lib, &name, poster()).is_err());
    Ok(())
}

#[test]
fn shelf_reads_only_the_first_slide_and_scales_its_visible_pictures() -> Result<()> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let mut image = Cursor::new(Vec::new());
    image::RgbImage::new(1080, 540).write_to(&mut image, image::ImageFormat::Png)?;
    let file = |visibility: &str| {
        archive(&[
        ("_rels/.rels", br#"<Relationships><Relationship Id="root" Type="r/officeDocument" Target="ppt/presentation.xml"/></Relationships>"#),
        ("ppt/presentation.xml", br#"<presentation><sldSz cx="12192000" cy="6858000"/><sldIdLst><sldId r:id="b"/><sldId r:id="a"/></sldIdLst></presentation>"#),
        ("ppt/_rels/presentation.xml.rels", br#"<Relationships><Relationship Id="a" Type="r/slide" Target="slides/slide1.xml"/><Relationship Id="b" Type="r/slide" Target="slides/slide2.xml"/></Relationships>"#),
        ("ppt/slides/slide1.xml", b"<broken>"),
        ("ppt/slides/slide2.xml", format!(r#"<sld {visibility}><cSld><spTree>
          <pic><nvPicPr><cNvPr hidden="1"/></nvPicPr><blipFill><blip r:embed="hidden"/></blipFill></pic>
          <pic><blipFill><blip r:embed="hero"/></blipFill></pic>
        </spTree></cSld></sld>"#).as_bytes()),
        ("ppt/slides/_rels/slide2.xml.rels", br#"<Relationships><Relationship Id="hero" Type="r/image" Target="../media/hero.png"/><Relationship Id="hidden" Type="r/image" Target="../media/hidden.png"/></Relationships>"#),
        ("ppt/media/hero.png", image.get_ref()),
        ("ppt/media/hidden.png", image.get_ref()),
    ])
    };
    let data = file("");
    assert!(parse(&data, "pptx", false).is_err());
    assert!(parse(&file(r#"show="0""#), "pptx", true).is_err());
    let preview = serde_json::to_value(parse(&data, "pptx", true)?)?;
    assert_eq!(preview["slides"].as_array().unwrap().len(), 1);
    assert_eq!(preview["slides"][0]["shapes"][0]["image"], 0);
    assert_eq!(preview["images"].as_array().unwrap().len(), 1);
    let encoded = preview["images"][0]
        .as_str()
        .unwrap()
        .split_once(',')
        .unwrap()
        .1;
    let decoded = image::load_from_memory(&STANDARD.decode(encoded)?)?;
    assert_eq!((decoded.width(), decoded.height()), (640, 320));
    Ok(())
}

#[test]
fn word_visibility_flags_apply_to_paragraphs_and_tables_on_shelf_and_in_reader() -> Result<()> {
    let runs = r#"<w:r><w:t>A</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>B</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="false"/></w:rPr><w:t>C</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="off"/></w:rPr><w:t>D</w:t></w:r>
        <w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="1"/></w:rPr><w:t>hidden</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="true"/></w:rPr><w:t>hidden</w:t></w:r>
        <w:r><w:rPr><w:vanish w:val="on"/></w:rPr><w:t>hidden</w:t></w:r>"#;
    let file = doc(&format!(
        r#"<w:p>{runs}</w:p><w:tbl>
        <w:tr><w:trPr><w:hidden w:val="off"/></w:trPr><w:tc><w:p>{runs}</w:p></w:tc></w:tr>
        <w:tr><w:trPr><w:hidden/></w:trPr><w:tc><w:p><w:t>hidden</w:t></w:p></w:tc></w:tr>
        </w:tbl>"#
    ));
    for poster in [true, false] {
        let preview = serde_json::to_value(parse(&file, "docx", poster)?)?;
        assert_eq!(preview["blocks"][0]["text"], "ABCD");
        assert_eq!(preview["blocks"][1]["rows"], json!([["ABCD"]]));
    }
    Ok(())
}

#[test]
fn shelf_limits_word_blocks_and_excludes_hidden_text_inside_tables() -> Result<()> {
    let body = format!(
        r#"<p><r><rPr><vanish/></rPr><t>Secret</t></r><r><t>{}</t></r></p>
        <tbl><tr><trPr><hidden/></trPr><tc><p><t>Secret</t></p></tc></tr>
        <tr><tc><p><r><rPr><vanish/></rPr><t>Secret</t></r><r><t>Visible</t></r></p></tc></tr></tbl>
        {}<p><t>Later</t></p>"#,
        "中".repeat(1500),
        "<p><t>Body</t></p>".repeat(6)
    );
    let data = doc(&body);
    let preview = serde_json::to_value(parse(&data, "docx", true)?)?;
    let blocks = preview["blocks"].as_array().unwrap();
    assert_eq!(blocks.len(), 8);
    assert_eq!(blocks[0]["text"], "中".repeat(1024));
    assert_eq!(blocks[1]["rows"], json!([["Visible"]]));
    assert_eq!(blocks[7]["text"], "Body");
    let full = serde_json::to_value(parse(&data, "docx", false)?)?;
    assert_eq!(full["blocks"][8]["text"], "Later");
    Ok(())
}

#[test]
fn shelf_uses_first_nonempty_visible_sheet_without_opening_later_sheets() -> Result<()> {
    let data = archive(&[
        ("_rels/.rels", br#"<Relationships><Relationship Id="r" Type="r/officeDocument" Target="xl/workbook.xml"/></Relationships>"#),
        ("xl/workbook.xml", br#"<workbook><sheets><sheet name="Private" state="veryHidden" r:id="private"/><sheet name="Empty" r:id="a"/><sheet name="Plan" r:id="b"/><sheet name="Later" r:id="c"/></sheets></workbook>"#),
        ("xl/_rels/workbook.xml.rels", br#"<Relationships>
           <Relationship Id="private" Type="r/worksheet" Target="worksheets/missing.xml"/>
           <Relationship Id="a" Type="r/worksheet" Target="worksheets/empty.xml"/>
           <Relationship Id="b" Type="r/worksheet" Target="worksheets/plan.xml"/>
           <Relationship Id="c" Type="r/worksheet" Target="worksheets/later.xml"/></Relationships>"#),
        ("xl/worksheets/empty.xml", br#"<worksheet><cols><col min="1" max="1" hidden="1"/></cols><sheetData>
           <row><c><v>Masked</v></c></row><row hidden="true"><c r="B2"><v>Hidden</v></c></row>
        </sheetData></worksheet>"#),
        ("xl/worksheets/plan.xml", format!(r#"<worksheet><sheetData><row r="7"><c r="B7"><v>Start</v></c></row>{}
          <row><c><v>Later</v></c></row></sheetData></worksheet>"#, "<row><c><v>Data</v></c></row>".repeat(7)).as_bytes()),
        ("xl/worksheets/later.xml", b"<broken>"),
    ]);
    let preview = serde_json::to_value(parse(&data, "xlsx", true)?)?;
    assert_eq!(preview["sheets"].as_array().unwrap().len(), 1);
    assert_eq!(preview["sheets"][0]["name"], "Plan");
    let rows = preview["sheets"][0]["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 8);
    assert_eq!(rows[0], json!(["", "Start"]));
    assert_eq!(rows[7], json!(["Data"]));
    assert!(parse(&data, "xlsx", false).is_err());
    Ok(())
}

#[tokio::test]
async fn poster_requests_queue_without_taking_reader_slots() {
    let query = |tail: &str| {
        Query::<Source>::try_from_uri(&format!("/?id=1&generation=g{tail}").parse().unwrap())
    };
    assert!(!query("").unwrap().poster);
    assert!(query("&poster=true").unwrap().poster);
    assert!(query("&poster=unknown").is_err());
    let poster = slot(true).await.unwrap();
    let mut next = std::pin::pin!(slot(true));
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(10), &mut next)
            .await
            .is_err()
    );
    let _first_reader = slot(false).await.unwrap();
    let _second_reader = slot(false).await.unwrap();
    assert!(slot(false).await.is_none());
    drop(poster);
    assert!(next.await.is_some());
}
