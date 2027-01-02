import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start } from './fixture.mjs'

const db = await start(await fresh())
const preview = process.argv.includes('--preview')
const large = process.argv.includes('--large')
let browser
try {
  await db.rpc('previews', { done: false })
  const lib = await db.rpc('state', { incremental: true })
  const generation = lib.generation ?? lib.identity
  const tagIds = []
  assert.ok(Array.isArray(lib.tags))
  for (const [name, color] of [
    ['Мир', '#178367'],
    ['Мягкий свет', '#6757c6'],
    ['3D', '#d27f27'],
  ]) {
    const { id } = await db.rpc('createTag', { generation, name, color })
    tagIds.push(id)
  }
  const route = (ids) => ({ tag_ids: ids.map((n) => tagIds[n]) })
  const entries = [
    { title: 'Холодный рассвет', body: 'Выбрать точку обзора', ...route([0]) },
    { title: 'Туман в хвойном лесу', body: 'Сравнить два плана сцены', ...route([0, 1]) },
    {
      title: 'Освещение с Lumen',
      body:
        'Линия горизонта. '.repeat(1300) +
        'Сперва проверь глубину. Объёмный туман над водой должен оставить силуэт леса различимым. ' +
        'Слой облаков. '.repeat(1000),
      ...route([1, 2]),
    },
    { title: 'Тени и контраст', body: 'Закрепить источник света', ...route([0]) },
    { title: 'Туман в корзине', body: 'Удалённое содержимое. '.repeat(1900) },
    { title: 'Туман за пределами карты', body: 'Материал вне доски. '.repeat(1900) },
  ]
  const { ids } = await db.rpc('add', { generation, items: entries })
  if (preview) {
    for (const [i, name] of ['morning', 'forest', 'hall', 'spheres'].entries()) {
      const file = await fetch(db.base + '/examples/' + name + '.jpg')
      assert.ok(file.ok)
      const saved = await fetch(db.base + '/api/file?name=example.jpg&folder=0&plan=0&cover=' + ids[i], {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
        body: await file.arrayBuffer(),
        redirect: 'error',
      })
      assert.ok(saved.ok)
    }
  }
  const card = (id, i, x, y) => ({ id, kind: 'card', item: ids[i], w: 230, h: 190, x, y })
  const wire = (id, text) => ({ id, from: id[0], to: id[1], start: 'r', end: 'l', text })
  const nodes = [
    card('a', 0, 0, 0),
    card('b', 1, 395, 0),
    card('c', 2, 790, 0),
    card('d', 3, 790, 315),
    { id: 'e', kind: 'note', text: 'Проверь глубину тумана', tone: 'yellow', w: 210, h: 145, x: 395, y: 315 },
    { id: 'f', kind: 'rect', text: 'Туман на воде', tone: 'mint', w: 230, h: 145, x: 0, y: 315 },
    ...(preview ? [] : [card('g', 4, 0, 620)]),
  ]
  const edges = [
    wire('ab', 'Собрать сцену'),
    wire('bc', 'Уточнить освещение'),
    wire('bd', 'Проверить тени'),
    wire('fe', 'Туман на дальнем плане'),
  ]
  const scene = { nodes, edges, pins: tagIds.map((tag) => ({ tag })) }
  const create = (name, scene) => db.rpc('saveBoard', { generation, name, scope: 0, scene, board_format: 4 })
  const { id } = await create('Свет и окружение', scene)
  await db.rpc('trash', { generation, ids: [ids[4]], trashed: true })
  const read = () => db.rpc('board', { id })
  const initial = await read()
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
    colorScheme: 'light',
    hasTouch: true,
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const key = (stroke) => page.keyboard.press(stroke)
  const mod = 'ControlOrMeta+'
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const wireHit = page.locator('.react-flow__edge.board-find-hit')
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const bar = page.locator('.board-find')
  const input = bar.locator('input')
  const confirm = button('Выбрать на доске', bar)
  const close = button('Закрыть поиск', bar)
  const menu = page.locator('[role="menu"][data-state="open"]')
  const focus = page.locator('.board-focus')
  const camera = () => page.locator('.react-flow__viewport').evaluate((el) => getComputedStyle(el).transform)
  const savedCamera = () =>
    page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('polka.camera.')))
  const selected = () =>
    page
      .locator(':is(.react-flow__node,.react-flow__edge).selected')
      .evaluateAll((els) => els.map((el) => el.dataset.id).sort())
  const hit = async (id) => page.locator('.board-find-hit[data-id="' + id + '"]').waitFor()
  const root = async (id) => page.locator('.focus-root[data-id="' + id + '"]').waitFor()
  const ready = async () => {
    await input.waitFor()
    assert.equal(await input.inputValue(), '')
    assert.ok(await input.evaluate((e) => e === document.activeElement))
  }
  const shot = async (name) => {
    if (!preview) return
    await page.mouse.move(8, 12)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.node-card img.remote')].every((image) => {
        const box = image.getBoundingClientRect()
        return (
          box.right <= 0 ||
          box.left >= innerWidth ||
          box.bottom <= 0 ||
          box.top >= innerHeight ||
          (image.complete && image.naturalWidth > 0)
        )
      })
    )
    await page.screenshot({ path: path.join(dir, 'build/qa15/shots', name + '.png'), animations: 'disabled' })
  }
  async function checkLayout() {
    const conflicts = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('.board-frame .glass-bar')].filter(
        (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
      )
      const errors = []
      const field = document.querySelector('.board-find input')?.getBoundingClientRect()
      if (field && field.width < 80) errors.push('Collapsed query field')
      for (const [i, a] of bars.entries()) {
        const r = a.getBoundingClientRect()
        if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
          errors.push(a.className + ' overflow')
        for (const b of bars.slice(i + 1)) {
          const t = b.getBoundingClientRect()
          if (
            Math.min(t.bottom, r.bottom) > Math.max(t.top, r.top) + 1 &&
            Math.min(t.right, r.right) > Math.max(t.left, r.left) + 1
          )
            errors.push([a.className, b.className])
        }
      }
      return errors
    })
    assert.deepEqual(conflicts, [])
  }
  await page.goto(db.url)
  await button('Доска').click()
  await node('a').waitFor()
  await key('Shift+1')
  await checkLayout()
  await node('a').click()
  // XYFlow debounces onMoveEnd with panOnScroll, even for an instant fit.
  // Snapshot the persisted board position before entering temporary Focus.
  await page.waitForFunction(
    (key) => {
      const saved = JSON.parse(localStorage.getItem(key))
      const camera = document.querySelector('.react-flow__renderer')?.__zoom
      return saved && camera && saved.x === camera.x && saved.y === camera.y && saved.zoom === camera.k
    },
    'polka.camera.' + lib.identity + '.' + id
  )
  const original = await camera()
  const stored = await savedCamera()
  await key('f')
  await root('a')
  await key('Shift+f')
  await node('c').waitFor({ state: 'hidden' })
  await checkLayout()
  const branch = await camera()
  await key(mod + 'f')
  await ready()
  await input.fill('ТУМАН')
  await hit('b')
  await bar.getByText('1 из 5', { exact: true }).waitFor()
  await key('Enter')
  await hit('c')
  await bar.getByText('2 из 5', { exact: true }).waitFor()
  await bar.locator('mark').getByText('туман', { exact: true }).waitFor()
  await checkLayout()
  await shot('board-find-wide')
  await key('Shift+Enter')
  await hit('b')
  await key('Shift+Enter')
  await hit('e')
  await button('Следующее совпадение').click()
  await hit('b')
  await input.fill('ДАЛЬНЕМ туман')
  await hit('fe')
  assert.equal(await wireHit.count(), 1)
  await page.locator('.wire-text.board-find-hit[data-wire="fe"]').waitFor()
  assert.equal(await page.locator('.board-find-end').count(), 2)
  assert.deepEqual(await savedCamera(), stored)
  assert.deepEqual(await selected(), ['a'])
  await input.fill('за пределами карты')
  await bar.getByText('Совпадений нет').waitFor()
  assert.ok(await confirm.isDisabled())
  await input.fill('Удалённое содержимое')
  await bar.getByText('Совпадений нет').waitFor()
  await input.fill('объемный LUMEN')
  await hit('c')
  for (const flags of [{ isComposing: true }, { repeat: true }]) {
    await input.dispatchEvent('keydown', { code: 'Escape', key: 'Escape', ...flags })
    await input.dispatchEvent('keydown', { code: 'Enter', key: 'Enter', ...flags })
    await hit('c')
  }
  await key('Escape')
  await bar.waitFor({ state: 'hidden' })
  await root('a')
  await node('c').waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['a'])
  assert.equal(await camera(), branch)
  await key('Escape')
  await focus.waitFor({ state: 'hidden' })
  assert.equal(await camera(), original)
  assert.deepEqual(await selected(), ['a'])
  assert.deepEqual(await read(), initial)

  // A fork must show its connector captions and wait for an explicit choice.
  await key('f')
  await key('BracketRight')
  await root('b')
  await key('Shift+1')
  await key('BracketRight')
  await menu.getByText('Уточнить освещение').waitFor()
  await menu.getByText('Проверить тени').waitFor()
  await checkLayout()
  await shot('board-branches')
  await key('Escape')
  await menu.waitFor({ state: 'hidden' })
  await root('b')
  await key('BracketRight')
  await menu.waitFor()
  await key('End')
  await menu.locator('[role=menuitem]:focus').getByText('Проверить тени').waitFor()
  await key('Enter')
  await root('d')
  await key('BracketLeft')
  await root('b')
  await key(mod + 'f')
  await ready()
  await input.fill('дальнем')
  await hit('fe')
  await key(mod + 'Enter')
  await bar.waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['fe'])
  await root('f')
  await root('e')
  await key('Escape')
  await focus.waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['a'])
  assert.deepEqual(await read(), initial)

  // Search outside a pinned direction does not silently choose another one.
  {
    const trigger = button('Направления', page.locator('.board-history'))
    await trigger.click()
    await button('Мир', page.locator('.direction-list')).click()
    await node('c').waitFor({ state: 'hidden' })
    await key('f')
    await root('a')
    const before = await camera()
    await key(mod + 'f')
    await ready()
    await input.fill('#мяг')
    await bar.getByRole('option').first().waitFor()
    await key('ArrowDown')
    await key('Enter')
    assert.equal(await input.inputValue(), '#"Мягкий свет" ')
    await input.fill('#"Мягкий свет" объемный')
    await hit('c')
    await bar.locator('mark').getByText('Объёмный', { exact: true }).waitFor()
    const routes = bar.locator('.board-find-routes')
    await button('Мягкий свет', routes).waitFor()
    await button('3D', routes).waitFor()
    await button('Вся карта', routes).waitFor()
    await shot('board-find-directions')
    await key('Escape')
    await root('a')
    assert.equal(await camera(), before)
    assert.equal(await trigger.getAttribute('data-active'), String(tagIds[0]))
    await key(mod + 'f')
    await input.fill('#3D объемный')
    await hit('c')
    await key(mod + 'Enter')
    await button('Мягкий свет', routes).evaluate((b) => {
      if (document.activeElement !== b) throw Error('Choice was not focused')
    })
    await key('ArrowRight')
    await key('Enter')
    await root('c')
    assert.equal(await trigger.getAttribute('data-active'), String(tagIds[2]))
    await key('Escape')
    await focus.waitFor({ state: 'hidden' })
    assert.equal(await trigger.getAttribute('data-active'), String(tagIds[2]))
    await key('Escape')
    assert.equal(await trigger.getAttribute('data-active'), null)
    assert.equal(await camera(), original)
  }
  await key(mod + 'f')
  await ready()
  await input.fill('проверка второго клиента')
  await bar.getByText('Совпадений нет').waitFor()
  const item = (await db.rpc('state')).items.find((it) => it.id === ids[3])
  await db.rpc('edit', {
    generation,
    id: item.id,
    version: item.updated,
    title: 'Проверка второго клиента',
    body: item.body,
  })
  await hit('d')
  await key(mod + 'k')
  const library = page.locator('.quick-search input')
  await library.waitFor()
  assert.equal(await bar.count(), 0)
  await key('Escape')
  await library.waitFor({ state: 'hidden' })

  // Block text, cards and menus own their keystrokes, including IME, Ctrl+F and Delete.
  await node('e').dblclick()
  const editor = page.locator('.board-editor')
  await editor.waitFor()
  const testFind = async (target, flags = {}) =>
    target.dispatchEvent('keydown', {
      code: 'KeyF',
      key: 'а',
      ...(await page.evaluate(() =>
        /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
      )),
      ...flags,
    })
  await testFind(editor)
  assert.equal(await bar.count(), 0)
  await key('Escape')
  await node('a').click({ button: 'right' })
  await menu.waitFor()
  await testFind(menu)
  assert.equal(await bar.count(), 0)
  await key('Escape')
  await node('a').press('F2')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await testFind(dialog)
  assert.equal(await bar.count(), 0)
  await key('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await testFind(node('a'), { isComposing: true })
  await testFind(node('a'), { repeat: true })
  assert.equal(await bar.count(), 0)
  await testFind(node('a'))
  await ready()
  await input.pressSequentially('f[]g')
  assert.equal(await input.inputValue(), 'f[]g')
  await key('Backspace')
  assert.equal(await input.inputValue(), 'f[]')
  await close.click()
  await bar.waitFor({ state: 'hidden' })

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 800 })
  await checkLayout()
  await button('Поиск по доске').tap()
  await ready()
  // Hold the real long-note lookup. A tap before it finishes must advance
  // to the second result in reading order, including the late body match.
  let release
  const gate = new Promise((resolve) => (release = resolve))
  const bodySearch = (request) =>
    request.url().endsWith('/api/rpc') && request.postDataJSON()?.op === 'bodySearch'
  const hold = async (route) => {
    if (bodySearch(route.request())) await gate
    await route.continue()
  }
  await page.route('**/api/rpc', hold)
  try {
    const pending = page.waitForRequest(bodySearch)
    await input.fill('Туман')
    // Neither the long trashed note nor the long note outside this board
    // should be read by the server to answer this query.
    assert.deepEqual((await pending).postDataJSON().ids, [ids[2]])
    assert.equal(await bar.getAttribute('aria-busy'), 'true')
    await button('Следующее совпадение', bar).tap()
    await hit('b')
  } finally {
    release()
    await page.unroute('**/api/rpc', hold)
  }
  await hit('c')
  await bar.locator('mark').getByText('туман', { exact: true }).waitFor()
  await checkLayout()
  await shot('board-find-mobile')
  await confirm.tap()
  await bar.waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['c'])
  await key('f')
  await root('c')
  await button('Вместить доску', focus).tap()
  await checkLayout()
  await shot('board-find-selected-mobile')
  await key('Escape')
  await focus.waitFor({ state: 'hidden' })
  await checkLayout()
  assert.deepEqual(await read(), initial)
  await page.evaluate(() =>
    localStorage.setItem(
      'polka.shortcuts',
      JSON.stringify({
        boardFind: 'KeyY',
        nextNeighbor: 'KeyU',
        previousNeighbor: '',
        boardDirections: 'Shift+KeyY',
        tags: 'Shift+KeyO',
        save: 'Mod+Shift+Enter',
      })
    )
  )
  await page.reload()
  await node('a').waitFor()
  await testFind(node('a'))
  assert.equal(await bar.count(), 0)
  await node('a').dispatchEvent('keydown', { key: 'н', code: 'KeyY' })
  await ready()
  await input.fill('Холодный')
  await key(mod + 'Enter')
  assert.equal(await input.inputValue(), 'Холодный')
  await key(mod + 'Shift+Enter')
  await bar.waitFor({ state: 'hidden' })
  await node('a').waitFor()
  await key('BracketRight')
  assert.deepEqual(await selected(), ['a'])
  await key('u')
  assert.deepEqual(await selected(), ['b'])
  await key('BracketLeft')
  assert.deepEqual(await selected(), ['b'])
  await key('Shift+o')
  await page.locator('.tag-dialog').waitFor()
  await key('Escape')
  await page.locator('.tag-dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['b'])
  await key('Shift+y')
  await button('Мир', page.locator('.direction-list')).waitFor()
  await key('Escape')
  await page.locator('.direction-list').waitFor({ state: 'hidden' })
  assert.deepEqual(await selected(), ['b'])

  const count = large ? 3000 : 116
  const manyNodes = Array.from({ length: count }, (_, i) => ({
    id: 'n' + i,
    kind: 'note',
    text: 'Маршрут ' + (i + 1),
    x: (i % 50) * 240,
    y: Math.floor(i / 50) * 190,
    w: 190,
    h: 120,
    tone: 'mint',
  }))
  const manyEdges = Array.from({ length: large ? 5000 : 116 }, (_, i) => ({
    id: 'w' + i,
    from: 'n' + (i % count),
    to: 'n' + ((i + 1 + Math.floor(i / count)) % count),
    start: 'r',
    end: 'l',
    text: 'Маршрут',
  }))
  await create('Полный обзор', { nodes: manyNodes, edges: manyEdges })
  await key('y')
  await ready()
  await input.fill('Холодный')
  await page.locator('.board-chooser').click()
  await page.locator('.board-switcher').getByRole('menuitem', { name: 'Полный обзор', exact: true }).click()
  page.setDefaultTimeout(large ? 90000 : 12000)
  await node(large ? 'n1525' : 'n0').waitFor()
  assert.equal(await bar.count(), 0)
  await key('y')
  await ready()
  await input.fill('Маршрут')
  await bar.getByText('1 из ' + (count + manyEdges.length), { exact: true }).waitFor()
  await input.fill('Маршрут ' + count)
  await hit('n' + (count - 1))
  await confirm.click()
  await node('n' + (count - 1))
    .and(page.locator(':focus'))
    .waitFor({ timeout: 5000 })
  await key('f')
  await root('n' + (count - 1))
  await key('u')
  await root('n0')
  await node('n0').and(page.locator(':focus')).waitFor({ timeout: 5000 })
  await key('Escape')
  await focus.waitFor({ state: 'hidden' })
  // Open the same browser tab on a second disposable profile. A new search
  // must start empty, even if a replacement arrives while the field is active.
  {
    await key('y')
    await ready()
    await input.fill('Маршрут ' + count)
    await hit('n' + (count - 1))
    const other = await start(await fresh())
    try {
      const state = await other.rpc('state', { incremental: true })
      const previous = state.generation ?? state.identity
      await page.goto(other.url)
      await button('Доска').click()
      await page.locator('.blank-board').waitFor({ timeout: 8000 })
      assert.equal(await bar.count(), 0)
      await key(mod + 'f')
      await ready()
      await input.fill('Не сохранять этот запрос')
      await bar.getByText('Совпадений нет').waitFor()
      assert.ok(await input.evaluate((e) => e === document.activeElement))
      const archive = await fetch(db.base + '/api/backup', {
        headers: { Authorization: 'Bearer ' + db.key },
      })
      assert.equal(archive.status, 200)
      const restored = await fetch(other.base + '/api/restore', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + other.key },
        body: await archive.arrayBuffer(),
      })
      assert.equal(restored.status, 200, await restored.text())
      const current = await other.rpc('state', { incremental: true })
      assert.notEqual(current.generation ?? current.identity, previous)
      await bar.waitFor({ state: 'hidden', timeout: 12000 })
      await button('Поиск по доске').click()
      await ready()
    } finally {
      await other.stop()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'BOARD FIND PASS · ' +
      count +
      ' blocks / ' +
      manyEdges.length +
      ' wires · wrap, snippets, live updates, focus, camera, selection, branches, menu, remaps, touch, tags, directions and library replacement'
  )
} finally {
  await browser?.close()
  await db.stop()
}
