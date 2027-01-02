import assert from 'node:assert/strict'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

// A complete read returns a receipt only on the last page. Keep the scene
// independent of display metadata and reconstruct both arrays in their order.
async function complete(call, id, limit = 2) {
  const first = await call('read_board', { id, full: true, limit })
  const { generation, version } = first
  const scene = structuredClone(first.scene)
  let page = first
  while (page.next_offset != null) {
    assert.equal(page.read_token, undefined)
    assert.ok(page.next_cursor && page.next_offset > page.offset)
    page = await call('read_board', {
      id,
      full: true,
      limit,
      generation,
      expected_version: version,
      offset: page.next_offset,
      cursor: page.next_cursor,
    })
    assert.equal(page.version, version)
    assert.deepEqual(page.scene.pins, first.scene.pins)
    scene.nodes.push(...page.scene.nodes)
    scene.edges.push(...page.scene.edges)
  }
  assert.equal(scene.nodes.length, first.block_count)
  assert.equal(scene.edges.length, first.link_count)
  assert.ok(page.read_token)
  return { id, generation, expected_version: version, read_token: page.read_token, scene }
}

async function setup(db) {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 4 })
  const state = await db.rpc('state')
  const generation = state.generation ?? state.identity
  const {
    ids: [secret, shared],
  } = await db.rpc('add', {
    items: [{ body: 'Private material' }, { body: 'Shared lesson' }],
  })
  const { id: first } = await db.rpc('createTag', { name: 'World', generation })
  const { id: second } = await db.rpc('createTag', { name: 'Private tag', generation })
  const save = (name, scene) => db.rpc('saveBoard', { name, scene, board_format: 4, generation })
  const target = await save('Private target', {
    nodes: [{ id: 'root', kind: 'note', text: 'Start', w: 200, h: 110 }],
    edges: [],
  })
  const board = await save('Map', {
    pins: [{ tag: first, color: '#887766' }, { tag: second }],
    nodes: [
      { id: 'hidden', kind: 'card', item: secret, done: true, w: 200, h: 130 },
      {
        id: 'gate',
        kind: 'note',
        text: 'Private caption',
        link: { board: target.id, node: 'root' },
        x: 350,
        w: 190,
        h: 130,
      },
      { id: 'lesson', kind: 'card', item: shared, done: true, common: true, x: 700, w: 200, h: 130 },
      {
        id: 'step',
        kind: 'note',
        text: 'Goal',
        tone: 'mint',
        x: 1050,
        w: 190,
        h: 130,
        tagIds: [first, second],
      },
      {
        id: 'stroke',
        kind: 'ink',
        x: 1050,
        y: 180,
        w: 48,
        h: 20,
        points: [
          [0, 0],
          [30, 2],
        ],
        weight: 2,
      },
    ],
    edges: [
      { id: 'private', from: 'hidden', to: 'lesson', text: 'Start' },
      {
        id: 'follow',
        from: 'lesson',
        to: 'step',
        start: 'r',
        end: 'l',
        tagIds: [first, second],
        text: 'Then',
        dashed: true,
      },
    ],
  })
  await db.rpc('trash', { ids: [secret], trashed: true })
  const tag = (await db.rpc('state')).tags.find((v) => v.id === second)
  await db.rpc('deleteTag', { generation, id: second, version: tag.version })
  return { generation, first, second, secret, shared, target, board }
}

async function exercise(open) {
  const root = await fresh()
  let db = await start(root)
  try {
    const { generation, first, second, secret, shared, target, board } = await setup(db)
    if (!open) await db.stop()
    const { call } = await connectToMcp(db, { access: 'full', current: !open })
    const { id } = board
    const history = () => call('list_board_versions', { id, generation })
    const stamp = (version) => ({ id, generation, expected_version: version })
    const read = () => complete(call, id)
    assert.equal((await call('library_overview')).access, 'full')
    const compact = await call('read_board', { id })
    assert.equal(compact.read_token, undefined)
    // Hiding a local tag changes the editable projection even though the
    // stored scene still retains the now-protected assignment.
    assert.ok(compact.version > board.version)
    const base = stamp(compact.version)
    const page = await call('read_board', { id, full: true, limit: 1 })
    await call('read_board', { ...base, full: true, offset: 2, cursor: page.next_cursor }, true)
    const before = await read()
    const targetTrash = await call('delete_board', {
      generation,
      id: target.id,
      expected_version: target.version,
    })
    // The target changed visibility without changing the source board version.
    const original = await read()
    assert.equal(original.expected_version, before.expected_version)
    assert.notEqual(original.read_token, before.read_token)
    await call('update_board', { ...original, read_token: before.read_token }, true)
    assert.equal(original.scene.nodes[0].unavailable, true)
    assert.equal(original.scene.nodes[0].item, undefined)
    assert.equal(original.scene.nodes[0].done, undefined)
    assert.equal(original.scene.nodes[1].link_unavailable, true)
    assert.equal(original.scene.nodes[1].link, undefined)
    assert.deepEqual(original.scene.pins, [{ tag: first, color: '#887766' }])
    assert.deepEqual(original.scene.edges[1].tagIds, [first])
    assert.doesNotMatch(JSON.stringify(original), /Private (material|caption|target|tag)/)
    // Copying a conflicted local draft is a UI operation only. A tool call
    // must not use a source board ID to inherit unavailable references.
    await call(
      'create_board',
      { name: 'Forged copy', generation, source_board: id, blocks: [{ id: 'step', text: 'Goal' }] },
      true
    )
    const forged = structuredClone(original)
    forged.scene.nodes[0].item = secret
    await call('update_board', forged, true)
    forged.scene.nodes.shift()
    await call('update_board', { ...forged, allow_removals: true }, true)
    for (const operation of [
      { op: 'move_node', id: 'hidden', x: 1, y: 3 },
      { op: 'remove_node', id: 'gate' },
      { op: 'update_edge', id: 'follow', changes: { start: 'bad' } },
      { op: 'add_edge', edge: { id: 'invalid', from: 'step', to: 'missing' } },
      { op: 'update_node', id: 'step', changes: { tagIds: [second] } },
    ]) {
      await call(
        'patch_board',
        { ...base, operations: [{ op: 'move_node', id: 'step', x: 1, y: 2 }, operation] },
        true
      )
    }
    const proposal = {
      ...base,
      operations: [
        { op: 'move_node', id: 'step', x: 1200, y: 80 },
        { op: 'update_node', id: 'step', changes: { text: 'Практика' } },
        { op: 'update_edge', id: 'follow', changes: { text: 'Try', start: 'b' } },
        { op: 'add_node', node: { id: 'next', kind: 'note', x: 1540, y: 80, w: 130, h: 100, text: 'Check' } },
        { op: 'add_edge', edge: { id: 'check', from: 'step', to: 'next', text: 'Verify' } },
      ],
    }
    const rev = open ? (await db.rpc('state')).rev : null
    await call('patch_board', { ...proposal, validate: true }, true)
    const preview = await call('patch_board', { ...proposal, dry_run: true, validate: true })
    assert.equal(preview.validation.node_count, 6)
    assert.equal(preview.validation.edge_count, 3)
    assert.deepEqual(preview.diff.nodes.added, ['next'])
    assert.deepEqual(preview.diff.edges.added, ['check'])
    assert.deepEqual((await history()).versions, [])
    assert.deepEqual(await read(), original)
    if (open) {
      assert.equal((await db.rpc('state')).rev, rev)
      await db.rpc('agentAccess', { id: 2 })
      const denied = await call('patch_board', proposal, true)
      assert.equal(denied.code, 'access_denied')
      await db.rpc('agentAccess', { id: 4 })
      assert.deepEqual(await read(), original)
    }
    const wrong = await call('patch_board', { ...proposal, generation: 'another' }, true)
    assert.equal(wrong.code, 'conflict')
    const applied = await call('patch_board', proposal)
    assert.deepEqual(applied.diff, preview.diff)
    const late = await call('patch_board', proposal, true)
    assert.equal(late.code, 'conflict')
    assert.equal(late.current_version, applied.version)
    const changed = await read()
    assert.equal(changed.scene.edges[1].dashed, true)
    assert.equal(changed.scene.nodes[3].text, 'Практика')
    assert.equal((await call('update_board', changed)).changed, false)
    const partial = structuredClone(changed)
    partial.scene.nodes.pop()
    partial.scene.edges.pop()
    await call('update_board', partial, true)
    const diff = await call('update_board', { ...partial, dry_run: true, validate: true })
    assert.equal(diff.validation.node_count, 5)
    assert.equal(diff.validation.edge_count, 2)
    assert.deepEqual(diff.diff.nodes.removed, ['next'])
    assert.deepEqual(diff.diff.edges.removed, ['check'])
    delete partial.scene.pins
    delete partial.scene.nodes[2].done
    delete partial.scene.nodes[3].tone
    partial.scene.nodes[3].text = 'Changed'
    const updated = await call('update_board', { ...partial, allow_removals: true })
    const after = await read()
    assert.equal(after.scene.nodes[2].done, true)
    assert.equal(after.scene.nodes[3].tone, 'mint')
    assert.equal(after.scene.nodes[3].text, 'Changed')
    assert.deepEqual(after.scene.nodes[4], original.scene.nodes[4])
    assert.deepEqual(after.scene.pins, original.scene.pins)
    const cascade = await call('patch_board', {
      ...stamp(updated.version),
      dry_run: true,
      operations: [{ op: 'remove_node', id: 'step' }],
    })
    assert.deepEqual(cascade.diff.edges.removed, ['follow'])
    assert.deepEqual(
      (await history()).versions.map((v) => v.version),
      [applied.version, compact.version]
    )
    const recover = { ...stamp(updated.version), version: compact.version }
    const restorePreview = await call('restore_board_version', { ...recover, dry_run: true })
    assert.deepEqual(await read(), after)
    const recovered = await call('restore_board_version', recover)
    assert.deepEqual(recovered.diff, restorePreview.diff)
    assert.ok(recovered.version > updated.version)
    assert.deepEqual((await read()).scene, original.scene)
    const removed = await call('delete_board', stamp(recovered.version))
    assert.equal(removed.trash_id, id)
    await call('read_board', { id }, true)
    await call('list_board_versions', { id }, true)
    await call('render_board', { id }, true)
    assert.equal(
      (await call('library_overview')).boards.some((v) => v.id === id),
      false
    )
    const other = await call('create_board', {
      name: 'Map',
      blocks: [{ id: 'other', text: 'New board' }],
      generation,
    })
    const restore = {
      kind: 'board',
      generation,
      items: [
        { id, expected_version: removed.version },
        { id: target.id, expected_version: targetTrash.version },
      ],
    }
    const invalid = structuredClone(restore)
    invalid.items[1] = { id: other.id, expected_version: other.version }
    await call('restore_items', invalid, true)
    await call('read_board', { id }, true)
    const plan = await call('restore_items', { ...restore, dry_run: true })
    assert.equal(plan.restored[0].name, 'Map (2)')
    await call('read_board', { id }, true)
    const restored = await call('restore_items', restore)
    assert.equal(restored.restored[0].id, id)
    assert.equal(restored.restored[0].name, 'Map (2)')
    assert.deepEqual((await read()).scene, before.scene)
    assert.equal((await history()).versions.length, 3)
    if (!open) db = await start(root)
    const stored = await db.rpc('board', { id })
    assert.deepEqual(stored.scene.nodes[1].link, { board: target.id, node: 'root' })
    assert.equal(stored.scene.nodes[0].done, true)
    assert.equal(stored.scene.nodes[2].item, shared)
    assert.deepEqual(stored.scene.nodes[3].tagIds, [first, second])
    assert.deepEqual(stored.scene.edges[1].tagIds, [first, second])
    assert.equal(stored.scene.pins[1].tag, second)
    const finalState = await db.rpc('state')
    assert.equal(finalState.items.length, 2)
    const unchanged = await db.rpc('saveBoard', { ...stored, board_format: 4, generation })
    assert.equal(unchanged.version, stored.version)
    assert.equal((await db.rpc('state')).rev, finalState.rev)

    // A replacement prepared without the second tag must not discard that
    // tag if someone restores it between preview and commit.
    const stale = {
      ...stamp(stored.version),
      pins: [{ tag: first }],
      operations: [
        { op: 'update_node', id: 'step', changes: { tagIds: [first] } },
        { op: 'update_edge', id: 'follow', changes: { tagIds: [first] } },
      ],
    }
    const hiddenTag = finalState.tags.find((t) => t.id === second)
    if (!open) await db.stop()
    assert.equal((await call('patch_board', { ...stale, dry_run: true })).changed, true)
    await call('restore_items', {
      kind: 'tag',
      generation,
      items: [{ id: second, expected_version: hiddenTag.version }],
    })
    const conflict = await call('patch_board', stale, true)
    assert.equal(conflict.code, 'conflict')
    const refreshed = await read()
    assert.equal(conflict.current_version, refreshed.expected_version)
    assert.deepEqual(refreshed.scene.pins, stored.scene.pins)
    assert.deepEqual(refreshed.scene.nodes[3].tagIds, [first, second])
    assert.deepEqual(refreshed.scene.edges[1].tagIds, [first, second])
    assert.equal((await history()).versions.length, 3)
    await placeResults(db, generation, !open)
  } finally {
    await closeMcpClients()
    await db.stop()
  }
}

// Add search hits to an existing board at the minimum editing role. The
// compact read must reach the last page before deciding what is missing.
async function placeResults(db, generation, current) {
  const [reader, creator, writer] = await Promise.all(
    ['read', 'read_add', 'read_write'].map((access) => connectToMcp(db, { access, current }))
  )
  for (const [index, client] of [reader, creator, writer].entries())
    await inspectTools(client.send, index + 1)
  const { ordered } = await creator.call('add_materials', {
    generation,
    items: ['One', 'Two', 'Three'].map((name) => ({ body: 'Landscape ' + name })),
  })
  const { id } = await creator.call('create_board', {
    generation,
    name: 'Landscape studies',
    blocks: [
      { id: 'label', text: 'Keep both' },
      { id: 'copy', text: 'Keep both' },
      { id: 'first', item: ordered[1] },
    ],
  })
  const { call } = writer
  const info = (await call('library_overview')).boards.find((b) => b.id === id)
  const matches = (await call('search_materials', { query: 'landscape' })).items.map((i) => i.id)
  const base = { id, generation, expected_version: info.version }
  const blocks = []
  for (let offset = 0; offset != null;) {
    const page = await call('read_board', { ...base, limit: 1, offset })
    blocks.push(...page.blocks)
    offset = page.next_offset
  }
  const missing = (nodes) => matches.filter((item) => !nodes.some((n) => n.item === item))
  const pending = missing(blocks)
  assert.deepEqual(pending, [ordered[2], ordered[0]])
  const operations = pending.map((item, index) => ({
    op: 'add_node',
    node: { id: 'result' + item, kind: 'card', item, x: 1300 + index * 350, y: 0, w: 236, h: 202 },
  }))
  const patch = { ...base, operations }
  for (const client of [reader, creator])
    assert.equal((await client.call('patch_board', patch, true)).code, 'access_denied')
  const preview = await call('patch_board', { ...patch, dry_run: true, validate: true })
  assert.deepEqual((await call('read_board', base)).blocks, blocks)
  const saved = await call('patch_board', patch)
  assert.deepEqual(saved.diff, preview.diff)
  assert.equal((await call('patch_board', patch, true)).code, 'conflict')
  const applied = await call('read_board', { id, generation, expected_version: saved.version })
  assert.deepEqual(applied.blocks.slice(0, 3), blocks)
  assert.deepEqual(
    applied.blocks.slice(3).map((n) => n.item),
    pending
  )
  assert.deepEqual(missing(applied.blocks), [])
  const undo = {
    id,
    generation,
    expected_version: saved.version,
    operations: saved.diff.nodes.added.map((id) => ({ op: 'remove_node', id })),
  }
  const inverse = await call('patch_board', { ...undo, dry_run: true })
  assert.deepEqual(inverse.diff.nodes.removed, saved.diff.nodes.added)
  const undone = await call('patch_board', undo)
  assert.deepEqual(
    (await call('read_board', { id, generation, expected_version: undone.version })).blocks,
    blocks
  )
  assert.equal((await call('patch_board', undo, true)).code, 'conflict')
}

// Exercise the transport beyond the legacy 2 MiB limit. A full board still
// has to cross the owner endpoint intact after several bounded read pages.
async function largeReplacement() {
  const db = await start(await fresh())
  try {
    await db.rpc('agentAccess', { id: 4 })
    const { call } = await connectToMcp(db, { access: 'full' })
    const text = 'Учебная заметка '.repeat(1850)
    const nodes = Array.from({ length: 44 }, (_, i) => ({
      id: 'step' + i,
      kind: 'note',
      text: text + i,
      x: i * 320,
      y: 0,
      w: 200,
      h: 140,
    }))
    nodes[0].x = 945.3556267083401
    const { id } = await db.rpc('saveBoard', { name: 'Large', scene: { nodes, edges: [] } })
    const transfer = await complete(call, id, 100)
    assert.equal(transfer.scene.nodes[0].x, nodes[0].x)
    assert.ok(Buffer.byteLength(JSON.stringify(transfer)) > 2 * 1024 * 1024)
    transfer.scene.nodes.at(-1).text += ' ✓'
    const result = await call('update_board', transfer)
    assert.deepEqual(result.diff.nodes.updated, ['step43'])
    const saved = await db.rpc('board', { id })
    assert.deepEqual(saved.scene, transfer.scene)
  } finally {
    await closeMcpClients()
    await db.stop()
  }
}

await largeReplacement()
await exercise(true)
await exercise(false)
console.log(
  'MCP boards PASS · running owner and closed library, complete reads, protected data, atomic edits, history, Trash and restore'
)
