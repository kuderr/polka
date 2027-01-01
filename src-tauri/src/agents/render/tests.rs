use super::*;
use image::RgbaImage;

fn snapshot() -> Value {
    json!({"id":7,"generation":"fixture","version":14,"scene":{
        "nodes":[
            {"id":"a","kind":"note","tone":"mint","text":"Сцена","x":-72,"y":0,"w":120,"h":96},
            {"id":"b","kind":"card","title":"Проверка","material_kind":"note","preview":"Проверь дверь.",
                "done":true,"item":31,"x":224,"y":-53,"w":236,"h":202},
            {"id":"c","kind":"ellipse","tone":"lilac","x":72,"y":-130,"w":100,"h":72}
        ],
        "edges":[{"id":"w","from":"a","to":"b","tone":"red","text":"Дальше"}]
    }})
}

fn image(board: Value, mut args: Value) -> (Value, RgbaImage) {
    args["id"] = json!(7);
    let mut result = run(board, "render_board", &args).unwrap();
    let png = STANDARD
        .decode(result["png_base64"].take().as_str().unwrap())
        .unwrap();
    assert!(png.len() <= MAX_PNG);
    assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    let rgba = image::load_from_memory(&png).unwrap().to_rgba8();
    assert_eq!(json!(rgba.width()), result["width"]);
    assert_eq!(json!(rgba.height()), result["height"]);
    assert!(rgba.pixels().all(|p| p[3] == 255));
    (result, rgba)
}

#[test]
fn overview_uses_browser_geometry_and_theme_colors() {
    // Same 72-unit framing, ports, mint note and canvas as picture.ts.
    for (theme, background, mint, red) in [
        (
            "light",
            [248, 249, 248, 255],
            [188, 234, 211, 255],
            [191, 61, 73, 255],
        ),
        (
            "dark",
            [21, 23, 25, 255],
            [160, 227, 194, 255],
            [255, 131, 129, 255],
        ),
    ] {
        let (m, p) = image(snapshot(), json!({"theme":theme,"scale":1}));
        assert_eq!(m["generation"], "fixture");
        assert_eq!(m["version"], 14);
        assert_eq!(m["mode"], "overview");
        assert_eq!(m["node_count"], 3);
        assert_eq!(m["edge_count"], 1);
        assert_eq!(m["region"]["x"], -144.);
        assert_eq!(m["region"]["y"], -202.);
        assert_eq!(p.dimensions(), (676, 423));
        assert_eq!(p.get_pixel(0, 0).0, background);
        assert_eq!(p.get_pixel(92, 279).0, mint);
        assert_eq!(p.get_pixel(200, 250).0, red);
        // Arrowhead extends into the gap, the label masks the center of the line.
        assert_eq!(p.get_pixel(357, 253).0, red);
        assert_ne!(p.get_pixel(280, 250).0, red);
    }
}

#[test]
fn crop_respects_coordinates_and_draws_crossing_wires_without_endpoints() {
    let mut scene = snapshot();
    let scene = &mut scene["scene"];
    scene["nodes"][0]["x"] = json!(-1_000_000);
    scene["nodes"][1]["x"] = json!(1_000_000);
    scene["edges"][0]["text"] = json!("");
    scene["edges"][0]["dashed"] = json!(true);
    let region = json!({"x":10.25,"y":32.0,"width":200.0,"height":30.0});
    let (meta, img) = image(json!({"scene":scene}), json!({"scale":2,"region":region}));
    assert_eq!(meta["region"], region);
    assert_eq!(meta["node_count"], 0);
    assert_eq!(meta["edge_count"], 1);
    assert_eq!(img.dimensions(), (400, 60));
    let painted = img.rows().nth(32).unwrap().filter(|p| p[1] < 100).count();
    assert!(
        (120..280).contains(&painted),
        "expected visible dashes and gaps, got {painted}"
    );
}

#[test]
fn selection_uses_only_requested_nodes_and_internal_wires() {
    let (meta, img) = image(snapshot(), json!({"node_ids":["a","b"],"scale":1}));
    assert_eq!(meta["node_count"], 2);
    assert_eq!(meta["edge_count"], 1);
    assert_eq!(meta["mode"], "detail");
    assert_eq!(img.dimensions(), (676, 346));
    let mut changed = snapshot();
    changed["scene"]["nodes"][2]["x"] = json!(100);
    changed["scene"]["nodes"][2]["y"] = json!(0);
    assert_eq!(
        img,
        image(changed, json!({"node_ids":["b","a"],"scale":1})).1
    );
    let (one, detail) = image(snapshot(), json!({"node_ids":["b"],"scale":1}));
    assert_eq!(one["edge_count"], 0);
    assert_eq!(detail.dimensions(), (380, 346));
    assert_eq!(detail.get_pixel(90, 165).0, [255, 244, 213, 255]);
    assert!(detail.pixels().any(|p| p.0 == [20, 125, 82, 255])); // board checkmark
}

#[test]
fn hidden_content_and_attachment_fields_cannot_change_pixels_or_metadata() {
    let mut data = snapshot();
    let card = &mut data["scene"]["nodes"][1];
    card["unavailable"] = json!(true);
    let request = json!({"node_ids":["b"],"scale":1});
    let blank = image(data.clone(), request.clone());
    let card = &mut data["scene"]["nodes"][1];
    card["title"] = json!("hidden content");
    card["preview"] = json!("private");
    card["item"] = json!(999);
    card["cover"] = json!("file:///private/secret");
    card["url"] = json!("https://example.invalid/");
    card["done"] = json!(false);
    assert_eq!(blank, image(data.clone(), request.clone()));
    data["scene"]["nodes"][1]["unavailable"] = json!(false);
    let live = image(data.clone(), request.clone());
    assert_ne!(live.1, blank.1);
    data["scene"]["nodes"][1]["cover"] = json!("/etc/passwd");
    data["scene"]["nodes"][1]["url"] = json!("http://127.0.0.1:1");
    assert_eq!(live, image(data, request));
}

#[test]
fn pinned_direction_numbers_and_colors_survive_projection() {
    let mut data = snapshot();
    let n = &mut data["scene"]["nodes"][0];
    n["direction_ids"] = json!([123]);
    data["scene"]["pins"] = json!([{"tag":123,"name":"Свет","number":3,"color":"#de2055"}]);
    let (result, img) = image(data, json!({"node_ids":["a"],"tag_id":123,"scale":1}));
    assert_eq!(result["tag_id"], 123);
    assert_eq!(result["pins"][0]["number"], 3);
    assert_eq!(result["pins"][0]["name"], "Свет");
    assert_eq!(img.get_pixel(38, 42).0, [222, 32, 85, 255]); // legend
    assert_eq!(img.get_pixel(152, 228).0, [222, 32, 85, 255]); // node badge
}

#[test]
fn legend_uses_the_tallest_wrapped_name_before_starting_the_next_row() {
    let name = "光と影の表現を練習中".repeat(10);
    let scene = json!({"scene":{
        "nodes":[{"id":"a","kind":"note","x":0,"y":0,"w":100,"h":100}],
        "edges":[],
        "pins":[{"tag":1,"name":name},{"tag":2,"name":"Свет","color":"#116699"}]
    }});
    let (meta, img) = image(scene, json!({"scale":1}));
    assert_eq!(meta["pins"][0]["name"], name);
    // At 15 units per glyph 100 Japanese characters occupy six lines.
    // The following pin begins below all six lines.
    assert_eq!(img.dimensions(), (394, 448));
    assert_eq!(img.get_pixel(38, 172).0, [17, 102, 153, 255]);
    for row in 0..6 {
        let y = 33 + row * 20;
        assert!((y..y + 17).any(|v| (82..285).any(|x| img.get_pixel(x, v) != img.get_pixel(0, 0))));
    }
}

#[test]
fn glyphs_cover_all_supported_scripts_and_normalize_combining_accents() {
    let glyph = |text: &str| {
        let data = json!({"scene":{"nodes":[{"id":"n","kind":"text","x":0,"y":0,"w":90,"h":50,"text":text}],"edges":[]}});
        image(
            data,
            json!({"scale":1,"region":{"x":0,"y":0,"width":90,"height":50}}),
        )
        .1
        .into_raw()
    };
    let samples = [
        "A", "Ж", "ñ", "ß", "ã", "é", "鍵", "学", "あ", "门", "�", "",
    ];
    let bitmaps: HashSet<_> = samples.iter().map(|s| glyph(s)).collect();
    assert_eq!(bitmaps.len(), samples.len());
    assert_eq!(glyph("é"), glyph("e\u{301}"));
    let fonts = fonts::Fonts::new();
    let (title, size) = fonts.title("Свет 15 · Оптимизация", 48., 8.);
    assert_eq!(title, "Свет 15\nОптимизация");
    assert!(size < 8.);
    assert!(fonts
        .title("superlongwordthatcannotfit", 40., 8.)
        .0
        .ends_with('…'));
}

#[test]
fn shapes_links_and_ink_are_visible_at_nonzero_origins() {
    let board = json!({"scene":{"nodes":[
        {"id":"d","kind":"diamond","tone":"green","x":-120,"y":110,"w":100,"h":100},
        {"id":"i","kind":"ink","tone":"orange","x":-120,"y":222,"w":120,"h":32,"weight":6,"points":[[12,12],[80,12]]},
        {"id":"l","kind":"note","link":{"board":8},"link_title":"План","x":0,"y":110,"w":140,"h":100}
    ],"edges":[]}});
    let args = json!({"region":{"x":-130,"y":100,"width":280,"height":160},"scale":1});
    let (_, img) = image(board.clone(), args.clone());
    assert_eq!(img.get_pixel(60, 60).0, [188, 234, 211, 255]);
    assert_eq!(img.get_pixel(16, 16).0, img.get_pixel(0, 0).0);
    assert_eq!(img.get_pixel(54, 134).0, [179, 83, 14, 255]);
    let mut unavailable = board;
    unavailable["scene"]["nodes"][2]["link_unavailable"] = json!(true);
    let hidden = image(unavailable.clone(), args.clone());
    assert_ne!(img, hidden.1);
    unavailable["scene"]["nodes"][2]["link_title"] = json!("Private");
    assert_eq!(hidden, image(unavailable, args));
}

#[test]
fn rejects_partial_invalid_crops_unknown_fields_and_out_of_budget_drawings() {
    for mut args in [
        json!({"node_ids":[]}),
        json!({"node_ids":["a","missing"]}),
        json!({"node_ids":["a","a"]}),
        json!({"scale":0}),
        json!({"scale":4.1}),
        json!({"mode":"pdf"}),
        json!({"theme":"blue"}),
        json!({"path":"unsafe"}),
        json!({"region":{"x":0,"y":0,"width":0,"height":1}}),
        json!({"region":{"x":0,"y":0,"width":8,"height":1,"url":"unsafe"}}),
        json!({"region":{"x":0,"y":0,"width":8,"height":1},"node_ids":["a"]}),
    ] {
        args["id"] = json!(7);
        assert!(run(snapshot(), "render_board", &args).is_err(), "{args}");
    }
    let huge = json!({"scene":{"nodes":[{"id":"ink","kind":"ink","x":0,"y":0,"w":12,"h":12,"weight":64,
        "points":[[-99999,0],[99999,0],[-99999,0]]}],"edges":[]}});
    let err = run(huge, "render_board", &json!({"id":7,"scale":4})).unwrap_err();
    assert_eq!(err.to_string(), TOO_COMPLEX);
}

#[test]
fn dimensions_stay_bounded_at_extreme_coordinates() {
    let mut data = snapshot();
    data["scene"]["nodes"][0]["x"] = json!(-1_000_000);
    data["scene"]["nodes"][1]["x"] = json!(1_000_000);
    let (meta, img) = image(data, json!({"scale":4}));
    assert!(meta["scale"].as_f64().unwrap() < 0.002);
    assert_eq!(img.dimensions(), (2048, 1));
}

#[test]
fn explicit_region_neither_covers_the_crop_with_a_legend_nor_counts_nearby_wires() {
    let mut scene = snapshot();
    scene["scene"]["edges"][0]["text"] = json!("");
    scene["scene"]["pins"] = json!([{"tag":1,"name":"Свет","number":1}]);
    let region = json!({"x":110.,"y":50.,"width":44.,"height":18.});
    let (meta, img) = image(scene, json!({"scale":1,"region":region}));
    assert_eq!(meta["node_count"], 0);
    assert_eq!(meta["edge_count"], 0);
    assert_eq!(meta["region"], region);
    assert_eq!(meta["pins"][0]["color"], "#147d52");
    assert!(img.pixels().all(|p| p.0 == [248, 249, 248, 255]));
}

#[test]
fn full_legend_wraps_and_explicit_wire_and_shape_badges_are_drawn() {
    let mut scene = snapshot();
    scene["scene"]["nodes"][2]["direction_ids"] = json!([1]);
    scene["scene"]["nodes"].as_array_mut().unwrap().push(json!({
        "id":"i","kind":"ink","x":0,"y":110,"w":100,"h":12,"points":[[2,5],[90,5]],"direction_ids":[1]
    }));
    let edge = &mut scene["scene"]["edges"][0];
    edge["tagIds"] = json!([1]);
    edge["direction_ids"] = json!([1]);
    let pins: Vec<_> = (1..=4)
        .map(|id| json!({"tag":id,"name":format!("Tag {id}"),"color":"#116699"}))
        .collect();
    scene["scene"]["pins"] = Value::Array(pins);
    let (meta, img) = image(scene, json!({"scale":1}));
    // The full four-entry legend spans two rows. All four dots must fit.
    assert_eq!(meta["pins"].as_array().unwrap().len(), 4);
    let color = [17, 102, 153, 255];
    for y in [42, 72] {
        for x in [38, 368] {
            assert_eq!(img.get_pixel(x, y).0, color);
        }
    }
    let at = |x: f64, y: f64| {
        let x = (x - meta["region"]["x"].as_f64().unwrap()) as u32;
        let y = (y - meta["region"]["y"].as_f64().unwrap()) as u32;
        img.get_pixel(x, y).0
    };
    assert_eq!(at(87., -44.), color);
    assert_eq!(at(131., 75.), color);
    assert_eq!(at(15., 136.), color);
}
