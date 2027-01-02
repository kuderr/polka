// Exercise the same successful writes through a live owner and through stdio
// with the library closed. Every ID and generation comes from this test run.
import assert from 'node:assert/strict'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const target = ({ id, version }) => ({ id, expected_version: version })
const ids = (rows) => rows.map(({ id }) => id).sort((a, b) => a - b)

async function exercise(offline) {
  const root = await fresh()
  let owner = await start(root)
  try {
    await owner.rpc('previews', { done: false })
    await owner.rpc('agentAccess', { id: 4 })
    if (offline) await owner.stop()
    const { call } = await connectToMcp(owner, { access: 'full', current: offline })
    const peer = await connectToMcp(owner, { access: 'full' })
    const limited = await connectToMcp(owner, { access: 'read_add' })
    const reader = await connectToMcp(owner, { access: 'read' })
    const tools = await inspectTools(reader.send, 1)
    const schema = tools.find((tool) => tool.name === 'search_materials').inputSchema.properties
    for (const key of ['added_days', 'time_zone', 'as_of_ms']) assert.ok(schema[key])
    assert.equal(schema.added_days.minimum, 1)
    assert.equal(schema.added_days.maximum, 366)
    const overview = await call('library_overview')
    assert.equal(overview.access, 'full')
    const generation = overview.library_id
    assert.ok(generation)
    const run = (tool, args = {}) => call(tool, { generation, ...args })
    const fails = async (tool, args, expected) => {
      const error = await call(tool, { generation, ...args }, true)
      assert.equal(error.code, expected, tool)
      return error
    }
    const card = (id) => run('read_material', { id })
    const board = (id) => run('read_board', { id, full: true })
    const tag = async (id) => (await run('list_tags')).tags.find((t) => t.id === id)
    const materials = async (...ids) => (await run('batch_read_materials', { ids })).items.map(target)

    const create = { request_id: 'first', name: ' #Café Guide ', color: '#AA0000' }
    const source = (await run('create_tag', create)).id
    assert.equal((await run('create_tag', create)).replayed, true)
    const duplicate = await run('create_tag', { name: 'CAFE\u0301 guide', color: '#abcdef' })
    assert.equal(duplicate.id, source)
    assert.equal(duplicate.changed, false)
    assert.equal(duplicate.color, '#aa0000')
    const destination = (await run('create_tag', { name: 'XR', color: '#0000aa' })).id
    const spare = (await run('create_tag', { name: 'Later' })).id
    const first = await run('list_tags', { limit: 1 })
    assert.equal(first.total, 3)
    assert.equal(first.next_offset, 1)
    const next = await run('list_tags', { offset: first.next_offset, expected_version: first.version })
    assert.deepEqual(ids([...first.tags, ...next.tags]), [source, destination, spare])
    assert.deepEqual(ids((await run('list_tags', { query: '#ＣＡＦÉ' })).tags), [source])
    await fails('create_tag', { generation: 'different', name: 'Unused' }, 'conflict')
    await fails('update_tag', { ...target(await tag(source)), name: 'xr' }, 'invalid_request')
    await fails('update_tag', { ...target(await tag(source)), color: null }, 'invalid_arguments')

    const url = 'https://example.org/shared'
    const {
      ordered: [shared, lesson, plain, hidden],
    } = await run('add_materials', {
      items: [
        { title: 'Shared', url, tag_ids: [source, destination] },
        { body: 'One direction', tag_ids: [source] },
        { body: 'Literal #XR' },
        { body: 'Hidden lesson', tag_ids: [source] },
      ],
    })
    const repeated = await limited.call('add_materials', { generation, items: [{ url, tag_ids: [spare] }] })
    assert.deepEqual(repeated.duplicates, [shared])
    assert.deepEqual((await card(shared)).tag_ids, [source, destination])
    await fails('list_tags', { offset: 1, expected_version: first.version }, 'conflict')
    const search = async (tag_mode, tag_ids = []) =>
      ids((await run('search_materials', { tag_mode, tag_ids })).items)
    assert.deepEqual(await search('any', [source, destination]), [shared, lesson, hidden])
    assert.deepEqual(await search('all', [source, destination]), [shared])
    assert.deepEqual(await search('untagged'), [plain])
    const rolling = {
      library_id: generation,
      added_days: 7,
      time_zone: 'Asia/Tokyo',
      as_of_ms: (await card(hidden)).created_ms,
      kind: 'note',
      tag_ids: [source],
      limit: 1,
    }
    const firstDay = await reader.call('search_materials', rolling)
    assert.deepEqual(
      firstDay.items.map((item) => item.id),
      [hidden]
    )
    assert.equal(firstDay.next_offset, 1)
    assert.deepEqual(await reader.call('search_materials', rolling), firstDay)
    const secondDay = await reader.call('search_materials', { ...rolling, offset: firstDay.next_offset })
    assert.deepEqual(
      secondDay.items.map((item) => item.id),
      [lesson]
    )
    assert.equal(secondDay.next_offset, null)
    assert.deepEqual(secondDay.added_window, firstDay.added_window)
    const after = await reader.call('search_materials', {
      ...rolling,
      as_of_ms: firstDay.added_window.end_ms + 6 * 86400000,
    })
    assert.deepEqual(after.items, [])
    assert.equal(
      (await reader.call('search_materials', { ...rolling, library_id: 'old' }, true)).code,
      'conflict'
    )
    assert.equal(
      (await reader.call('search_materials', { ...rolling, added_days: 0 }, true)).code,
      'invalid_request'
    )
    assert.equal(
      (
        await reader.call(
          'set_material_tags',
          { generation, mode: 'add', items: await materials(plain), tag_ids: [source] },
          true
        )
      ).code,
      'access_denied'
    )
    const plan = await run('create_study_list', { name: 'Course', items: [shared, hidden, lesson] })
    const study = () => run('read_study_list', { id: plan.id })
    await run('set_study_progress', { ...target(await study()), items: [hidden], done: true })

    const directions = (color) => [
      { tag: source, color: '#ff0000' },
      { tag: spare },
      { tag: destination, color },
    ]
    const original = await run('create_board', {
      name: 'Directions',
      blocks: [
        { id: 'shared', item: shared, x: 0, y: 0 },
        { id: 'lesson', item: lesson, x: 360, y: 0 },
        { id: 'note', text: 'Local', x: 0, y: 300, tag_ids: [source, destination] },
      ],
      links: [{ id: 'wire', from: 'note', to: 'shared', tag_ids: [source, destination] }],
      pins: directions('#0000ff'),
    })
    const map = original.id
    const removed = await run('create_board', {
      name: 'Archived',
      blocks: [{ id: 'hidden', item: hidden }],
      pins: [{ tag: source }],
    })
    const trashedBoard = await run('delete_board', target(await board(removed.id)))
    const trashedCard = (await run('delete_materials', { items: await materials(hidden) })).items[0]
    const before = await tag(source)
    assert.deepEqual([before.count, before.boards, before.pins], [2, 1, 1])

    // Replacing a batch must show the exact removals and fail as a whole
    // when the second card changes after the preview.
    const batch = { mode: 'replace', tag_ids: [spare], items: await materials(lesson, plain) }
    const preview = await run('set_material_tags', { ...batch, dry_run: true })
    assert.equal(preview.count, 2)
    assert.deepEqual(preview.board_ids, [map])
    assert.deepEqual(
      preview.items.map((row) => row.removed),
      [[source], []]
    )
    assert.deepEqual((await card(lesson)).tag_ids, [source])
    assert.equal(
      (await limited.call('set_material_tags', { generation, ...batch }, true)).code,
      'access_denied'
    )
    await fails('set_material_tags', { items: batch.items, tag_ids: [] }, 'invalid_arguments')
    await fails('set_material_tags', { ...batch, tag_ids: [spare, spare] }, 'invalid_request')
    await peer.call('update_material', { generation, ...batch.items[1], title: 'New title' })
    assert.equal((await fails('set_material_tags', batch, 'conflict')).id, plain)
    assert.deepEqual((await card(lesson)).tag_ids, [source])
    batch.items = await materials(lesson, plain)
    const applied = await run('set_material_tags', batch)
    assert.deepEqual(applied.ids, [lesson, plain])
    assert.deepEqual(
      applied.items.map((row) => row.added),
      [[spare], [spare]]
    )
    assert.equal(
      (await run('set_material_tags', { ...batch, items: applied.items.map(target) })).changed,
      false
    )
    await run('set_material_tags', { mode: 'add', tag_ids: [source], items: await materials(lesson) })
    await run('set_material_tags', {
      mode: 'remove',
      tag_ids: [spare],
      items: await materials(lesson, plain),
    })
    assert.deepEqual((await card(lesson)).tag_ids, [source])
    assert.deepEqual((await card(plain)).tag_ids, [])

    const rename = { ...target(await tag(source)), name: 'Lighting' }
    const renamed = await run('update_tag', rename)
    assert.equal(renamed.color, '#aa0000')
    assert.deepEqual(renamed.pinned_board_ids, [map])
    await fails('update_tag', rename, 'conflict')
    const merge = async () => ({
      ...target(await tag(source)),
      to: destination,
      to_version: (await tag(destination)).version,
    })
    const old = await merge()
    const impact = await run('merge_tags', { ...old, dry_run: true })
    assert.deepEqual([impact.count, impact.duplicates, impact.reassigned], [2, 1, 1])
    assert.deepEqual(
      [impact.pins, impact.duplicate_pins, impact.pin_conflicts, impact.local_assignments],
      [1, 1, 1, 2]
    )
    assert.equal(impact.color_conflict, true)
    assert.deepEqual(impact.board_ids, [map])
    const oldHead = await board(map)
    assert.deepEqual(oldHead.scene.pins, directions('#0000ff'))
    await peer.call('patch_board', { generation, ...target(oldHead), pins: directions('#1111ff') })
    const conflict = await fails('merge_tags', old, 'conflict')
    assert.equal(conflict.id, destination)
    assert.equal((await tag(source)).name, 'Lighting')
    const prior = await board(map)
    const accepted = await merge()
    const verified = await run('merge_tags', { ...accepted, dry_run: true })
    assert.equal(verified.pin_conflicts, 1)
    const merged = await run('merge_tags', accepted)
    assert.equal(merged.id, destination)
    assert.equal(merged.base_version, accepted.to_version)
    assert.equal(merged.source_version, accepted.expected_version)
    assert.equal(merged.version, (await tag(destination)).version)
    assert.equal(await tag(source), undefined)
    assert.deepEqual((await card(shared)).tag_ids, [destination])
    assert.deepEqual((await card(lesson)).tag_ids, [destination])
    assert.deepEqual(await search('any', [destination]), [shared, lesson])
    const mergedPins = [{ tag: destination, color: '#1111ff' }, { tag: spare }]
    const current = await board(map)
    assert.ok(current.version > prior.version)
    assert.deepEqual(current.scene.pins, mergedPins)
    assert.deepEqual(current.scene.nodes.find((n) => n.id === 'note').tagIds, [destination])
    assert.deepEqual(current.scene.edges[0].tagIds, [destination])
    await fails('patch_board', { ...target(prior), pins: [] }, 'conflict')
    await fails('merge_tags', accepted, 'conflict')

    // Both historical heads must use the surviving tag. Restoring a previous
    // color changes the head version without bringing the merged tag back.
    const history = await run('list_board_versions', target(current))
    for (const { version } of [oldHead, prior])
      assert.ok(history.versions.some((row) => row.version === version))
    await run('restore_board_version', { ...target(current), version: oldHead.version })
    const earlier = await board(map)
    assert.ok(earlier.version > current.version)
    assert.deepEqual(earlier.scene.pins, [{ tag: destination, color: '#0000ff' }, { tag: spare }])
    assert.deepEqual(earlier.scene.edges[0].tagIds, [destination])
    await run('restore_board_version', { ...target(earlier), version: prior.version })
    assert.deepEqual((await board(map)).scene.pins, mergedPins)

    // A hidden material and board were rewritten too. Neither stale restore
    // should succeed. Confirm the revised IDs and versions before retrying.
    const restoreRevised = async (kind, row) => {
      const stale = await fails('restore_items', { kind, items: [target(row)] }, 'conflict')
      assert.equal(stale.id, row.id)
      assert.ok(stale.current_version > row.version)
      await run('restore_items', { kind, items: [{ id: row.id, expected_version: stale.current_version }] })
    }
    await restoreRevised('board', trashedBoard)
    await restoreRevised('material', trashedCard)
    assert.deepEqual((await card(hidden)).tag_ids, [destination])
    assert.deepEqual((await board(removed.id)).scene.pins, [{ tag: destination }])
    assert.deepEqual(
      (await study()).steps.map(({ id, done, tag_ids }) => [id, done, tag_ids]),
      [
        [shared, false, [destination]],
        [hidden, true, [destination]],
        [lesson, false, [destination]],
      ]
    )

    const toDelete = target(await tag(destination))
    const deleted = await run('delete_tag', toDelete)
    assert.equal(deleted.count, 3)
    assert.equal(await tag(destination), undefined)
    assert.deepEqual((await card(shared)).tag_ids, [])
    assert.deepEqual(await search('untagged'), [shared, lesson, plain, hidden])
    const redacted = await board(map)
    assert.deepEqual(redacted.scene.pins, [{ tag: spare }])
    assert.deepEqual(redacted.scene.edges[0].tagIds ?? [], [])
    await peer.call('patch_board', {
      generation,
      ...target(redacted),
      operations: [{ op: 'move_node', id: 'note', x: 50, y: 350 }],
    })
    await fails(
      'set_material_tags',
      { mode: 'add', tag_ids: [destination], items: await materials(plain) },
      'invalid_request'
    )
    await fails('restore_items', { kind: 'tag', items: [toDelete] }, 'conflict')
    const recovered = await run('restore_items', { kind: 'tag', items: [target(deleted)] })
    assert.deepEqual(recovered.ids, [destination])
    const restored = await board(map)
    assert.deepEqual(restored.scene.pins, mergedPins)
    const note = restored.scene.nodes.find((node) => node.id === 'note')
    assert.deepEqual([note.x, note.y, note.tagIds], [50, 350, [destination]])
    assert.deepEqual(restored.scene.edges[0].tagIds, [destination])
    assert.deepEqual((await card(shared)).tag_ids, [destination])
    assert.equal((await tag(destination)).count, 3)

    if (offline) owner = await start(root)
    const state = await owner.rpc('state')
    assert.deepEqual(ids(state.tags), [destination, spare])
    assert.deepEqual(state.itemTags, [
      [shared, destination],
      [lesson, destination],
      [hidden, destination],
    ])
    assert.deepEqual((await owner.rpc('board', { id: map })).scene.pins, mergedPins)
    console.log(
      'MCP tags PASS · ' +
        (offline ? 'closed library' : 'live owner') +
        ' · assignments, stale batches, pin conflicts, merge and restore'
    )
  } finally {
    await closeMcpClients()
    await owner.stop()
  }
}

await exercise(false)
await exercise(true)
