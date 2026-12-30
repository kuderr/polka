import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fresh, start, exe, dir } from './fixture.mjs'

const root = await fresh()
let db = await start(root)
const clientInfo = { name: 'polka-integration', version: '1' }
const children = []
let ui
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
    async check(call) {
      // Start on an empty library and wait for the actual update. No forced reload.
      await B('Свет', drawer).click()
      await B('Атмосфера', drawer).click()
      await B('План света', drawer).click()
      await page.locator('.node-card').nth(1).waitFor()
      await page.locator('.wire-text', { hasText: 'Сравнить' }).waitFor()
      await page.locator('.node-note').first().dblclick()
      await page.getByLabel('Текст на доске').fill('Изменение из браузера')
      await page.keyboard.press('Control+Enter')
      await page.waitForTimeout(600)
      const { boards } = await call('library_overview')
      const check = await call('read_board', { id: boards[0].id })
      assert.equal(check.blocks.find((n) => n.id === 'b').text, 'Изменение из браузера')
      await B('На вечер', drawer).click()
      await page.locator('.study-main h2').getByText('Освещение с Lumen').waitFor()
      await page.keyboard.press('Control+,')
      const dialog = page.getByRole('dialog')
      await B('Агенты · MCP', dialog).click()
      assert.equal(await dialog.getByRole('switch').count(), 0)
      for (const id of [1, 0]) {
        await db.rpc('agentAccess', { id })
        await dialog.locator('.legacy-access').waitFor()
        if (id) assert.equal((await call('library_overview')).access, 'read_only')
        else await call('library_overview', {}, true)
        await call('create_folder', { name: 'Заблокировано' }, true)
      }
      await B('Разрешить чтение и добавление', dialog).click()
      await dialog.locator('.legacy-access').waitFor({ state: 'hidden' })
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
  const child = spawn(
    process.env.POLKA_MCP_EXE || exe('polka-server'),
    ['--mcp', ...(readonly ? ['--read-only'] : [])],
    {
      env: { ...process.env, POLKA_DATA: root },
      cwd: dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }
  )
  const lines = createInterface({ input: child.stdout })
  let seq = 0,
    log = ''
  child.stderr.on('data', (d) => (log += d))
  children.push(child)
  const pending = new Map()
  lines.on('line', (line) => {
    const msg = JSON.parse(line)
    if (msg.id != null) pending.get(msg.id)?.(msg)
  })
  function send(method, params = {}, notification = false) {
    const id = ++seq
    if (current)
      params = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': clientInfo,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }
    const data = { jsonrpc: '2.0', ...(!notification && { id }), method, params }
    if (notification) {
      child.stdin.write(JSON.stringify(data) + '\n')
      return
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error(method + ' timeout ' + (child.exitCode ?? 'running') + ' ' + log.slice(0, 250))),
        6500
      )
      pending.set(id, (m) => {
        clearTimeout(timeout)
        pending.delete(id)
        if (m.error) reject(Error(method + ' ' + JSON.stringify(m.error)))
        else resolve(m.result)
      })
      child.stdin.write(JSON.stringify(data) + '\n')
    })
  }
  if (!current) {
    const init = await send('initialize', { protocolVersion: '2025-11-25', clientInfo, capabilities: {} })
    assert.equal(init.serverInfo.name, 'polka')
    assert.ok(init.capabilities.tools)
    assert.ok(init.capabilities.prompts)
    send('notifications/initialized', {}, true)
  } else {
    const status = await send('server/discover')
    assert.ok(JSON.stringify(status).includes('polka'))
  }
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
  const tools = (await send('tools/list')).tools
  assert.equal(tools.length, 10)
  for (const tool of tools) assert.ok(tool.inputSchema && tool.description)
  assert.ok(tools.every((t) => !/purge|delete|raw|move|remove|execute|setting/.test(t.name)))
  assert.ok(tools.find((t) => t.name === 'search_materials').annotations.readOnlyHint)
  const call = async (name, args = {}, expectError = false) => {
    const response = await send('tools/call', { name, arguments: args })
    assert.equal(
      !!response.isError,
      expectError,
      name + ': ' + JSON.stringify(response.content).slice(0, 350)
    )
    assert.ok(!JSON.stringify(response).includes(db.key) && !JSON.stringify(response).includes(db.clip))
    return response.structuredContent || JSON.parse(response.content[0].text)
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
      { body: 'Тёплый закат 🌤\nПодобрать параметры' },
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
    await ui.check(call)
    await ui.close()
    ui = null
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
  assert.equal((await call('library_overview')).access, 'read_only')
  await db.rpc('agentAccess', { id: 0 })
  await call('library_overview', {}, true)
  await assert.rejects(send('prompts/get', { name: 'today' }), /доступ/)
  await db.rpc('agentAccess', { id: 2 })
  const readonly = await connect({ readonly: true, current: true })
  await readonly.call('create_folder', { name: 'Отключено' }, true)
  assert.equal((await readonly.call('library_overview')).materials, 2)
  assert.equal((await readonly.call('library_overview')).access, 'read_only')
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
    assert.equal(restored.boards.length, 1)
  } finally {
    await copy.stop()
  }
  console.log(
    'MCP PASS · stdio, handshake + server/discover, 10 tools, 4 prompts, app running / closed / reopened, permissions, ZIP, no deletion or duplicate edits'
  )
} finally {
  await ui?.close()
  for (const child of children) {
    if (child.exitCode !== null) continue
    const timeout = setTimeout(() => child.kill(), 1600)
    const done = new Promise((resolve) => child.once('exit', resolve))
    child.stdin.end()
    await done
    clearTimeout(timeout)
  }
  await db.stop()
}
