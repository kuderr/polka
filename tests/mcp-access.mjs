import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fresh, start } from './fixture.mjs'
import { connectToMcp, closeMcpClients, inspectTools, roles } from './mcp-client.mjs'

const modes = ['off', 'read', 'read_add', 'read_write', 'full']
const guard = ({ id, version }) => ({ id, expected_version: version })

async function fixtures(call) {
  const { library_id: generation } = await call('library_overview')
  const write = (name, args) => call(name, { generation, ...args })
  const { id: root } = await write('create_folder', { name: 'Source' })
  const { id: destination } = await write('create_folder', { name: 'Target' })
  const {
    ordered: [lesson, step, third, removed],
  } = await write('add_materials', {
    folder: root,
    items: [{ body: 'One' }, { body: 'Two' }, { body: 'Three' }, { body: 'Restorable' }],
  })
  const { id: listId } = await write('create_study_list', { name: 'Study', items: [lesson, step] })
  const primary = await write('create_tag', { name: 'World' })
  const other = await write('create_tag', { name: '3D' })
  const deleted = await write('delete_materials', {
    items: [guard(await call('read_material', { id: removed }))],
  })
  const map = await write('create_board', {
    scope: root,
    name: 'Overview',
    blocks: [
      { id: 'a', item: lesson },
      { id: 'b', text: 'Sky' },
    ],
    links: [{ from: 'a', to: 'b' }],
  })
  const move = (x) => [{ op: 'move_node', id: 'a', x, y: 5 }]
  await write('patch_board', { ...guard(map), operations: move(20) })
  const { folders, study_lists } = await call('library_overview')
  const folder = guard(folders.find((f) => f.id === root))
  const list = guard(study_lists.find((p) => p.id === listId))
  const card = guard(await call('read_material', { id: lesson }))
  const full = await call('read_board', { id: map.id, full: true })
  const board = guard(full)
  full.scene.nodes[0].x += 20
  return {
    generation,
    calls: {
      library_overview: {},
      search_materials: { query: 'one' },
      read_material: { id: lesson, library_id: generation, board_id: map.id, node_id: 'a' },
      batch_read_materials: { ids: [lesson, step] },
      read_study_list: { id: listId },
      read_board: { id: map.id, full: true },
      render_board: { ...board, scale: 0.5 },
      validate_board: board,
      auto_layout_board: board,
      list_board_versions: board,
      list_tags: {},
      add_materials: { items: [{ body: 'Dry' }] },
      create_folder: { name: 'Dry' },
      create_study_list: { name: 'Dry', items: [step] },
      append_to_list: { plan: listId, expected_version: list.expected_version, items: [third] },
      create_board: { name: 'Dry', blocks: [{ id: 'draft', text: 'Plan' }], validate: true },
      create_tag: { name: 'Dry' },
      patch_board: { ...board, operations: move(40), validate: true },
      update_board: { ...board, read_token: full.read_token, scene: full.scene, validate: true },
      update_material: { ...card, title: 'Modified' },
      move_materials: { items: [card], folder: destination },
      update_folder: { ...folder, name: 'Modified' },
      move_folder: { ...folder, parent: destination },
      update_study_list: { ...list, name: 'Modified' },
      reorder_study_list: { ...list, items: [step, lesson] },
      set_study_progress: { ...list, items: [lesson], done: true },
      update_tag: { ...guard(primary), name: 'New name' },
      set_material_tags: { items: [card], tag_ids: [other.id], mode: 'add' },
      delete_board: board,
      restore_board_version: { ...board, version: map.version },
      delete_materials: { items: [card] },
      delete_folder: folder,
      delete_study_list: list,
      delete_tag: guard(primary),
      merge_tags: { ...guard(primary), to: other.id, to_version: other.version },
      restore_items: { kind: 'material', items: deleted.items.map(guard) },
    },
  }
}

async function matrix(client, level, { generation, calls }) {
  await inspectTools(client.send, level)
  assert.deepEqual(Object.keys(calls).sort(), roles.flat().sort())
  for (const [index, group] of roles.entries()) {
    for (const name of group) {
      const args = index ? { ...calls[name], generation, dry_run: true } : calls[name]
      const denied = index >= level
      const result = await client.call(name, args, denied)
      if (denied) {
        assert.equal(result.code, 'access_denied', name)
        assert.ok(!result.id && !result.generation && !result.current_version)
      } else if (index) {
        assert.equal(result.dry_run, true, name)
        assert.equal(result.generation, generation, name)
        assert.equal(typeof result.changed, 'boolean', name)
        if (args.validate) assert.ok(result.validation, name)
      } else if (name === 'library_overview') assert.equal(result.access, modes[level])
    }
  }
}

// The loopback server must derive privileges from the authenticated client.
// A browser credential, a capture token and old elevated tickets cannot be
// repurposed as credentials for a library mutation.
async function tickets(db, client, { generation, calls }) {
  const session = async () => JSON.parse(await fs.readFile(path.join(db.root, 'polka-mcp.session'), 'utf8'))
  const invoke = (key, tool, args, extra = {}) =>
    fetch(db.base + '/api/agent', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, arguments: args, ...extra }),
    })
  const before = await session()
  const edit = { ...calls.update_material, generation }
  const del = { ...calls.delete_materials, generation }
  for (const [key, name, args] of [
    [before.read, 'create_folder', { name: 'Denied' }],
    [before.token, 'update_material', edit],
    [before.read_write, 'delete_materials', del],
  ]) {
    assert.ok(key)
    const result = await invoke(key, name, args)
    assert.equal((await result.json()).code, 'access_denied')
    assert.ok(!(await invoke(key, name, args, { access: 'full' })).ok)
    assert.ok(!(await invoke(key, name, { ...args, access: 'full' })).ok)
  }
  assert.ok((await invoke(before.full, 'delete_materials', { ...del, dry_run: true })).ok)
  await client.call('update_material', { ...edit, dry_run: true })
  await db.rpc('agentAccess', { id: 1 })
  assert.equal((await client.call('update_material', edit, true)).code, 'access_denied')
  assert.equal((await invoke(before.full, 'delete_materials', del)).status, 401)
  const after = await session()
  assert.ok(!after.read_write && !after.full)
  await db.rpc('agentAccess', { id: 4 })
  assert.equal((await invoke(before.full, 'delete_materials', del)).status, 401)
  assert.ok((await invoke((await session()).full, 'delete_materials', { ...del, dry_run: true })).ok)
}

const root = await fresh()
let db = await start(root)
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 4 })
  const full = await connectToMcp(db, { access: 'full' })
  const setup = await fixtures(full.call)
  await tickets(db, full, setup)
  const baseline = await db.rpc('state')
  for (const level of [4, 3, 2, 1, 0]) {
    await db.rpc('agentAccess', { id: level })
    const current = await db.rpc('state')
    await matrix(full, level, setup)
    assert.deepEqual(await db.rpc('state'), current)
    const cap = level ? await connectToMcp(db, { access: modes[level], current: true }) : full
    await db.stop()
    await matrix(cap, level, setup)
    db = await start(root)
    const reopened = await db.rpc('state')
    assert.deepEqual({ ...reopened, rev: 0, agentMode: 0 }, { ...baseline, rev: 0, agentMode: 0 })
  }
  await db.rpc('agentAccess', { id: 4 })
  for (const [options, limit] of [
    [{ readonly: true, access: 'full' }, 1],
    [{}, 2],
    [{ access: 'read_write' }, 3],
  ]) {
    const client = await connectToMcp(db, options)
    await matrix(client, limit, setup)
  }
  // Recover a completed creation after the transport has changed. A caller
  // cannot reuse the same request ID to write different content.
  const args = { generation: setup.generation, request_id: 'timeout.001', items: [{ body: 'Exactly once' }] }
  const first = await full.call('add_materials', args)
  await db.stop()
  const again = await full.call('add_materials', args)
  assert.deepEqual(again.ids, first.ids)
  for (const dry_run of [true, false])
    await full.call('add_materials', { ...args, dry_run, items: [{ body: 'Different' }] }, true)
  db = await start(root)
  assert.equal((await db.rpc('state')).items.length, baseline.items.length + 1)
  // A successful duplicate creation still needs a receipt. Later user edits
  // must not turn the original no-op request into a second creation on retry.
  const { generation } = setup
  const url = 'https://example.org/retry-original'
  const original = await full.call('add_materials', { generation, items: [{ url, title: 'Original' }] })
  const duplicateArgs = { generation, request_id: 'duplicate.001', items: [{ url, title: 'Do not replace' }] }
  const tag = await full.call('create_tag', { generation, name: 'Original tag' })
  const tagArgs = { generation, request_id: 'duplicate.tag.001', name: 'Original tag' }
  const beforeDuplicate = await db.rpc('state')
  const duplicate = await full.call('add_materials', duplicateArgs)
  const duplicateTag = await full.call('create_tag', tagArgs)
  assert.equal(duplicate.changed, false)
  assert.deepEqual(duplicate.ordered, original.ordered)
  assert.equal(duplicateTag.changed, false)
  assert.equal(duplicateTag.id, tag.id)
  assert.deepEqual(await db.rpc('state'), beforeDuplicate)
  const card = await full.call('read_material', { id: original.ordered[0] })
  await full.call('update_material', {
    generation,
    ...guard(card),
    url: 'https://example.org/retry-renamed',
    title: 'Renamed by the user',
  })
  await full.call('update_tag', { generation, ...guard(tag), name: 'Renamed by the user' })
  const renamed = await db.rpc('state')
  await db.stop()
  for (const dry_run of [true, false]) {
    const retry = await full.call('add_materials', { ...duplicateArgs, dry_run })
    assert.equal(retry.replayed, true)
    assert.equal(retry.changed, false)
    assert.equal(retry.dry_run, dry_run)
    assert.deepEqual(retry.ordered, original.ordered)
    const retryTag = await full.call('create_tag', { ...tagArgs, dry_run })
    assert.equal(retryTag.replayed, true)
    assert.equal(retryTag.changed, false)
    assert.equal(retryTag.id, tag.id)
  }
  db = await start(root)
  const reopenedAfterRetry = await db.rpc('state')
  assert.deepEqual({ ...reopenedAfterRetry, rev: 0 }, { ...renamed, rev: 0 })
  console.log(
    'MCP ACCESS PASS · 36 tools × 5 levels × open/closed, client caps, direct tickets, immediate revocation, offline retry including duplicate creations'
  )
} finally {
  await closeMcpClients()
  await db.stop()
}
