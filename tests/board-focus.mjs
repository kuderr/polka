import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { dir, fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
const preview = process.argv.includes('--preview')
let browser
try {
  await db.rpc('previews', { done: false })
  const keys = 'abcdef'
  const { ids } = await db.rpc('add', {
    items: [...keys, 'g'].map((key) => ({ title: key.toUpperCase(), body: 'Материал ' + key })),
  })
  const nodes = [...keys].map((id, i) => ({
    id,
    kind: 'card',
    item: ids[i],
    w: 230,
    h: 180,
    x: (i % 3) * 320,
    y: Math.floor(i / 3) * 265,
  }))
  const edges = ['ab', 'bc', 'de'].map((id) => ({ id, from: id[0], to: id[1], start: 'r', end: 'l' }))
  const create = (name, scene) => db.rpc('saveBoard', { scope: 0, name, scene })
  async function plan(name, slots) {
    const saved = await db.rpc('plan', { name })
    await db.rpc('addSteps', { plan: saved.id, ids: slots.map((i) => ids[i]) })
    return saved
  }
  const first = await plan('Практика', [0, 1, 3])
  const second = await plan('Теория', [1, 2, 4])
  await plan('За пределами доски', [6])
  await db.rpc('done', { plan: second.id, id: ids[2], done: true })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
  })
  page.setDefaultTimeout(7500)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const card = (key) => page.locator('.node-card[data-id="' + key + '"]')
  const mark = (key) => card(key).locator('.board-progress')
  const options = page.locator('.board-options')
  const focus = page.locator('.board-focus[role="toolbar"]')
  const trigger = page.locator('.board-history .board-view-trigger')
  const camera = page.locator('.react-flow__viewport')
  const view = page.locator('.board-view')
  const toggle = view.getByRole('switch', { name: 'Показывать прогресс', exact: true })
  const picker = view.getByRole('combobox')
  const list = page.getByRole('listbox')
  const option = (name) => list.getByRole('option', { name, exact: true })
  const local = 'На этой доске'
  const read = (board) => db.rpc('board', { id: board.id })
  const marked = async (board) =>
    (await read(board)).scene.nodes
      .filter((n) => n.done)
      .map((n) => n.id)
      .sort()
      .join('')
  const steps = async (plan) =>
    (await db.rpc('state')).steps
      .filter((s) => s.plan === plan.id && s.done)
      .map((s) => keys[ids.indexOf(s.item)])
      .sort()
      .join('')
  async function persisted(get, expected) {
    for (let i = 0; i < 80; i++) {
      if ((await get()) === expected) return
      await wait(75)
    }
    assert.equal(await get(), expected)
  }
  async function checkMarks(done, shown = keys) {
    await page.waitForFunction(
      ({ done, shown }) => {
        const buttons = [...document.querySelectorAll('.node-card .board-progress')].filter(
          (el) => el.getClientRects().length
        )
        const key = (el) => el.closest('.node-card').dataset.id
        return (
          buttons.map(key).sort().join('') === shown &&
          buttons.every((el) => el.getAttribute('aria-pressed') === String(done.includes(key(el)))) &&
          [...document.querySelectorAll('.node-card .live-card.is-done')].map(key).sort().join('') === done
        )
      },
      { done, shown }
    )
  }
  async function source(current, next, touch = false) {
    if (touch) await trigger.tap()
    else await trigger.click()
    await toggle.waitFor()
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click()
    await picker.waitFor()
    assert.ok((await picker.innerText()).includes(current))
    if (next) {
      await picker.click()
      await option(local).waitFor()
      await option('Практика').waitFor()
      await option('Теория').waitFor()
      assert.equal(await option('За пределами доски').count(), 0)
      await option(next).click()
      await list.waitFor({ state: 'hidden' })
    }
    if (touch) await fits(view)
    if (await view.isVisible()) await page.keyboard.press('Escape')
    await view.waitFor({ state: 'hidden' })
  }
  async function visit(name) {
    await page.locator('.board-chooser').click()
    await page.locator('.board-switcher').getByRole('menuitem', { name, exact: true }).click()
    await button('Выбрать доску · ' + name).waitFor()
    await card('a').waitFor()
  }
  async function area(visible, hide = false) {
    await page.waitForFunction(
      ({ visible, hide, keys, wires }) => {
        function matches(el, inside) {
          const hidden = !el || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden'
          if (hidden) return !inside && hide
          const dimmed = el.closest('.outside-focus') || el.querySelector('.outside-focus')
          if (inside) return !dimmed
          return (
            !hide &&
            dimmed &&
            (getComputedStyle(dimmed).pointerEvents === 'none' || !!dimmed.closest('[inert]'))
          )
        }
        return (
          [...keys].every((id) =>
            matches(document.querySelector('.node-card[data-id="' + id + '"]'), visible.includes(id))
          ) &&
          wires.every((id) =>
            matches(
              document.querySelector('.react-flow__edge[data-id="' + id + '"]'),
              [...id].every((k) => visible.includes(k))
            )
          )
        )
      },
      { visible, hide, keys, wires: edges.map((e) => e.id) }
    )
  }
  async function fits(locator) {
    assert.ok(
      await locator.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.left >= -1 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth
        )
      })
    )
  }
  async function tabPastOutside() {
    // B is the last visible card. Neither direction should visit the controls on C–F.
    await mark('b').focus()
    await page.keyboard.press('Tab')
    assert.ok(await button('Указатель').evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Shift+Tab')
    assert.ok(await mark('b').evaluate((el) => el === document.activeElement))
  }

  await page.goto(db.url)
  await button('Доска').click()
  // Enable progress while the board still has no ID. Its first save must bind
  // the preference to this board and keep it across reloads.
  await page.locator('.blank-board').waitFor()
  await trigger.click()
  await toggle.click()
  await page.keyboard.press('Escape')
  await view.waitFor({ state: 'hidden' })
  await button('Выбрать с полки').click()
  await page
    .locator('.board-match')
    .filter({ has: page.getByText('A', { exact: true }) })
    .click()
  await button('Разместить · 1').click()
  await page.getByRole('status', { name: 'Все изменения сохранены' }).waitFor()
  const [freshBoard] = (await db.rpc('state')).boards
  assert.ok(freshBoard.id > 0)
  const freshNode = (await read(freshBoard)).scene.nodes[0]
  assert.equal(freshNode.item, ids[0])
  await mark(freshNode.id).click()
  await persisted(() => marked(freshBoard), freshNode.id)
  await page.reload()
  await checkMarks(freshNode.id, freshNode.id)

  // Cards cannot be duplicated. A rejected shortcut must preserve focus.
  await card(freshNode.id).click()
  await button('Фокус', options).click()
  await button('Скрыть остальные', focus).click()
  await page.keyboard.press('Control+d')
  await button('Приглушить остальные', focus).waitFor()
  await page.locator('.react-flow__pane').click({ button: 'right', position: { x: 235, y: 220 } })
  await page.getByRole('menuitem', { name: 'Новый стикер', exact: true }).click()
  await focus.waitFor({ state: 'hidden' })
  const editor = page.locator('textarea.board-editor:focus')
  await editor.fill('Новый блок')
  await editor.press('Escape')

  // Every entry point must show and select the new node even when other nodes were hidden.
  const selectedNote = page.locator('.node-note.selected')
  for (const duplicate of [
    () => button('Дублировать', options).click(),
    async () => {
      await selectedNote.click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Дублировать', exact: true }).click()
    },
    () => page.keyboard.press('Control+d'),
  ]) {
    const previous = await selectedNote.getAttribute('data-id')
    await button('Фокус', options).click()
    await card(freshNode.id).waitFor({ state: 'hidden' })
    await duplicate()
    await focus.waitFor({ state: 'hidden' })
    await selectedNote.waitFor()
    assert.notEqual(await selectedNote.getAttribute('data-id'), previous)
  }
  // Select all is limited to the focus area. Removing the last root exits focus.
  await button('Фокус', options).click()
  await card(freshNode.id).waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await focus.waitFor({ state: 'hidden' })
  await checkMarks(freshNode.id, freshNode.id)
  await persisted(async () => (await read(freshBoard)).scene.nodes.length, 4)
  await page.keyboard.press('Control+z')
  await persisted(async () => (await read(freshBoard)).scene.nodes.length, 5)

  const graph = await create('Цепочки', { nodes, edges })
  const copy = await create('Сравнение', { nodes: nodes.slice(0, 3), edges: edges.slice(0, 2) })
  if (preview) {
    // Illustrate the same three-node path with the bundled artwork on a disposable board.
    const samples = [
      ['Холодный рассвет', 'morning'],
      ['Туман в хвойном лесу', 'forest'],
      ['Освещение с Lumen', 'hall'],
      ['Материалы в Unreal Engine', 'spheres'],
      ['Графы и события', 'nodes'],
      ['Сравнение ракурсов'],
    ]
    const { items } = await db.rpc('state')
    for (const [i, [title, cover]] of samples.entries()) {
      const { id, updated } = items.find((item) => item.id === ids[i])
      await db.rpc('edit', { id, version: updated, title, body: 'Сравнить свет и тени в сцене' })
      if (!cover) continue
      const image = await fetch(db.base + '/examples/' + cover + '.jpg')
      assert.ok(image.ok)
      const saved = await fetch(db.base + '/api/file?name=example.jpg&folder=0&plan=0&cover=' + id, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
        body: await image.arrayBuffer(),
        redirect: 'error',
      })
      assert.ok(saved.ok)
    }
    await page.emulateMedia({ colorScheme: 'dark' })
  }
  await page.evaluate(() => localStorage.setItem('polka.snap', '1'))
  await page.reload()
  await visit('Цепочки')
  await card('f').waitFor()
  await checkMarks('', '')
  await source(local)
  await checkMarks('')
  await trigger.click()
  await toggle.click()
  await page.keyboard.press('Escape')
  await checkMarks('', '')
  await source(local)
  await mark('a').click()
  await checkMarks('a')
  await persisted(() => marked(graph), 'a')
  await page.keyboard.press('Control+z')
  await checkMarks('')
  await page.keyboard.press('Control+Shift+z')
  await checkMarks('a')
  await page.keyboard.press('Escape')
  await card('b').click()
  await card('c').click({ modifiers: ['Control'] })
  await button('Готово', options).click()
  await checkMarks('abc')
  await persisted(() => marked(graph), 'abc')
  await page.keyboard.press('Control+z')
  await checkMarks('a')
  await persisted(() => marked(graph), 'a')
  assert.equal(await steps(first), '')
  assert.equal(await steps(second), 'c')

  // Focus is a view operation. One step from A includes B, the whole chain also includes C.
  const before = await read(graph)
  const transform = () => camera.evaluate((el) => getComputedStyle(el).transform)
  const initialCamera = await transform()
  async function restored() {
    await focus.waitFor({ state: 'hidden' })
    await area(keys)
    await page.waitForFunction(
      (expected) => getComputedStyle(document.querySelector('.react-flow__viewport')).transform === expected,
      initialCamera
    )
    assert.deepEqual(await read(graph), before)
  }
  async function shot(stage) {
    if (!preview) return
    await page.mouse.move(700, 24)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.querySelectorAll('.node-card img')].map((image) => image.decode()))
    })
    await page.screenshot({
      path: path.join(dir, 'build/qa14/preview', 'board-focus-' + stage + '.png'),
      animations: 'disabled',
    })
  }
  const selected = () =>
    page.locator('.node-card.selected').evaluateAll((els) =>
      els
        .map((el) => el.dataset.id)
        .sort()
        .join('')
    )

  // An automatic fit animation must not cancel a keyboard choice as a pan would.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await card('a').click()
  await page.keyboard.press('f')
  await card('b').focus()
  await page.keyboard.down('Space')
  await page.waitForFunction(
    (initial) => getComputedStyle(document.querySelector('.react-flow__viewport')).transform !== initial,
    initialCamera
  )
  await page.keyboard.up('Space')
  await area('abc')
  assert.equal(await selected(), 'b')
  await page.keyboard.press('Escape')
  await restored()
  await page.emulateMedia({ reducedMotion: 'reduce' })

  // Follow A → B → C in both display modes. The camera must not re-fit on a hop.
  if (preview) {
    // Keep progress shading separate from focus shading in the illustrations.
    await trigger.click()
    await toggle.click()
    await page.keyboard.press('Escape')
    await checkMarks('', '')
  }
  for (const hide of [true, false]) {
    await card('a').click()
    await page.keyboard.press('f')
    await button(hide ? 'Скрыть остальные' : 'Приглушить остальные', focus).click()
    await area('ab', hide)
    // Pan once to keep room for C on the right, independently of the initial fit.
    const box = await page.locator('.work-area').boundingBox()
    const x = box.x + box.width / 2
    await page.mouse.move(x, box.y + 190)
    await page.mouse.down()
    await page.mouse.move(x - 165, box.y + 72, { steps: 10 })
    await page.mouse.up()
    const panned = await transform()
    assert.notEqual(panned, initialCamera)
    for (const expected of ['ab', 'a']) {
      await card('b').click({ modifiers: ['Control'] })
      assert.equal(await selected(), expected)
      await area('ab', hide)
    }
    // Cross the drag threshold but stay in the same 20px snap cell.
    // The following normal click must still advance the branch.
    if (hide) {
      const b = await card('b').boundingBox()
      const x = b.x + b.width / 2 + 5
      const y = b.y + b.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 5, y, { steps: 4 })
      await page.mouse.up()
      assert.deepEqual(await card('b').boundingBox(), b)
      await area('ab', hide)
    }
    if (!hide) await shot('before')
    await card('b').click()
    await area('abc', hide)
    assert.equal(await selected(), 'b')
    assert.equal(await transform(), panned)
    if (!hide) await shot('after')
    await card('c').click()
    await area('bc', hide)
    assert.equal(await selected(), 'c')
    assert.equal(await transform(), panned)
    assert.equal(await button('Соседи', focus).getAttribute('aria-pressed'), 'true')
    await page.keyboard.press(hide ? 'f' : 'Escape')
    await restored()
  }
  if (preview) await source(local)

  await card('a').click()
  await button('Снять отметку', options).waitFor()
  await button('Фокус', options).click()
  await focus.waitFor()
  await area('ab')
  await tabPastOutside()
  await mark('a').focus()
  await page.keyboard.press('Tab')
  assert.ok(await card('b').evaluate((el) => el === document.activeElement))
  await area('ab')
  await page.keyboard.press('Space')
  await area('abc')
  await card('a').click()
  await area('ab')
  await button('Вся цепочка', focus).click()
  await area('abc')
  await button('Выбранное', focus).click()
  await area('a')
  await button('Соседи', focus).click()
  await button('Скрыть остальные', focus).click()
  await area('ab', true)
  // A tooltip dismissed by Shift+Tab or a click must not consume the next Escape
  // while normal animations are enabled.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await tabPastOutside()
  await button('Приглушить остальные', focus).click()
  await area('ab')
  await page.keyboard.press('Escape')
  await restored()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await card('d').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Фокус', exact: true }).click()
  await area('de')
  await button('Выйти из фокуса', focus).click()
  await area(keys)
  assert.deepEqual(await read(graph), before)
  await page.reload()
  await checkMarks('a')

  // Two boards share a card, while two lists share a different step.
  await visit('Сравнение')
  await source(local)
  await checkMarks('', 'abc')
  await mark('b').click()
  await persisted(() => marked(copy), 'b')
  await visit('Цепочки')
  await checkMarks('a')
  await source(local, 'Практика')
  await checkMarks('', 'abd')
  await mark('b').click()
  await persisted(() => steps(first), 'b')
  await button('Отменить', page.locator('[data-sonner-toast]')).click()
  await persisted(() => steps(first), '')
  await checkMarks('', 'abd')
  await mark('b').click()
  await persisted(() => steps(first), 'b')
  await page.reload()
  await checkMarks('b', 'abd')
  // A bulk update skips unrelated cards. Undo must leave B as it was.
  await page.keyboard.press('Control+a')
  await button('Готово', options).click()
  await checkMarks('abd', 'abd')
  await persisted(() => steps(first), 'abd')
  await button('Отменить', page.locator('[data-sonner-toast]')).click()
  await checkMarks('b', 'abd')
  await persisted(() => steps(first), 'b')
  await page.keyboard.press('Escape')
  await visit('Сравнение')
  await checkMarks('b', 'abc')
  await visit('Цепочки')
  await card('b').click()
  await button('Фокус', options).click()
  await area('abc')
  await source('Практика', 'Теория')
  await area('abc')
  await checkMarks('c', 'bce')
  await mark('b').click()
  await persisted(() => steps(second), 'bc')
  assert.equal(await steps(first), 'b')
  await source('Теория', local)
  await area('abc')
  await checkMarks('a')
  // Undo belongs to the edited plan, even after changing the displayed source.
  await button('Отменить', page.locator('[data-sonner-toast]')).click()
  await persisted(() => steps(second), 'c')
  await page.keyboard.press('Escape')
  await area(keys)
  assert.equal(await steps(first), 'b')
  assert.equal(await steps(second), 'c')
  assert.equal(await marked(copy), 'b')
  assert.deepEqual(await read(graph), before)

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 360, height: 800 })
  await source(local, undefined, true)
  await button('Вместить доску').tap()
  await card('b').tap()
  await button('Фокус', options).tap()
  await area('abc')
  await fits(focus)
  await card('c').tap()
  await area('bc')
  await card('b').tap()
  await area('abc')
  await button('Выбранное', focus).tap()
  await area('b')
  await button('Выйти из фокуса', focus).tap()
  await area(keys)
  assert.deepEqual(await read(graph), before)
  assert.deepEqual(errors, [])
  console.log(
    'BOARD FOCUS PASS · first save, Tab, Space, neighbor navigation, camera, multi-select, chains, add, duplicate, delete, plan changes, undo, reload and touch'
  )
} finally {
  await browser?.close()
  await db.stop()
}
