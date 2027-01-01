// Exercise the typed tools over stdio both with a live owner and on a closed
// library. Every fixture is local and synthetic. No external previews run.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { dir, fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const target = ({ id, version }) => ({ id, expected_version: version })
const ids = (rows) => rows.map((row) => row.id)
const byId = (rows, id) => {
  const match = rows.find((row) => row.id === id)
  assert.ok(match, 'Missing fixture ID ' + id)
  return match
}

async function scenario(closed) {
  const root = await fresh()
  let db = await start(root)
  try {
    await db.rpc('previews', { done: false })
    await db.rpc('agentAccess', { id: 4 })
    const screenshot =
      'data:image/png;base64,' + (await fs.readFile(path.join(dir, 'assets/polka.png'))).toString('base64')
    const source = (await db.rpc('add', { items: [{ title: 'Cover', screenshot }] })).ids[0]
    const before = await db.rpc('state')
    const { call, send } = await connectToMcp(db, { access: 'full', current: closed })
    const peer = await connectToMcp(db, { access: 'full', current: !closed })
    const tools = await inspectTools(send, 4)
    for (const name of ['update_material', 'delete_folder', 'set_study_progress', 'restore_items']) {
      const schema = tools.find((t) => t.name === name).inputSchema
      assert.equal(schema.additionalProperties, false)
      assert.ok(schema.required.includes('generation'))
    }

    if (closed) await db.stop()
    const overview = () => call('library_overview')
    const { library_id: generation, access } = await overview()
    assert.equal(access, 'full')
    assert.ok(generation)
    const folder = async (id) => target(byId((await overview()).folders, id))
    const material = (id) => call('read_material', { id })
    const list = (id) => call('read_study_list', { id })
    const write = (tool, args, fails = false) => call(tool, { generation, ...args }, fails)
    const project = (await write('create_folder', { name: 'Project' })).id
    const branch = (await write('create_folder', { parent: project, name: 'Drafts' })).id
    const archive = (await write('create_folder', { name: 'Archive' })).id
    const { ordered } = await write('add_materials', {
      folder: branch,
      items: [
        { title: 'Lesson', url: 'https://example.org/lesson', body: 'Keep this note' },
        { title: 'Hidden title', body: 'Private step' },
        { title: 'Article', url: 'https://example.org/article' },
      ],
    })
    const [lesson, hidden, article] = ordered
    const plan = (await write('create_study_list', { name: 'Reading', items: ordered })).id
    const other = (await write('create_study_list', { name: 'Independent', items: ordered })).id
    const board = (
      await write('create_board', {
        scope: branch,
        name: 'Map',
        blocks: [
          { id: 'a', item: lesson },
          { id: 'b', item: hidden },
        ],
        links: [{ from: 'a', to: 'b', label: 'Next' }],
      })
    ).id
    const tag = (await write('create_tag', { name: 'Study' })).id
    const base = target(await material(lesson))
    const patch = { ...base, cover_material_id: source, tag_ids: [tag], title: 'Edited' }
    const rev = async () => (closed ? null : (await db.rpc('state')).rev)
    const checkpoint = await rev()
    const preview = await write('update_material', { ...patch, dry_run: true })
    assert.deepEqual(preview.fields, ['title', 'cover', 'tag_ids'])
    assert.equal((await material(lesson)).title, 'Lesson')
    assert.equal(await rev(), checkpoint)
    // An actual second client commits between preview and apply.
    const competing = await peer.call('update_material', { ...base, generation, body: 'Second client' })
    const stale = await write('update_material', patch, true)
    assert.equal(stale.code, 'conflict')
    assert.equal(stale.id, lesson)
    assert.equal(stale.current_version, competing.version)
    assert.equal((await material(lesson)).title, 'Lesson')
    patch.expected_version = competing.version
    const result = await write('update_material', patch)
    const edited = await material(lesson)
    assert.equal(result.version, edited.version)
    assert.equal(edited.title, 'Edited')
    assert.equal(edited.body, 'Second client')
    assert.equal(edited.url, 'https://example.org/lesson')
    assert.equal(edited.has_cover, true)
    assert.deepEqual(edited.tag_ids, [tag])
    assert.ok(!JSON.stringify(result).includes(byId(before.items, source).cover))

    const current = target(edited)
    const afterSave = await rev()
    assert.equal((await write('update_material', { ...current, title: 'Edited' })).changed, false)
    if (!closed) {
      // A redundant browser save must not expire the agent's version or
      // disturb other windows watching the same library.
      const card = byId((await db.rpc('state')).items, lesson)
      await db.rpc('edit', {
        id: lesson,
        generation,
        title: card.title,
        body: card.body,
        url: card.url,
        version: card.updated,
      })
      assert.equal((await material(lesson)).version, edited.version)
      assert.equal(await rev(), afterSave)
    }
    for (const invalid of [
      { title: null },
      { manual: 0 },
      { original_cover: 'other' },
      { cover: 'file:///local' },
      { cover_material_id: 'https://example.org/image' },
      { url: 'file:///local' },
      { url: 'https://example.org/article?utm_source=other' },
      { tag_ids: [999999] },
      { generation: 'replaced' },
    ])
      await write('update_material', { ...current, body: 'must roll back', ...invalid }, true)
    assert.equal((await material(lesson)).body, 'Second client')
    assert.equal(await rev(), afterSave)
    const changed = await write('update_material', { ...current, url: 'https://example.org/updated' })
    assert.equal(changed.preview_pending, false)
    assert.equal((await material(lesson)).has_cover, true)

    await write('move_folder', { ...(await folder(project)), parent: branch }, true)
    await write('move_folder', { ...(await folder(project)), parent: archive })
    await write('update_folder', { ...(await folder(branch)), name: 'Current' })
    const move = {
      folder: project,
      items: [target(await material(lesson)), target(await material(article))],
    }
    await write(
      'move_materials',
      { ...move, items: [move.items[0], { ...move.items[1], force: true }] },
      true
    )
    const bad = { ...move.items[1], expected_version: 99999 }
    await write('move_materials', { ...move, items: [move.items[0], bad] }, true)
    assert.equal((await material(lesson)).folder, branch)
    const moved = await write('move_materials', move)
    assert.deepEqual(moved.board_ids, [board])
    assert.deepEqual(moved.ids, [lesson, article])
    assert.equal((await material(article)).folder, project)
    await write('move_materials', { folder: branch, items: moved.items.map(target) })

    const today = target(await list(1))
    await write('delete_study_list', today, true)
    await write('update_study_list', { ...today, name: 'Not allowed' }, true)
    await write('update_study_list', { ...target(await list(plan)), name: 'Course' })
    const progress = (items) => list(plan).then((row) => ({ ...target(row), items, done: true }))
    await write('set_study_progress', await progress([hidden]))
    const remove = { items: [target(await material(hidden)), target(await material(article))] }
    await write('delete_materials', { items: [remove.items[0], bad] }, true)
    assert.equal((await material(hidden)).title, 'Hidden title')
    const deleted = await write('delete_materials', remove)
    assert.deepEqual(deleted.board_ids, [board])
    assert.equal(deleted.count, 2)
    assert.ok(!JSON.stringify(deleted).includes('Private step'))
    await call('read_material', { id: hidden }, true)
    const placeholder = (await call('read_board', { id: board })).blocks.find((block) => block.id === 'b')
    assert.equal(placeholder.unavailable, true)
    assert.ok(!JSON.stringify(placeholder).includes('Hidden title'))
    assert.deepEqual(ids((await list(plan)).steps), [lesson])
    const duplicate = (await write('add_materials', { items: [{ url: 'https://example.org/article' }] }))
      .ordered[0]
    const recovery = deleted.items.map(target)
    await write('restore_items', { kind: 'material', items: recovery }, true)
    await call('read_material', { id: hidden }, true)
    await write('delete_materials', { items: [target(await material(duplicate))] })
    await write('restore_items', { kind: 'material', items: [recovery[1]] })

    await write('set_study_progress', await progress([lesson, hidden]), true)
    assert.equal((await list(plan)).steps[0].done, false)
    const order = { ...target(await list(plan)), items: [article, lesson] }
    await write('reorder_study_list', { ...order, items: ordered }, true)
    await write('reorder_study_list', order)
    await write('set_study_progress', await progress([article]))
    const visible = (await list(plan)).steps
    assert.deepEqual(
      visible.map((step) => [step.id, step.position, step.done]),
      [
        [article, 1, true],
        [lesson, 3, false],
      ]
    )
    const removedList = await write('delete_study_list', target(await list(plan)))
    const removeFolder = await folder(branch)
    const proposed = await write('delete_folder', { ...removeFolder, dry_run: true })
    assert.deepEqual(proposed.contents.material.ids, [lesson, article])
    assert.equal(proposed.parent, project)
    const removedFolder = await write('delete_folder', removeFolder)
    const filtered = await overview()
    assert.ok(!ids(filtered.study_lists).includes(plan) && !ids(filtered.folders).includes(branch))
    assert.equal((await material(lesson)).folder, project)
    await write('create_folder', { name: 'Current', parent: project })
    await write('create_study_list', { name: 'Course', items: [lesson] })
    for (const [kind, removed, name] of [
      ['folder', removedFolder, 'Current'],
      ['study_list', removedList, 'Course'],
    ]) {
      const args = { kind, items: [target(removed)] }
      const preview = await write('restore_items', { ...args, dry_run: true })
      assert.ok(preview.warnings.includes('name_conflict'))
      assert.equal(preview.items[0].name, undefined)
      const restored = await write('restore_items', args)
      assert.equal(restored.items[0].id, removed.id)
      assert.equal(restored.items[0].name, name + ' (2)')
      await write('restore_items', args, true)
    }
    // Folder promotion changed even the hidden card's version. Never accept
    // the old token, and never leak the hidden content with the conflict.
    const conflict = await write('restore_items', { kind: 'material', items: [recovery[0]] }, true)
    assert.equal(conflict.code, 'conflict')
    assert.equal(conflict.id, hidden)
    assert.ok(!JSON.stringify(conflict).includes('Hidden title'))
    await write('restore_items', {
      kind: 'material',
      items: [{ id: hidden, expected_version: conflict.current_version }],
    })
    assert.deepEqual(ids((await list(plan)).steps), [article, hidden, lesson])
    assert.deepEqual(ids((await list(other)).steps), ordered)
    assert.ok((await list(other)).steps.every((step) => !step.done))

    // Reopen the owner on the same isolated data. The original MCP process
    // must switch to the new endpoint and the owner's active permissions.
    await db.stop()
    db = await start(root)
    const persisted = await db.rpc('state')
    assert.equal(byId(persisted.boards, board).scope, branch)
    assert.equal(byId(persisted.folders, branch).parent, project)
    assert.equal(byId(persisted.folders, project).parent, archive)
    assert.equal(byId(persisted.items, hidden).folder, branch)
    assert.equal(byId(persisted.items, lesson).cover, byId(before.items, source).cover)
    assert.equal(byId(persisted.items, lesson).body, 'Second client')
    assert.equal(byId(persisted.items, lesson).url, 'https://example.org/updated')
    assert.deepEqual(
      persisted.steps.filter((step) => step.plan === plan).map(({ item, done }) => [item, done]),
      [
        [article, 1],
        [hidden, 1],
        [lesson, 0],
      ]
    )
    assert.equal((await overview()).library_id, generation)
    await db.rpc('agentAccess', { id: 2 })
    await write('update_material', { ...target(await material(lesson)), title: 'Denied' }, true)
    assert.equal((await material(lesson)).title, 'Edited')
    console.log('MCP entity checks passed with the library ' + (closed ? 'closed' : 'running'))
  } finally {
    await closeMcpClients()
    await db.stop()
  }
}

await scenario(false)
await scenario(true)
