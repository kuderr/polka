use super::*;

fn card(id: usize, x: usize, y: usize) -> Value {
    json!({"id":format!("n{id}"),"kind":"card","item":id+1,"x":x,"y":y,"w":236,"h":202})
}

fn edge(a: usize, b: usize) -> Value {
    json!({"id":format!("e{a}_{b}"),"from":format!("n{a}"),"to":format!("n{b}"),"text":"Practice"})
}

fn chain(size: usize) -> Value {
    let nodes: Vec<_> = (0..size).map(|i| card(i, i * 300, 0)).collect();
    let edges: Vec<_> = (1..size).map(|i| edge(i - 1, i)).collect();
    json!({"nodes":nodes,"edges":edges})
}

fn call(scene: &Value, tool: &str, opts: Value) -> Result<Value> {
    let mut args = opts;
    args["id"] = json!(7);
    run(
        json!({"id":7,"generation":"test","version":4,"scene":scene}),
        tool,
        &args,
    )
}

fn inspect(scene: &Value) -> Value {
    call(scene, "validate_board", json!({})).unwrap()
}

fn apply(scene: &mut Value, plan: &Value) {
    for op in plan["operations"].as_array().unwrap() {
        let find = |v: &&mut Value| v["id"] == op["id"];
        match op["op"].as_str().unwrap() {
            "move_node" => {
                let n = scene["nodes"]
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(find)
                    .unwrap();
                n["x"] = op["x"].clone();
                n["y"] = op["y"].clone();
            }
            "update_edge" => {
                let e = scene["edges"]
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(find)
                    .unwrap();
                e["start"] = op["changes"]["start"].clone();
                e["end"] = op["changes"]["end"].clone();
            }
            _ => panic!("Unexpected operation"),
        }
    }
}

#[test]
fn twelve_lessons_repair_a_snake_and_offer_an_idempotent_patch() {
    let mut scene = chain(12);
    for (i, node) in scene["nodes"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        let col = if i / 4 == 1 { 3 - i % 4 } else { i % 4 };
        node["x"] = json!(col * 380);
        node["y"] = json!((i / 4) * 320);
    }
    scene["edges"][4]["start"] = json!("l");
    scene["edges"][4]["end"] = json!("r");
    scene["edges"][4]["tone"] = json!("green");
    scene["nodes"][6]["done"] = json!(true);
    let plan = call(&scene, "auto_layout_board", json!({})).unwrap();
    assert_eq!(plan, call(&scene, "auto_layout_board", json!({})).unwrap());
    assert_eq!(plan["generation"], "test");
    assert_eq!(plan["id"], 7);
    assert_eq!(plan["expected_version"], 4);
    assert_eq!(plan["before"]["counts"]["backward_edge"], 3);
    assert_eq!(plan["after"]["issues"], json!([]));
    assert_eq!(scene["edges"][4]["start"], "l");
    apply(&mut scene, &plan);
    assert_eq!(scene["edges"][4]["tone"], "green");
    assert_eq!(scene["edges"][4]["start"], "r");
    assert_eq!(scene["nodes"][6]["done"], true);
    for pair in scene["nodes"].as_array().unwrap().windows(2) {
        assert!(pair[0]["x"].as_f64().unwrap() < pair[1]["x"].as_f64().unwrap());
        assert_eq!(pair[0]["y"].as_f64(), pair[1]["y"].as_f64());
    }
    let second = call(&scene, "auto_layout_board", json!({})).unwrap();
    assert_eq!(second["operations"], json!([]));
}

#[test]
fn pinned_fork_and_join_keep_a_single_shared_step_and_attached_check() {
    let mut scene = json!({
        "pins":[{"tag":88},{"tag":5}],
        "nodes":[card(0,0,0),card(1,0,0),card(2,0,0),card(3,0,0),
            {"id":"n4","kind":"note","x":0,"y":0,"w":340,"h":690,"text":"Test the lock"}],
        "edges":[edge(0,1),edge(0,2),edge(2,3),edge(1,3),edge(2,4)]
    });
    scene["nodes"][0]["common"] = json!(true);
    scene["nodes"][1]["tag_ids"] = json!([5]);
    scene["nodes"][2]["tag_ids"] = json!([5]);
    scene["nodes"][2]["tagIds"] = json!([88]);
    scene["nodes"][3]["tag_ids"] = json!([5, 88]);
    scene["edges"][1]["text"] = json!("Make sure the door stays closed without a key");
    arrange(&mut scene, &[]).unwrap();
    let graph = Graph::new(&scene, &[]).unwrap();
    let nodes = &graph.original.nodes;
    assert_eq!(nodes.len(), 5);
    assert!(nodes[2].y < nodes[3].y && nodes[3].y < nodes[1].y);
    assert!(nodes[2].y < nodes[0].y && nodes[0].y < nodes[1].y);
    assert_eq!(nodes[2].center()[0], nodes[4].center()[0]);
    assert!(nodes[2].bottom() < nodes[4].y && nodes[4].bottom() < nodes[1].y);
    assert_eq!(graph.original.ports[4], ("b", "t"));
    assert_eq!(inspect(&scene)["issues"], json!([]));
}

#[test]
fn cycles_are_advisory_and_plain_connections_do_not_count_as_dependencies() {
    let mut scene = chain(4);
    let wires = scene["edges"].as_array_mut().unwrap();
    wires.push(edge(3, 1));
    let mut plain = edge(3, 0);
    plain["plain"] = json!(true);
    wires.push(plain);
    let plan = call(&scene, "auto_layout_board", json!({})).unwrap();
    assert_eq!(plan["feedback_edges"], json!(["e3_1"]));
    assert_eq!(plan["before"]["counts"]["cycle"], 1);
    assert_eq!(plan["after"]["counts"]["backward_edge"], 1);
    assert_eq!(plan["after"]["issues"][0]["severity"], "info");
    assert_eq!(
        plan["after"]["issues"][0]["node_ids"],
        json!(["n1", "n2", "n3"])
    );
    scene["edges"].as_array_mut().unwrap().pop();
    let improved = call(&scene, "auto_layout_board", json!({})).unwrap();
    assert_eq!(
        improved["after"]["counts"],
        json!({"cycle":1,"backward_edge":1})
    );
}

#[test]
fn react_flow_ports_and_true_crossings_with_label_occlusion() {
    let curve = wire_curve([0., 0., 100., 100.], [400., 200., 100., 100.], "", "");
    assert_eq!(
        curve,
        [[100., 50.], [250., 50.], [250., 250.], [400., 250.]]
    );
    let reversed = wire_curve([400., 0., 100., 100.], [0., 100., 100., 100.], "r", "l");
    assert!(reversed[1][0] > 500. && reversed[2][0] < 0.);
    let scene = json!({
        "nodes":[card(0,0,0),card(1,560,0),card(2,0,480),card(3,560,480),card(4,280,240)],
        "edges":[edge(0,3),edge(2,1)]
    });
    let check = inspect(&scene);
    assert_eq!(check["counts"]["isolated_card"], 1);
    assert_eq!(check["counts"]["edge_crossing"], 1);
    assert_eq!(check["counts"]["edge_through_node"], 2);
    assert_eq!(check["counts"]["label_over_node"], 2);
    assert_eq!(check["counts"]["label_overlap"], 1);
    let cross = check["issues"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["code"] == "edge_crossing")
        .unwrap();
    assert_eq!(cross["edge_ids"], json!(["e0_3", "e2_1"]));
    assert_eq!(cross["x"], 398.);
    assert_eq!(cross["y"], 341.);
    let fixed = call(&scene, "auto_layout_board", json!({})).unwrap();
    assert_eq!(fixed["after"]["counts"], json!({"isolated_card":1}));
}

#[test]
fn reports_inaccessible_targets_without_reading_or_echoing_them() {
    let mut scene = chain(4);
    scene["nodes"][0]["unavailable"] = json!(true);
    scene["nodes"][0]["title"] = json!("confidential");
    scene["nodes"][1]["link_unavailable"] = json!(true);
    scene["nodes"][2]["node_missing"] = json!(true);
    scene["edges"].as_array_mut().unwrap().push(edge(3, 17));
    let report = inspect(&scene);
    for code in [
        "missing_material",
        "missing_board",
        "missing_link_node",
        "missing_endpoint",
    ] {
        assert_eq!(report["counts"][code], 1);
    }
    assert!(!report.to_string().contains("confidential"));
    assert!(call(&scene, "auto_layout_board", json!({})).is_err());
    scene["edges"].as_array_mut().unwrap().pop();
    let plan = call(&scene, "auto_layout_board", json!({})).unwrap();
    for op in plan["operations"].as_array().unwrap() {
        assert_eq!(op["id"], "n3");
    }
}

#[test]
fn fixed_and_ink_obstacles_stay_put_and_explicit_ports_survive_creation() {
    let mut scene = chain(3);
    scene["nodes"][1]["x"] = json!(700.7);
    scene["nodes"][1]["y"] = json!(-420.3);
    scene["edges"][0]["start"] = json!("t");
    scene["nodes"].as_array_mut().unwrap().push(json!({
        "id":"pen","kind":"ink","x":1080,"y":-411,"w":250,"h":200,"points":[[12,34]]
    }));
    let fixed = vec!["n1".to_string()];
    let original = scene.clone();
    arrange(&mut scene, &fixed).unwrap();
    assert_eq!(scene["nodes"][1], original["nodes"][1]);
    assert_eq!(scene["nodes"][3], original["nodes"][3]);
    assert_eq!(scene["edges"][0]["start"], "t");
    let g = Graph::new(&scene, &fixed).unwrap();
    let nodes = &g.original.nodes;
    assert!(nodes[2].overlap(nodes[3]).is_none());
    assert!(nodes[0].x < nodes[1].x && nodes[1].x < nodes[2].x);
    assert!(arrange(&mut scene, &["unknown".to_string()]).is_err());
    assert!(arrange(&mut scene, &["n1".to_string(), "n1".to_string()]).is_err());
    scene["nodes"][0]["x"] = json!(700.);
    scene["nodes"][0]["y"] = json!(-421.);
    let conflict = call(
        &scene,
        "auto_layout_board",
        json!({"fixed_node_ids":["n0","n1"]}),
    )
    .unwrap();
    assert_eq!(conflict["after"]["counts"]["node_overlap"], 1);
}

#[test]
fn map_with_116_steps_reserves_room_for_fan_labels_and_real_cross_links() {
    let mut scene = chain(116);
    let mut links = vec![];
    scene["pins"] = json!((1..=6).map(|tag| json!({"tag":tag})).collect::<Vec<_>>());
    for branch in 0..6 {
        let head = 1 + 19 * branch;
        links.push(edge(0, head));
        for j in head..head + 19 {
            scene["nodes"][j]["tagIds"] = json!([branch + 1]);
            if j > head {
                links.push(edge(j - 1, j));
            }
        }
        links.push(edge(head + 18, 115));
    }
    links.push(edge(9, 29));
    links.push(edge(72, 92));
    scene["edges"] = json!(links);
    arrange(&mut scene, &[]).unwrap();
    let report = inspect(&scene);
    assert_eq!(report["issues"], json!([]));
    assert_eq!(report["geometry_complete"], true);
    let g = Graph::new(&scene, &[]).unwrap();
    assert_eq!(g.nodes.len(), 116);
    assert_eq!(g.edges.len(), 122);
    for e in &g.edges {
        assert!(g.original.nodes[e.from].x < g.original.nodes[e.to].x);
    }
}

#[test]
fn full_size_chain_uses_the_whole_coordinate_range_without_recursion() {
    let scene = chain(3000);
    let graph = Graph::new(&scene, &[]).unwrap();
    let drawing = placement::propose(&graph);
    assert!(drawing.unplaced.is_empty());
    assert!(drawing.nodes[0].x < 0.);
    assert!(drawing.nodes.last().unwrap().x <= 1e6);
    assert!(drawing.nodes.windows(2).all(|p| p[0].right() < p[1].x));
    let report = diagnostics::inspect(&graph, &drawing, 1);
    assert_eq!(report["truncated"], false);
}

#[test]
fn dense_board_bounds_output_and_marks_partial_geometry() {
    let mut scene = chain(3000);
    for node in scene["nodes"].as_array_mut().unwrap() {
        node["x"] = json!(0);
    }
    let wires = scene["edges"].as_array_mut().unwrap();
    for i in 0..2001 {
        wires.push(edge(i, i + 2));
    }
    let report = call(&scene, "validate_board", json!({"limit":8})).unwrap();
    assert_eq!(report["geometry_complete"], false);
    assert_eq!(report["truncated"], true);
    assert_eq!(report["issues"].as_array().unwrap().len(), 8);
    assert!(report.to_string().len() < 4096);
    assert_eq!(report["edge_count"], 5000);
    let graph = Graph::new(&scene, &[]).unwrap();
    let proposed = placement::propose(&graph);
    assert!(proposed.nodes.windows(2).all(|p| p[0].x < p[1].x));
    let after = diagnostics::inspect(&graph, &proposed, 8);
    assert_eq!(after["geometry_complete"], true);
    assert_eq!(after["issues"], json!([]));
    assert!(call(&chain(1), "validate_board", json!({"limit":0})).is_err());
    assert!(call(&chain(1), "validate_board", json!({"limit":501})).is_err());
    assert!(call(&chain(1), "auto_layout_board", json!({"apply":true})).is_err());
}

#[test]
fn scoped_reads_are_side_effect_free_and_patch_rechecks_the_proposed_version() -> Result<()> {
    use crate::{
        agents::{execute_with_access, Access, Action},
        store::{generation, Library},
    };

    let dir = tempfile::tempdir()?;
    let db = Library::open(dir.path().into())?;
    let generation = generation(&*db.conn()?)?;
    let rpc = |mut args: Value| -> Result<Value> {
        args["generation"] = json!(generation);
        args["board_format"] = json!(4);
        db.execute(serde_json::from_value(args)?)
    };
    let tool = |name: &str, input: Value, access: Access| {
        execute_with_access(&db, Action::parse(name, input)?, access)
    };
    rpc(json!({"op":"agentAccess","id":3}))?;
    rpc(
        json!({"op":"add","items":[{"body":"Start"},{"body":"First branch"},{"body":"Second branch"}]}),
    )?;
    rpc(json!({"op":"createTag","name":"First"}))?;
    rpc(json!({"op":"createTag","name":"Second"}))?;
    rpc(json!({"op":"saveBoard","name":"Test","scene":{
    "pins":[{"tag":1},{"tag":2}],
    "nodes":[
        {"id":"a","kind":"card","item":1,"x":800,"y":500,"w":236,"h":202,"common":true,"done":true},
        {"id":"b","kind":"card","item":2,"x":0,"y":100,"w":236,"h":202,"tagIds":[1]},
        {"id":"c","kind":"card","item":3,"x":0,"y":700,"w":236,"h":202,"tagIds":[2]}
    ],
    "edges":[
        {"id":"ab","from":"a","to":"b","text":"First","start":"l","end":"r","tone":"green"},
        {"id":"ac","from":"a","to":"c","text":"Second","start":"l","end":"r","dashed":true}
    ]}}))?;
    let load = || rpc(json!({"op":"board","id":1}));
    let before = load()?;
    let scoped = tool("validate_board", json!({"id":1,"tag_id":1}), Access::Read)?;
    assert_eq!(scoped["node_count"], 2);
    assert_eq!(scoped["edge_count"], 1);
    assert_eq!(scoped["counts"]["backward_edge"], 1);
    assert_eq!(scoped["issues"][0]["edge_ids"], json!(["ab"]));
    assert!(tool("validate_board", json!({"id":1,"tag_id":99}), Access::Read).is_err());
    assert!(tool(
        "validate_board",
        json!({"id":1,"generation":"other"}),
        Access::Read
    )
    .is_err());
    let request = json!({"id":1,"fixed_node_ids":["a"],"expected_version":before["version"],"generation":generation});
    let plan = tool("auto_layout_board", request.clone(), Access::Read)?;
    assert_eq!(plan["before"]["counts"]["backward_edge"], 2);
    assert_eq!(plan["after"]["issues"], json!([]));
    let mut patch = json!({"id":plan["id"],"expected_version":plan["expected_version"],
        "generation":plan["generation"],"operations":plan["operations"],"dry_run":true});
    assert!(tool("patch_board", patch.clone(), Access::Read).is_err());
    assert_eq!(
        tool("patch_board", patch.clone(), Access::Write)?["dry_run"],
        true
    );
    assert_eq!(load()?, before);
    patch["dry_run"] = json!(false);
    let applied = tool("patch_board", patch.clone(), Access::Write)?;
    assert_eq!(applied["changed"], true);
    assert!(tool("patch_board", patch, Access::Write).is_err());
    assert!(tool("auto_layout_board", request, Access::Read).is_err());
    let after = load()?;
    assert_eq!(after["scene"]["nodes"][0], before["scene"]["nodes"][0]);
    assert_eq!(after["scene"]["edges"][0]["tone"], "green");
    assert_eq!(after["scene"]["edges"][1]["dashed"], true);
    let check = tool("validate_board", json!({"id":1}), Access::Read)?;
    assert_eq!(check["issues"], json!([]));
    assert_eq!(check["version"], after["version"]);
    Ok(())
}

#[test]
fn short_feedback_uses_distinct_ports_and_preserves_a_fixed_endpoint() {
    let mut scene = chain(2);
    scene["edges"].as_array_mut().unwrap().push(edge(1, 0));
    let mut pinned = scene.clone();
    let mut other = scene.clone();
    arrange(&mut scene, &[]).unwrap();
    let report = inspect(&scene);
    assert_eq!(report["feedback_edges"], json!(["e1_0"]));
    assert_eq!(report["counts"], json!({"cycle":1,"backward_edge":1}));
    assert_ne!(scene["edges"][0]["end"], scene["edges"][1]["start"]);
    arrange(&mut pinned, &["n0".into()]).unwrap();
    assert_eq!(pinned["nodes"][0], card(0, 0, 0));
    assert_eq!(inspect(&pinned)["counts"], report["counts"]);
    arrange(&mut other, &["n1".into()]).unwrap();
    assert_eq!(other["nodes"][1], card(1, 300, 0));
    assert_eq!(inspect(&other)["counts"], report["counts"]);
}

#[test]
fn empty_graph_and_unavoidable_obstacles_have_explicit_results() {
    let empty = call(&chain(0), "auto_layout_board", json!({})).unwrap();
    assert_eq!(empty["operations"], json!([]));
    assert_eq!(empty["after"]["truncated"], false);
    let mut scene = chain(3);
    scene["nodes"][0]["x"] = json!(999999);
    let plan = call(
        &scene,
        "auto_layout_board",
        json!({"fixed_node_ids":["n0"]}),
    )
    .unwrap();
    assert_eq!(plan["after"]["counts"]["position_limit"], 2);
    apply(&mut scene, &plan);
    assert_eq!(scene["nodes"][0]["x"], 999999);
    for node in scene["nodes"].as_array().unwrap() {
        for axis in ["x", "y"] {
            assert!(node[axis].as_f64().unwrap().abs() <= 1e6);
        }
    }
}

#[test]
fn limited_diagnostics_keep_geometry_examples_and_flag_partial_cycle_ids() {
    let mut scene = chain(20);
    scene["edges"].as_array_mut().unwrap().push(edge(19, 0));
    let report = inspect(&scene);
    assert_eq!(report["truncated"], true);
    assert_eq!(report["geometry_complete"], true);
    assert_eq!(report["issues"][0]["node_count"], 20);
    assert_eq!(
        report["issues"][0]["node_ids"].as_array().unwrap().len(),
        16
    );
    scene["edges"] = json!([]);
    scene["nodes"][1]["x"] = json!(5);
    let report = call(&scene, "validate_board", json!({"limit":2})).unwrap();
    assert_eq!(report["issues"][0]["code"], "node_overlap");
    assert_eq!(report["issues"][1]["code"], "isolated_card");
    assert_eq!(report["counts"]["isolated_card"], 20);
}

#[test]
fn user_ports_and_positions_win_on_a_partially_specified_new_board() {
    let mut scene = chain(3);
    scene["nodes"][1]["x"] = json!(0);
    scene["nodes"][1]["y"] = json!(380);
    scene["edges"][1]["start"] = json!("t");
    let fixed = vec!["n0".into(), "n1".into()];
    arrange(&mut scene, &fixed).unwrap();
    assert_eq!(scene["edges"][0]["start"], "b");
    assert_eq!(scene["edges"][0]["end"], "t");
    assert_eq!(scene["edges"][1]["start"], "t");
    assert_eq!(scene["nodes"][0], card(0, 0, 0));
    assert_eq!(scene["nodes"][1], card(1, 0, 380));
}

#[test]
fn creation_uses_live_tag_order_without_copying_membership_into_the_scene() -> Result<()> {
    use crate::{
        agents::{execute_with_access, Access, Action},
        store::{generation, Library},
    };

    let dir = tempfile::tempdir()?;
    let db = Library::open(dir.path().into())?;
    let generation = generation(&*db.conn()?)?;
    let rpc = |mut args: Value| -> Result<Value> {
        args["generation"] = json!(generation);
        db.execute(serde_json::from_value(args)?)
    };
    rpc(json!({"op":"createTag","name":"First"}))?;
    rpc(json!({"op":"createTag","name":"Second"}))?;
    rpc(
        json!({"op":"add","items":[{"body":"Start"},{"body":"Lower","tag_ids":[2]},
        {"body":"Upper","tag_ids":[1]}]}),
    )?;
    let create = Action::parse(
        "create_board",
        json!({
            "name":"New map","generation":generation,"pins":[{"tag":1},{"tag":2}],
            "blocks":[{"id":"a","item":1,"common":true,"x":340,"y":500},
                {"id":"b","item":2},{"id":"c","item":3}],
            "links":[{"from":"a","to":"b","label":"Explore"},{"from":"a","to":"c","label":"Try"}]
        }),
    )?;
    let result = execute_with_access(&db, create, Access::Add)?;
    let file = rpc(json!({"op":"board","id":result["id"]}))?;
    let scene = &file["scene"];
    let graph = Graph::new(scene, &[])?;
    let nodes = &graph.original.nodes;
    assert_eq!(nodes[0].x, 340.);
    assert_eq!(nodes[0].y, 500.);
    assert!(nodes[2].y < nodes[0].y && nodes[0].y < nodes[1].y);
    for node in scene["nodes"].as_array().unwrap() {
        assert!(node.get("tag_ids").is_none());
        assert!(node.get("tagIds").is_none());
    }
    let scoped = || -> Result<Value> {
        let input = Action::parse("validate_board", json!({"id":result["id"],"tag_id":1}))?;
        execute_with_access(&db, input, Access::Read)
    };
    assert_eq!(scoped()?["node_count"], 2);
    rpc(json!({"op":"setMaterialTags","ids":[3],"tag_ids":[1],"mode":"remove"}))?;
    assert_eq!(scoped()?["node_count"], 1);
    Ok(())
}
