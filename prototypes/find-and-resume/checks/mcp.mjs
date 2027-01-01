// Run against a fresh Polka server build. This exercises the real, isolated
// library and MCP tools. The portable HTML has no server or MCP connection.
import assert from 'node:assert/strict'
import { fresh, start } from '../../../tests/fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from '../../../tests/mcp-client.mjs'
import { launchBrowser } from '../../../tests/browser.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 3 })
  const reader = await connectToMcp(db, { access: 'read' })
  const creator = await connectToMcp(db, { access: 'read_add' })
  const editor = await connectToMcp(db, { access: 'read_write' })
  const tools = await inspectTools(reader.send, 1)
  await inspectTools(creator.send, 2)
  await inspectTools(editor.send, 3)
  const { library_id: generation } = await reader.call('library_overview')
  const schema = tools.find((t) => t.name === 'search_materials').inputSchema.properties
  console.log('Search fields', Object.keys(schema).sort().join(', '))
  const { id: folder } = await db.rpc('folder', { name: 'Освещение', generation })
  const { id: child } = await db.rpc('folder', { name: 'Лес', folder, generation })
  const { id: tag } = await db.rpc('createTag', { name: 'Свет', generation })
  const word = 'Полутень'
  const note = 'Наблюдение за светом. '.repeat(225) + word
  const add = async (title, folder, body) =>
    (await db.rpc('add', { generation, folder, items: [{ title, body, tag_ids: [tag] }] })).ids[0]
  const first = await add('Разбор света', folder, note)
  const second = await add('Подпапка Café', child, word)
  const third = await add('Вне проекта', 0, word)
  const query = { library_id: generation, query: word, tag_ids: [tag] }
  const all = await reader.call('search_materials', query)
  const scoped = await reader.call('search_materials', { ...query, folder })
  assert.deepEqual(new Set(all.items.map((m) => m.id)), new Set([first, second, third]))
  assert.deepEqual(new Set(scoped.items.map((m) => m.id)), new Set([first, second]))
  const inbox = await reader.call('search_materials', { ...query, folder: 0 })
  assert.deepEqual(
    inbox.items.map((m) => m.id),
    [third]
  )
  const match = scoped.items.find((m) => m.id === first)
  assert.equal(match.excerpt.includes(word), false)
  const pageOne = await reader.call('search_materials', { ...query, folder, limit: 1 })
  assert.equal(pageOne.next_offset, 1)
  const pageTwo = await reader.call('search_materials', {
    ...query,
    folder,
    limit: 1,
    offset: pageOne.next_offset,
  })
  assert.equal(pageTwo.next_offset, null)
  const direct = [...pageOne.items, ...pageTwo.items].filter((m) => m.folder === folder).map((m) => m.id)
  assert.deepEqual(direct, [first])
  const read = { library_id: generation, id: first, expected_version: match.version, limit: 1024 }
  let text = '',
    offset = 0
  do {
    const part = await reader.call('read_material', { ...read, offset })
    text += part.body
    offset = part.next_offset
  } while (offset != null)
  assert.equal(text, note)
  assert.equal(text.indexOf(word) > 2048, true)
  console.log('Scoped search, Inbox, child project and a passage beyond the excerpt passed')

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 835 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route(
    (url) => url.origin !== db.base && /^https?:/.test(url.protocol),
    (route) => route.abort()
  )
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => '', writeText: async () => {} },
    })
  })
  await page.goto(db.url)
  await page
    .locator('[data-itemid="' + first + '"]')
    .first()
    .waitFor()
  const shelfSearch = async (value, wanted) => {
    await page.keyboard.press('ControlOrMeta+k')
    await page.locator('.quick-search input').fill(value)
    await page.waitForFunction((expected) => {
      const shown = Array.from(document.querySelectorAll('.material[data-itemid]'), (row) =>
        Number(row.dataset.itemid)
      )
      return (
        document.querySelector('.quick-search[aria-busy="false"]') &&
        shown.length === expected.length &&
        expected.every((id) => shown.includes(id))
      )
    }, wanted)
    const shown = await page
      .locator('.material[data-itemid]')
      .evaluateAll((nodes) => nodes.map((row) => Number(row.dataset.itemid)))
    assert.deepEqual(shown, wanted, 'same default order for ' + value)
    await page.keyboard.press('Escape')
    await page.locator('.quick-search').waitFor({ state: 'hidden' })
  }
  await shelfSearch(
    word,
    all.items.map((m) => m.id)
  )
  // Characterize 1.5.2 before promising an agent can repeat every shelf query.
  await shelfSearch('Освещение', [second, first])
  assert.deepEqual(
    (await reader.call('search_materials', { library_id: generation, query: 'Освещение' })).items,
    []
  )
  const decomposed = 'Café'.normalize('NFD')
  await shelfSearch(decomposed, [second])
  assert.deepEqual(
    (await reader.call('search_materials', { library_id: generation, query: decomposed })).items,
    []
  )
  assert.deepEqual(
    (
      await reader.call('search_materials', { library_id: generation, query: decomposed.normalize('NFC') })
    ).items.map((m) => m.id),
    [second]
  )
  console.log(
    'The web client also searches ancestor folder names and normalizes Unicode. These two MCP queries have no results in 1.5.2.'
  )
  await page.locator('.drawer').getByRole('button', { name: 'Освещение', exact: true }).click()
  const mode = page.locator('.view-options').getByRole('button', { name: 'Вид папки', exact: true })
  await mode.waitFor()
  await shelfSearch(
    '#Свет ' + word,
    scoped.items.map((m) => m.id)
  )
  await mode.click()
  await page.getByRole('menuitemradio', { name: 'Папки и материалы', exact: true }).click()
  await shelfSearch('#Свет ' + word, direct)
  console.log(
    'The web client can restrict this query to direct children. MCP folder search includes descendants.'
  )

  const board = await creator.call('create_board', {
    generation,
    scope: folder,
    name: 'Сравнить свет',
    blocks: [{ id: 'intro', text: 'Исходный пример' }],
  })
  const id = board.id
  const before = await reader.call('read_board', { generation, id })
  assert.equal(
    before.blocks.some((n) => n.item === first),
    false
  )
  const patch = {
    id,
    generation,
    expected_version: before.version,
    operations: [
      { op: 'add_node', node: { id: 'study', kind: 'card', item: first, x: 520, y: 100, w: 236, h: 202 } },
    ],
  }
  await reader.call('patch_board', patch, true)
  await creator.call('patch_board', patch, true)
  const preview = await editor.call('patch_board', { ...patch, dry_run: true, validate: true })
  assert.deepEqual(preview.diff.nodes.added, ['study'])
  assert.equal((await reader.call('read_board', { generation, id })).version, before.version)
  const saved = await editor.call('patch_board', patch)
  await editor.call('patch_board', patch, true)
  const after = await reader.call('read_board', { generation, id, expected_version: saved.version })
  assert.deepEqual(
    after.blocks.filter((n) => n.item === first).map((n) => n.id),
    ['study']
  )
  const unchanged = await reader.call('read_material', read)
  assert.equal(unchanged.folder, folder)
  assert.equal(unchanged.version, match.version)
  assert.deepEqual(unchanged.tag_ids, [tag])
  await page.getByRole('button', { name: 'Сравнить свет', exact: true }).first().click()
  await page.locator('.node-card').filter({ hasText: 'Разбор света' }).waitFor()
  const edited = 'После сверки на доске'
  await page.locator('.node-note').first().dblclick()
  await page.getByLabel('Текст на доске').fill(edited)
  await page.keyboard.press('ControlOrMeta+Enter')
  const deadline = Date.now() + 10000
  let confirmed
  do {
    await new Promise((resolve) => setTimeout(resolve, 100))
    confirmed = await reader.call('read_board', { generation, id })
  } while (confirmed.version === after.version && Date.now() < deadline)
  assert.equal(confirmed.blocks.find((block) => block.id === 'intro')?.text, edited)
  assert.deepEqual(
    confirmed.blocks.filter((node) => node.item === first).map((node) => node.id),
    ['study']
  )
  const destination = (name) => page.locator('.drawer').getByRole('button', { name, exact: true })
  await destination('Освещение').click()
  await page.keyboard.press('ControlOrMeta+k')
  const field = page.locator('.quick-search input')
  await field.fill('#Свет ' + word)
  await page.locator('.quick-search[aria-busy="false"]').waitFor()
  assert.equal(await field.inputValue(), '#Свет ' + word)
  await page
    .locator('.material[data-itemid="' + first + '"]')
    .first()
    .waitFor()
  await destination('Сравнить свет').click()
  await page.locator('.node-card').first().waitFor()
  await destination('Освещение').click()
  await mode.waitFor()
  if (!(await field.isVisible())) await page.keyboard.press('ControlOrMeta+k')
  assert.equal(await field.inputValue(), '', '1.5.2 clears this query on navigation')
  console.log('Folder → board → folder cleared the working query in 1.5.2')
  assert.deepEqual(errors, [])
  console.log(
    'Matching IDs and order on supported queries, denied writes, dry run, stale retry, one live reference, unchanged source and browser edit read back through MCP passed'
  )
} finally {
  await browser?.close()
  await closeMcpClients()
  await db.stop()
}
