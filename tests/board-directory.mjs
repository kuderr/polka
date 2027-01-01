import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const project = (await db.rpc('folder', { name: 'Мастерская' })).id
  const child = (await db.rpc('folder', { name: 'Монтаж', folder: project })).id
  const other = (await db.rpc('folder', { name: 'Маяк' })).id
  const boards = []
  async function board(scope, name, place, text) {
    const node = { id: 'a', kind: 'note', x: 120, y: 120, w: 240, h: 150, text, tone: 'blue' }
    const { id } = await db.rpc('saveBoard', { scope, name, scene: { nodes: [node], edges: [] } })
    const saved = { id, scope, name, place, text }
    boards.push(saved)
    return saved
  }
  const all = await board(0, 'Обзор', 'Все материалы', 'Общая заметка')
  const inbox = await board(-1, 'Наброски', 'Входящие', 'Быстрая заметка')
  const first = await board(project, 'Подготовка', 'Мастерская', 'Собрать исходники')
  const nested = await board(child, 'Раскадровка', 'Монтаж', 'Первый дубль')
  const sibling = await board(child, 'Список кадров', 'Монтаж', 'Проверить хронометраж')
  const second = await board(other, 'Раскадровка', 'Маяк', 'Второй дубль')
  const original = await db.rpc('state')
  const { identity } = await db.rpc('navigation')

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1360, height: 900 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const drawer = page.locator('.drawer')
  const menu = page.locator('.board-switcher')
  const popup = menu.locator('.board-directory')
  const chooser = page.locator('.board-chooser')
  const search = popup.getByLabel('Найти доску', { exact: true })
  const row = (b) => popup.locator('.board-entry[data-board-id="' + b.id + '"]')
  const target = (b) => row(b).getByRole('menuitem', { name: b.name, exact: true })
  const favorites = () =>
    page.evaluate((id) => JSON.parse(localStorage.getItem('polka.favoriteBoards.' + id) || '[]'), identity)
  const ids = (list) => list.map((b) => b.id).sort((a, b) => a - b)
  async function groups(current, starred, matches = boards) {
    const expected = {
      favorites: matches.filter((b) => starred.includes(b)),
      local: matches.filter((b) => !starred.includes(b) && b.scope === current.scope),
      other: matches.filter((b) => !starred.includes(b) && b.scope !== current.scope),
    }
    const labels = { favorites: 'Избранное', local: 'В этой папке', other: 'Другие доски' }
    const sections = popup.locator('.board-group')
    assert.deepEqual(
      await sections.evaluateAll((groups) =>
        groups.map((group) => [group.dataset.group, group.getAttribute('aria-label')])
      ),
      Object.keys(expected)
        .filter((key) => expected[key].length)
        .map((key) => [key, labels[key]])
    )
    for (const [section, list] of Object.entries(expected)) {
      const entries = popup.locator('.board-group[data-group="' + section + '"] .board-entry')
      const actual = await entries.evaluateAll((rows) => rows.map((r) => Number(r.dataset.boardId)))
      assert.deepEqual(
        actual.sort((a, b) => a - b),
        ids(list),
        section
      )
    }
    assert.equal(await popup.locator('.board-entry').count(), matches.length)
    if (matches.includes(current)) await row(current).locator('.tree-target[aria-current="page"]').waitFor()
    assert.equal(
      await popup.locator('.tree-target[aria-current="page"]').count(),
      Number(matches.includes(current))
    )
  }
  async function tree(current) {
    const marker = drawer.locator('.tree-board .tree-target[aria-current="page"]')
    await marker.filter({ hasText: current.name }).waitFor()
    assert.equal(await marker.textContent(), current.name)
    assert.equal(await drawer.locator('.board-directory, .board-star, [aria-label="Найти доску"]').count(), 0)
  }
  async function active(b, mobile = false) {
    await menu.waitFor({ state: 'hidden' })
    const heading = page.locator('.page-title h1')
    await heading.filter({ hasText: b.place }).waitFor()
    assert.equal(await heading.textContent(), b.place)
    await button('Выбрать доску · ' + b.name).waitFor()
    await page.locator('.node-note').getByText(b.text, { exact: true }).waitFor()
    if (!mobile) await tree(b)
  }
  async function open(current, starred, touch = false) {
    if (touch) await chooser.tap()
    else await chooser.click()
    await search.waitFor()
    assert.equal(await search.inputValue(), '')
    await popup.getByRole('menuitem', { name: 'Новая доска', exact: true }).waitFor()
    await groups(current, starred)
  }
  async function star(b, value, keyboard = false) {
    const toggle = row(b).getByRole('menuitemcheckbox', {
      name: (value ? 'Добавить в избранное · ' : 'Убрать из избранного · ') + b.name,
      exact: true,
    })
    assert.equal(await toggle.getAttribute('aria-checked'), String(!value))
    if (keyboard) await toggle.press('Space')
    else await toggle.click()
    await row(b)
      .locator('.board-star[aria-checked="' + value + '"]' + (keyboard ? ':focus' : ''))
      .waitFor()
  }
  async function close() {
    await search.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    await page.locator('.board-chooser:focus').waitFor()
  }

  await page.goto(db.url)
  await button('Доска').click()
  await active(all)
  await open(all, [])
  assert.match(await row(nested).innerText(), /Мастерская.*Монтаж/s)
  assert.match(await row(second).innerText(), /Маяк/)
  await star(second, true)
  await groups(all, [second])
  assert.deepEqual(await favorites(), [second.id])
  await search.fill('раСКад')
  await groups(all, [second], [nested, second])
  await search.fill('мастерск')
  await groups(all, [second], [first, nested, sibling])
  await search.fill('доски без совпадений')
  await groups(all, [second], [])
  await search.press('Escape')
  assert.equal(await search.inputValue(), '')
  await groups(all, [second])
  await close()
  await active(all)

  await open(all, [second])
  await search.fill('монтаж раскад')
  await groups(all, [second], [nested])
  await search.press('Enter')
  await active(nested)

  // A favorite belongs to exactly one section, including when its project is open.
  await open(nested, [second])
  assert.ok(
    await popup
      .locator('.board-group + .board-group')
      .evaluateAll(
        (groups) =>
          groups.length === 2 &&
          groups.every((group) => parseFloat(getComputedStyle(group).borderTopWidth) > 0)
      )
  )
  await search.press('ArrowDown')
  await row(second).locator('.tree-target:focus').waitFor()
  await page.keyboard.press('ArrowRight')
  await row(second).locator('.board-star:focus').waitFor()
  await star(second, false, true)
  await groups(nested, [])
  await page.keyboard.press('ArrowLeft')
  await row(second).locator('.tree-target:focus').waitFor()
  await star(second, true)
  await star(nested, true)
  await groups(nested, [nested, second])
  await star(second, false)
  await groups(nested, [nested])
  await target(sibling).click()
  await active(sibling)
  await open(sibling, [nested])
  await target(nested).click()
  await active(nested)
  await page.reload()
  await active(nested)
  await open(nested, [nested])
  await close()
  assert.deepEqual(await favorites(), [nested.id])
  assert.equal((await db.rpc('state')).rev, original.rev, 'Navigation and favorites must stay local')

  // Switch immediately after editing. Only the board we left should receive the new note.
  await page.locator('.node-note').dblclick()
  const editor = page.getByLabel('Текст на доске', { exact: true })
  nested.text = 'Готово перед переходом'
  async function editAndLeave() {
    await editor.fill(nested.text)
    await editor.press('ControlOrMeta+Enter')
    await chooser.click()
    await target(second).click()
  }
  const [saved] = await Promise.all([
    page.waitForResponse((response) => {
      if (!response.url().endsWith('/api/rpc')) return false
      const request = response.request().postDataJSON()
      return (
        request?.op === 'saveBoard' &&
        request.id === nested.id &&
        request.scene.nodes[0]?.text === nested.text
      )
    }),
    editAndLeave(),
  ])
  await active(second)
  assert.ok(saved.ok())
  assert.equal((await db.rpc('board', { id: nested.id })).scene.nodes[0].text, nested.text)
  assert.equal((await db.rpc('board', { id: second.id })).scene.nodes[0].text, second.text)
  await open(second, [nested])
  await target(nested).click()
  await active(nested)

  await page.setViewportSize({ width: 360, height: 800 })
  await button('Показать панель').tap()
  await tree(nested)
  await button(inbox.name, drawer).tap()
  await drawer.waitFor({ state: 'hidden' })
  await active(inbox, true)
  await open(inbox, [nested], true)
  await search.fill('МАЯК')
  await groups(inbox, [nested], [second])
  assert.ok(
    await menu.evaluate((el) => {
      const bounds = el.getBoundingClientRect()
      return (
        bounds.left >= -1 &&
        bounds.right <= innerWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth
      )
    })
  )
  await target(second).tap()
  await active(second, true)
  assert.deepEqual(errors, [])
  console.log(
    'BOARD DIRECTORY PASS · menu groups, paths, favorites, duplicate names, keyboard, edit on switch, reload, touch and tree'
  )
} finally {
  await browser?.close()
  await db.stop()
}
