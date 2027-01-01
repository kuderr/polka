use super::*;
use crate::store::{generation, Request, Shared};
use std::sync::mpsc;
use tempfile::{tempdir, TempDir};

fn rpc(app: &Shared, args: Value) -> Result<Value> {
    app.execute(serde_json::from_value::<Request>(args)?)
}

fn fixture(bodies: &[String]) -> Result<(TempDir, Shared, String)> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().into())?;
    let expected = generation(&*app.conn()?)?;
    let notes: Vec<_> = bodies.iter().map(|body| json!({"body":body})).collect();
    rpc(&app, json!({"op":"add","items":notes}))?;
    assert!(app.long_notes.lock().index.is_none());
    Ok((dir, app, expected))
}

#[test]
fn common_text_matches_full_unicode_folding_and_falls_back_on_combinations() {
    let alphabet = (0u8..=127)
        .map(char::from)
        .chain('А'..='я')
        .chain("Ёё«»—–…“”·№".chars());
    let all: String = alphabet.collect();
    assert!(matches!(
        simple_alias("уже готово — «план» № 1"),
        Some(Cow::Borrowed(_))
    ));
    for suffix in ["", "Е\u{308}лка", "A\u{030a}Σ", "ÅΣΣ👩", "한"] {
        let raw = format!("{all}{suffix}");
        let expected = raw
            .nfc()
            .collect::<String>()
            .to_lowercase()
            .replace('ё', "е");
        assert_eq!(alias(&raw), expected);
        assert_eq!(simple_alias(&raw).is_some(), suffix.is_empty());
    }
}

#[test]
fn normalization_matches_shelf_alias_including_contextual_lowercase() {
    // Corresponding JS fixture: raw.normalize().toLowerCase().replaceAll('ё', 'е')
    for (raw, expected) in [
        ("ΟΣ", "ος"),
        ("ΟΣΟΣ", "οσος"),
        ("ΟΣΑ", "οσα"),
        ("Α\u{301}Σ", "άς"),
        ("ΣΣ", "σς"),
        ("ΣΣ\u{301}A", "σσ\u{301}a"),
        ("fooΣ\u{301}", "fooς\u{301}"),
        ("ПЕ\u{308}СТРЫЙ", "пестрый"),
        ("İ", "i\u{307}"),
        ("Cafe\u{301}", "café"),
        ("Straße", "straße"),
        ("A\u{30A}\u{301}", "ǻ"),
        ("か\u{3099}", "が"),
        ("한", "한"),
    ] {
        assert_eq!(alias(raw), expected, "{raw}");
    }
}

#[tokio::test]
async fn complete_text_includes_hidden_material_and_preserves_term_indices() -> Result<()> {
    let bodies = [
        "🌿".repeat(INLINE_LIMIT),
        format!("{}e\u{301}β ТЁПЛЫЙ", "🌿".repeat(INLINE_LIMIT - 1)),
        format!("{}ΟΣΑ one-two-three", "x".repeat(INLINE_LIMIT - 2)),
        format!("{}\0after-null", "x".repeat(INLINE_LIMIT)),
    ];
    let (_dir, app, generation) = fixture(&bodies)?;
    rpc(&app, json!({"op":"trash","ids":[3],"trashed":true}))?;
    let search = |terms: Value| {
        rpc(
            &app,
            json!({"op":"bodySearch","generation":generation,"terms":terms}),
        )
    };
    assert_eq!(search(json!([]))?["hits"], json!([]));
    assert_eq!(search(json!(["", " "]))?["hits"], json!([]));
    assert!(app.long_notes.lock().index.is_none());
    assert!(search(json!(vec!["x"; 257])).is_err());
    let words = json!([
        "🌿éβ",
        "-two-",
        "теплый",
        "ΟΣ",
        "éβ",
        "οσα",
        "after-null",
        "",
        "Тёплый"
    ]);
    let before = app.sync_token();
    let result = search(words.clone())?;
    assert_eq!(
        result["hits"],
        json!([
            {"id":2,"terms":[0,2,4,8]},
            {"id":3,"terms":[1,5]},
            {"id":4,"terms":[6]}
        ])
    );
    assert_eq!(result["rev"], before.1);
    assert_eq!(result["generation"], generation);
    assert_eq!(search(words)?, result);
    assert_eq!(app.sync_token(), before);
    assert!(!result.to_string().contains("one-two-three"));
    assert_eq!(
        app.long_notes.lock().index.as_ref().unwrap().entries.len(),
        3
    );
    for id in ["", "different"] {
        assert!(rpc(
            &app,
            json!({"op":"bodySearch","generation":id,"terms":["🌿"]})
        )
        .is_err());
    }
    // A cached result does not add fields or abbreviated text to an archive.
    let archive = app.archive_snapshot()?;
    assert!(archive.get("hits").is_none());
    assert!(archive.get("long_notes").is_none());
    assert!(archive["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|row| row["body"] == bodies[1]));
    Ok(())
}

#[test]
fn masks_and_the_uncached_tail_are_exact_even_for_one_byte_queries() -> Result<()> {
    let bodies: Vec<_> = (0..12)
        .map(|id| format!("{} unique-{id} ÅΣ", "z".repeat(3072)))
        .collect();
    let (_dir, app, generation) = fixture(&bodies)?;
    let mut snapshot = Snapshot {
        generation,
        rev: app.sync_token().1,
        entries: Vec::new(),
        tail: None,
    };
    let mut build = Search {
        terms: vec![],
        hits: vec![],
    };
    let db = app.conn()?;
    build.scan(&db, 1, Some(&mut snapshot), 4608)?;
    assert!(matches!(snapshot.entries[0].1, Entry::Text(_)));
    assert!(matches!(snapshot.entries[1].1, Entry::Mask(_)));
    assert!(snapshot.tail.is_some());
    for words in [
        vec!["z"],
        vec!["å"],
        vec!["-1"],
        vec!["unique-10", "missing"],
        vec!["unique-1", "unique-2", "unique-3", "unique-4", "unique-9"],
        vec!["ς", "e-8", "ÅΣ"],
    ] {
        let terms: Vec<_> = words
            .iter()
            .enumerate()
            .map(|(i, term)| (i, alias(term)))
            .collect();
        let mut indexed = Search {
            terms: terms.clone(),
            hits: Vec::new(),
        };
        indexed.indexed(&db, &snapshot)?;
        let mut scan = Search {
            terms,
            hits: Vec::new(),
        };
        scan.scan(&db, 1, None, 0)?;
        assert_eq!(indexed.hits, scan.hits, "{words:?}");
    }
    let mut subset = Search {
        terms: vec![(0, Cow::Borrowed("unique-"))],
        hits: Vec::new(),
    };
    subset.selected(&db, &[11, 1, 2, 11], Some(&snapshot))?;
    assert_eq!(
        subset.hits,
        vec![
            json!({"id":1,"terms":[0]}),
            json!({"id":2,"terms":[0]}),
            json!({"id":11,"terms":[0]})
        ]
    );
    // A deliberately saturated mask must never produce a false positive.
    if let Entry::Mask(mask) = &mut snapshot.entries[1].1 {
        mask.fill(0xff)
    }
    let mut missing = Search {
        terms: vec![(0, Cow::Borrowed("unknown"))],
        hits: Vec::new(),
    };
    missing.indexed(&db, &snapshot)?;
    assert!(missing.hits.is_empty());
    Ok(())
}

#[tokio::test]
async fn edits_purge_restore_and_expiry_discard_cached_text() -> Result<()> {
    let (_dir, app, generation) = fixture(&[format!("{} original", "x".repeat(INLINE_LIMIT))])?;
    let search = || {
        rpc(
            &app,
            json!({"op":"bodySearch","generation":generation,"terms":["original","updated"]}),
        )
    };
    assert_eq!(search()?["hits"], json!([{"id":1,"terms":[0]}]));
    let zip = crate::backup::backup(app.clone())?;
    let weak = Arc::downgrade(&app.long_notes.0);
    assert!(expires_in(&weak).is_some());
    app.long_notes.lock().deadline = Some(Instant::now() - Duration::from_secs(1));
    assert!(expires_in(&weak).is_none());
    assert!(app.long_notes.lock().index.is_none());
    search()?;
    rpc(
        &app,
        json!({"op":"edit","id":1,"title":"Note","body":format!("{} updated","x".repeat(INLINE_LIMIT))}),
    )?;
    assert!(app.long_notes.lock().index.is_none());
    assert_eq!(search()?["hits"], json!([{"id":1,"terms":[1]}]));
    rpc(&app, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert_eq!(search()?["hits"], json!([{"id":1,"terms":[1]}]));
    rpc(&app, json!({"op":"purge","ids":[1]}))?;
    assert!(app.long_notes.lock().index.is_none());
    assert_eq!(search()?["hits"], json!([]));
    crate::backup::restore(app.clone(), zip.reopen()?)?;
    assert!(app.long_notes.lock().index.is_none());
    assert!(search().is_err());
    let current = crate::store::generation(&*app.conn()?)?;
    let restored = rpc(
        &app,
        json!({"op":"bodySearch","generation":current,"terms":["original","updated"]}),
    )?;
    assert_eq!(restored["hits"], json!([{"id":1,"terms":[0]}]));
    Ok(())
}

#[test]
fn concurrent_writer_does_not_wait_for_a_scan_or_publish_its_stale_copy() -> Result<()> {
    let (_dir, app, generation) = fixture(&[format!("{} old", "x".repeat(INLINE_LIMIT))])?;
    let (ready, ready_rx) = mpsc::channel();
    let (release, release_rx) = mpsc::channel();
    let reader = app.clone();
    let checkpoint = generation.clone();
    let thread = std::thread::spawn(move || {
        reader.read_archive(|db, rev| {
            let mut snapshot = Snapshot {
                generation: checkpoint,
                rev,
                entries: Vec::new(),
                tail: None,
            };
            Search {
                terms: Vec::new(),
                hits: Vec::new(),
            }
            .scan(db, 1, Some(&mut snapshot), BUDGET)?;
            ready.send(())?;
            release_rx.recv_timeout(Duration::from_secs(10))?;
            reader.long_notes.store(&reader, snapshot);
            Ok(())
        })
    });
    ready_rx.recv_timeout(Duration::from_secs(5))?;
    let writer = app.clone();
    let (done, done_rx) = mpsc::channel();
    let update = std::thread::spawn(move || {
        done.send(rpc(
            &writer,
            json!({
                "op":"edit","id":1,"title":"Note","body":format!("{} new","x".repeat(INLINE_LIMIT))
            }),
        ))
    });
    let changed = done_rx.recv_timeout(Duration::from_secs(3));
    release.send(())?;
    update.join().unwrap().unwrap();
    thread.join().unwrap()?;
    changed??;
    assert!(app.long_notes.lock().index.is_none());
    assert_eq!(
        app.search_long_notes(&generation, &["old".into(), "new".into()], &[])?["hits"],
        json!([{"id":1,"terms":[1]}])
    );
    Ok(())
}

#[tokio::test]
async fn selected_board_ids_are_exact_without_populating_a_partial_index() -> Result<()> {
    let bodies: Vec<_> = (1..=12)
        .map(|id| format!("{} item-{id}", "x".repeat(INLINE_LIMIT)))
        .collect();
    let (_dir, app, generation) = fixture(&bodies)?;
    rpc(&app, json!({"op":"trash","ids":[3],"trashed":true}))?;
    let selected = |ids: Vec<i64>| {
        rpc(
            &app,
            json!({"op":"bodySearch","generation":generation,"ids":ids,
        "terms":["item-3","item-11","item-4","item-5"]}),
        )
    };
    let small = vec![11, 4, 3, 4, 12345];
    let large = vec![11, 4, 3, 4, 12, 8, 7, 9, 10, 6];
    let expected = json!([{"id":3,"terms":[0]},{"id":4,"terms":[2]},{"id":11,"terms":[1]}]);
    assert_eq!(selected(small.clone())?["hits"], expected);
    assert_eq!(selected(large.clone())?["hits"], expected);
    assert!(app.long_notes.lock().index.is_none());
    assert_eq!(selected(vec![])?["hits"].as_array().unwrap().len(), 4);
    let warm = app.long_notes.lock().index.clone().unwrap();
    assert_eq!(selected(small)?["hits"], expected);
    assert_eq!(selected(large)?["hits"], expected);
    assert!(Arc::ptr_eq(
        &warm,
        app.long_notes.lock().index.as_ref().unwrap()
    ));
    assert!(selected(vec![0]).is_err());
    assert!(selected(vec![1; 3001]).is_err());
    assert_eq!(
        selected(vec![3; 3000])?["hits"],
        json!([{"id":3,"terms":[0]}])
    );
    Ok(())
}
