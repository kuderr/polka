import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { connectToMcp, closeMcpClients, inspectTools } from './mcp-client.mjs'
import { fresh, start, dir } from './fixture.mjs'

const root = await fresh()
let db = await start(root)
let ui
const prefix =
  'Тёплый закат 🌤\nПодобрать параметры\n\n' +
  '## Цвет неба\n\nСравнить свет и тень.\n\n'.repeat(175) +
  '🧭 **'
const passage = 'Сумерки'
const longNote = prefix + passage + '** у Cafe\u0301.'

async function readPassage(call, id) {
  const { library_id } = await call('library_overview')
  const result = await call('search_materials', { query: passage.toUpperCase(), library_id })
  assert.deepEqual(
    result.items.map((row) => row.id),
    [id]
  )
  const [row] = result.items
  assert.ok(!row.excerpt.includes(passage))
  const target = { library_id, id, expected_version: row.version }
  const first = await call('read_material', target)
  assert.equal(first.next_offset, 6000)
  const next = await call('read_material', { ...target, offset: first.next_offset })
  const markdown = first.body + next.body
  assert.equal(markdown, longNote)
  // Re-read exactly the original Unicode scalars, not a page number or UTF-16
  // index. The emoji before the match and combining accent after it survive.
  const offset = [...markdown.slice(0, markdown.indexOf(passage))].length
  assert.notEqual(offset, markdown.indexOf(passage))
  const range = { ...target, offset, limit: [...passage].length }
  const slice = await call('read_material', range)
  assert.equal(slice.body, passage)
  assert.equal(slice.next_offset, offset + [...passage].length)
  assert.equal(slice.version, row.version)
  assert.equal((await call('read_material', range)).body, passage)
  const accent = 'Cafe\u0301'
  const original = await call('read_material', {
    ...target,
    offset: [...markdown.slice(0, markdown.indexOf(accent))].length,
    limit: [...accent].length,
  })
  assert.equal(original.body, accent)
  assert.equal(original.body.normalize(), 'Café')
  assert.notEqual(original.body, original.body.normalize())
  await call('read_material', { ...range, expected_version: row.version + 1 }, true)
  await call('read_material', { ...range, library_id: 'another-library' }, true)
  return slice.body
}
async function watchUI() {
  const { launchBrowser } = await import('./browser.mjs')
  const browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1370, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
  const drawer = page.locator('.drawer')
  try {
    await page.goto(db.url)
    await B('Попробовать на примере Unreal Engine').waitFor()
  } catch (e) {
    await browser.close()
    throw e
  }
  return {
    close: () => browser.close(),
    async check(call, hit) {
      // Start on an empty library and wait for the actual update. No forced reload.
      await B('Свет', drawer).click()
      await page.keyboard.press('ControlOrMeta+k')
      const search = page.locator('.quick-search input')
      await search.fill(passage.toUpperCase())
      await page.locator(`[data-itemid="${hit}"]`).waitFor()
      await search.press('Enter')
      const active = page.locator('.card-dialog mark[data-active]')
      await active.waitFor()
      const before = (await db.rpc('state')).rev
      assert.equal(await active.textContent(), await readPassage(call, hit))
      await page.keyboard.press('Escape')
      await search.and(page.locator(':focus')).waitFor()
      await page.keyboard.press('Escape')
      await search.waitFor({ state: 'hidden' })
      assert.equal((await db.rpc('state')).rev, before)
      await B('Атмосфера', drawer).click()
      await B('План света', drawer).click()
      await page.locator('.node-card').nth(1).waitFor()
      await page.locator('.wire-text', { hasText: 'Сравнить' }).waitFor()
      await page.locator('.node-note').first().dblclick()
      await page.getByLabel('Текст на доске').fill('Изменение из браузера')
      await page.keyboard.press('ControlOrMeta+Enter')
      await page.waitForTimeout(600)
      const { boards } = await call('library_overview')
      const check = await call('read_board', { id: boards[0].id })
      assert.equal(check.blocks.find((n) => n.id === 'b').text, 'Изменение из браузера')
      await B('На вечер', drawer).click()
      await page.locator('.study-main h2').getByText('Освещение с Lumen').waitFor()
      await page.keyboard.press('ControlOrMeta+,')
      const dialog = page.getByRole('dialog')
      await B('Агенты · MCP', dialog).click()
      assert.equal(await dialog.getByRole('switch').count(), 0)
      const access = dialog.getByRole('combobox', { name: 'Доступ к библиотеке', exact: true })
      const waitAccess = async (id) =>
        page.waitForFunction(([el, value]) => el.value === value, [await access.elementHandle(), String(id)])
      for (const id of [1, 0]) {
        await db.rpc('agentAccess', { id })
        await waitAccess(id)
        if (id) assert.equal((await call('library_overview')).access, 'read')
        else await call('library_overview', {}, true)
        await call('create_folder', { name: 'Заблокировано' }, true)
      }
      await access.selectOption('2')
      await waitAccess(2)
      assert.equal((await call('library_overview')).access, 'read_add')
      assert.equal((await call('library_overview')).folders.length, 2)
      assert.deepEqual(errors, [])
      console.log(
        'MCP UI PASS · live project, list, cards, labels, two-way board contents and immediate permission changes'
      )
    },
  }
}
async function connect({ current = false, readonly = false } = {}) {
  const { call, send } = await connectToMcp(db, { current, readonly })
  const before = (await db.rpc('state')).rev
  const prompts = (await send('prompts/list')).prompts
  assert.deepEqual(prompts.map((p) => p.name).sort(), ['board', 'sources', 'study', 'today'])
  for (const p of prompts) {
    assert.ok(p.description)
    const today = p.name === 'today'
    if (!today)
      assert.deepEqual(
        p.arguments.map((a) => [a.name, a.required]),
        [['topic', true]]
      )
    const topic = 'Свет и «тени» в UE'
    const response = await send('prompts/get', { name: p.name, ...(today ? {} : { arguments: { topic } }) })
    assert.equal(response.messages.length, 1)
    const { role, content } = response.messages[0]
    assert.equal(role, 'user')
    assert.equal(content.type, 'text')
    assert.ok(content.text.includes('Ничего не меняй'))
    assert.ok(content.text.includes(today ? 'read_study_list' : 'search_materials'))
    if (!today) assert.ok(content.text.includes(topic))
    if (p.name === 'board') {
      for (const phrase of [
        'слева направо',
        'ветки',
        'стикер',
        'без змейки',
        'x и y',
        'validate_board',
        'auto_layout_board',
        'render_board',
        'read_board',
        'patch_board',
        'dry_run',
        'expected_version',
        'generation',
      ])
        assert.ok(content.text.includes(phrase))
    }
    for (const secret of [db.key, db.clip, root, 'Тёплый закат']) assert.ok(!content.text.includes(secret))
  }
  for (const args of [
    { name: 'other' },
    { name: 'today', arguments: { topic: 'лишнее' } },
    { name: 'study' },
    ...['', '  ', 'a'.repeat(241), 'a\nb', 0].map((topic) => ({ name: 'board', arguments: { topic } })),
  ]) {
    await assert.rejects(send('prompts/get', args), /-32602/)
  }
  await assert.rejects(send('prompts/list', { cursor: 'invalid' }), /-32602/)
  assert.equal((await db.rpc('state')).rev, before)
  const tools = await inspectTools(send, readonly ? 1 : 2)
  if (!readonly) {
    const guide = tools.find((t) => t.name === 'create_board').description
    for (const phrase of [
      'left-to-right',
      'sticky',
      'Avoid snake',
      'x and y',
      'read_board',
      'validate_board',
      'render_board',
    ])
      assert.ok(guide.includes(phrase), phrase)
  }
  return { call, send }
}
try {
  await db.rpc('previews', { done: false })
  if (process.argv.includes('--browser')) ui = await watchUI()
  const { call, send } = await connect()
  assert.equal((await call('library_overview')).materials, 0)
  const project = (await call('create_folder', { name: 'Свет' })).id
  const sub = (await call('create_folder', { name: 'Атмосфера', parent: project })).id
  const { ordered: ids } = await call('add_materials', {
    folder: sub,
    items: [
      { title: 'Освещение с Lumen', url: 'https://example.org/lumen', body: 'Сначала проверить мягкий свет' },
      { body: longNote },
      { title: 'Документация', url: 'https://example.org/doc' },
    ],
  })
  assert.equal(ids.length, 3)
  const duplicate = await call('add_materials', {
    folder: project,
    items: [{ url: 'https://example.org/lumen', body: 'Нельзя заменить заметку' }],
  })
  assert.deepEqual(duplicate.duplicates, [ids[0]])
  const note = await call('read_material', { id: ids[0] })
  assert.equal(note.body, 'Сначала проверить мягкий свет')
  assert.equal(note.folder, sub)
  assert.equal((await call('read_material', { id: ids[1], limit: 6 })).body, 'Тёплый')
  assert.equal((await call('search_materials', { query: 'ТЕПЛЫЙ', folder: project })).items[0].id, ids[1])
  assert.equal((await call('search_materials', { query: 'Lumen мягкий' })).items.length, 1)
  assert.equal((await call('search_materials', { folder: 0 })).items.length, 0)
  // A batch can share one timestamp. Paging backwards through the creation
  // index must keep the ID tie-breaker and stop at the last matching item.
  const first = await call('search_materials', { limit: 1 })
  assert.equal(first.next_offset, 1)
  const rest = await call('search_materials', { offset: first.next_offset, limit: 2 })
  assert.equal(rest.next_offset, null)
  assert.deepEqual(
    [...first.items, ...rest.items].map((item) => item.id),
    [...ids].reverse()
  )
  const list = await call('create_study_list', { name: 'На вечер', items: ids.slice(0, 2) })
  assert.equal(list.count, 2)
  assert.equal((await call('append_to_list', { plan: list.id, items: [ids[0], ids[2]] })).count, 1)
  assert.deepEqual(
    (await call('read_study_list', { id: list.id })).steps.map((s) => s.id),
    ids
  )
  const board = await call('create_board', {
    scope: sub,
    name: 'План света',
    blocks: [
      { id: 'a', item: ids[0] },
      { id: 'b', text: 'Заметка о свете', tone: 'mint' },
      { id: 'c', item: ids[2] },
    ],
    links: [
      { from: 'a', to: 'b', label: 'Сравнить' },
      { from: 'b', to: 'c' },
    ],
  })
  assert.equal((await call('read_board', { id: board.id })).blocks[0].title, 'Освещение с Lumen')
  assert.equal((await call('read_board', { id: board.id })).links[0].label, 'Сравнить')
  const overview = await call('library_overview')
  assert.equal(overview.folders.length, 2)
  assert.equal(overview.study_lists.length, 2)
  assert.equal(overview.boards.length, 1)
  assert.equal((await db.rpc('state')).items.length, 3)
  if (ui) {
    await ui.check(call, ids[1])
    await ui.close()
    ui = null
  }
  // Run the documented map against the isolated library, with real IDs.
  const guide = await fs.readFile(path.join(dir, 'docs', 'MCP.md'), 'utf8')
  const example = JSON.parse(
    guide.split('### Draw a map that reads left to right')[1].split('```json')[1].split('```')[0]
  )
  example.scope = sub
  for (const block of example.blocks) if (block.item) block.item = ids[block.item - 12]
  const map = await call('read_board', { id: (await call('create_board', example)).id })
  const blocks = new Map(map.blocks.map((block) => [block.id, block]))
  assert.equal(blocks.size, 6)
  assert.equal(map.links.length, 5)
  assert.equal(map.links.filter((edge) => edge.from === 'ref').length, 2)
  for (const { from, to } of map.links) {
    const start = blocks.get(from),
      end = blocks.get(to)
    assert.ok(start.x + start.width < end.x)
  }
  for (const block of example.blocks) {
    const actual = blocks.get(block.id)
    assert.deepEqual([actual.x, actual.y], [block.x, block.y])
    if (block.item) assert.equal(actual.item, block.item)
    else assert.equal(actual.tone, block.tone)
  }
  await call('add_materials', { items: [{ body: 'rollback' }, { url: 'file:///x' }] }, true)
  await call('create_study_list', { name: 'Ошибка', items: [99999] }, true)
  await call('create_board', { name: 'Ошибка', blocks: [{ id: 'xx', item: 999 }] }, true)
  await assert.rejects(async () => {
    const r = await send('tools/call', { name: 'delete', arguments: { id: 1 } })
    if (r.isError) throw Error('disabled')
  })
  await db.rpc('trash', { ids: [ids[0]], trashed: true })
  assert.equal((await call('library_overview')).materials, 2)
  assert.equal((await call('search_materials', { query: 'Lumen' })).items.length, 0)
  assert.equal((await call('read_board', { id: board.id })).blocks[0].unavailable, true)
  assert.equal((await call('read_study_list', { id: list.id })).steps.length, 2)
  await call('read_material', { id: ids[0] }, true)
  await db.rpc('agentAccess', { id: 1 })
  await call('add_materials', { items: [{ title: 'Отключено' }] }, true)
  assert.equal((await call('library_overview')).access, 'read')
  await db.rpc('agentAccess', { id: 0 })
  await call('library_overview', {}, true)
  await call('read_material', { id: ids[1] }, true)
  await assert.rejects(send('prompts/get', { name: 'today' }), /доступ/)
  await db.rpc('agentAccess', { id: 2 })
  const readonly = await connect({ readonly: true, current: true })
  await readonly.call('create_folder', { name: 'Отключено' }, true)
  assert.equal((await readonly.call('library_overview')).materials, 2)
  assert.equal((await readonly.call('library_overview')).access, 'read')
  const readRevision = (await db.rpc('state')).rev
  await readPassage(readonly.call, ids[1])
  assert.equal((await db.rpc('state')).rev, readRevision)
  const ticket = JSON.parse(await fs.readFile(path.join(root, 'polka-mcp.session'), 'utf8'))
  for (const [route, token] of [
    ['agent', db.key],
    ['agent', db.clip],
    ['rpc', ticket.token],
    ['capture', ticket.token],
  ]) {
    const res = await fetch(db.base + '/api/' + route, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(res.status, 401)
  }
  const forbidden = await fetch(db.base + '/api/agent', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + ticket.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: 'purge', arguments: { ids: [1] } }),
  })
  assert.ok(!forbidden.ok)
  const backup = await fetch(db.base + '/api/backup', { headers: { Authorization: 'Bearer ' + db.key } })
  assert.equal(backup.status, 200)
  const bytes = Buffer.from(await backup.arrayBuffer())
  await db.stop()
  await readPassage(readonly.call, ids[1])
  assert.equal((await call('library_overview')).materials, 2)
  await call('add_materials', { items: [{ title: 'Когда окно закрыто' }] })
  db = await start(root)
  assert.equal((await db.rpc('state')).items.filter((i) => !i.trashed).length, 3)
  assert.equal((await call('library_overview')).materials, 3)
  const copy = await start(await fresh())
  try {
    await copy.rpc('agentAccess', { id: 0 })
    const r = await fetch(copy.base + '/api/restore', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + copy.key },
      body: bytes,
    })
    assert.equal(r.status, 200)
    const restored = await copy.rpc('state')
    assert.equal(restored.agentMode, 0)
    assert.equal(restored.boards.length, 2)
  } finally {
    await copy.stop()
  }
  console.log(
    'MCP PASS · stdio, handshake + server/discover, read and read_add tools, 4 prompts, app running / closed / reopened, permissions, ZIP, no deletion or duplicate edits'
  )
} finally {
  await ui?.close()
  await closeMcpClients()
  await db.stop()
}
