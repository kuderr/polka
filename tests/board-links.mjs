import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser, pressTab } from './browser.mjs'
import { dir, fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
const preview = process.argv.includes('--preview')
let browser
try {
  await db.rpc('previews', { done: false })
  const lib = await db.rpc('state')
  const generation = lib.generation ?? lib.identity
  const draft = (name, scope, nodes, edges = [], pins = []) => ({
    name,
    scope,
    scene: { nodes, edges, pins },
  })
  const save = (file) => db.rpc('saveBoard', { ...file, generation, board_format: 4 })
  const read = (id) => db.rpc('board', { id, generation })
  const note = (id, text, x, y, extra = {}) => ({
    id,
    kind: 'note',
    x,
    y,
    w: 246,
    h: 154,
    tone: 'mint',
    text,
    ...extra,
  })
  const link = (id, board, x, y, node) =>
    note(id, '', x, y, { tone: 'paper', link: node ? { board, node } : { board } })
  const wire = (from, to, text) => ({
    id: from + '-' + to,
    from,
    to,
    start: 'r',
    end: 'l',
    text,
    tone: 'green',
  })
  const world = (await db.rpc('createTag', { generation, name: 'Мир', color: '#087e59' })).id
  const art = (await db.rpc('createTag', { generation, name: '3D' })).id
  const folder = (await db.rpc('folder', { name: 'Освещение' })).id
  const other = (await db.rpc('folder', { name: 'Материалы' })).id
  const { ids } = await db.rpc('add', {
    items: [
      { title: 'Переход к сумеркам', body: 'Оцени контраст силуэта.' },
      { title: 'Скрытая карточка', body: 'Удалённый текст.' },
    ],
  })
  const example = await fetch(db.base + '/examples/morning.jpg')
  assert.ok(example.ok)
  const response = await fetch(db.base + '/api/file?name=example.jpg&folder=0&plan=0&cover=' + ids[0], {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
    body: await example.arrayBuffer(),
    redirect: 'error',
  })
  assert.ok(response.ok)
  const map = (await save(draft('Карта тем', 0, []))).id
  const finish = (
    await save(
      draft(
        'Проверка',
        folder,
        [note('test', 'Проверь силуэт на закате', 0, 0, { tone: 'blue' }), link('loop', map, 410, 0)],
        [wire('test', 'loop', 'Повторить')]
      )
    )
  ).id
  const cyclic = await read(finish)
  cyclic.scene.nodes.push(link('inside', finish, 0, 252, 'test'))
  await save(cyclic)
  const child = (
    await save(
      draft(
        'Атмосфера',
        folder,
        [
          note('anchor', 'Расставь источники света', 0, 0),
          link('details', finish, 410, 0),
          { kind: 'card', id: 'deleted', item: ids[1], x: 0, y: 230, w: 236, h: 202 },
        ],
        [wire('anchor', 'details', 'Сравнить'), wire('deleted', 'details', 'Закрытая связь')]
      )
    )
  ).id
  await save(draft('Атмосфера', other, [note('twin', 'Чужая доска', 0, 0)]))
  const wideNodes = Array.from({ length: 180 }, (_, i) => {
    const position = { x: -6000 + (i % 30) * 400, y: -300 + Math.floor(i / 30) * 120, w: 246, h: 100 }
    return i === 179
      ? { id: 'wide-' + i, kind: 'card', item: ids[0], ...position }
      : note(
          'wide-' + i,
          i === 178 ? 'ДлинноеНазвание'.repeat(30) : 'Блок ' + i,
          position.x,
          position.y,
          position
        )
  })
  const wide = (await save(draft('Широкая карта', other, wideNodes))).id
  await save({
    ...draft(
      'Карта тем',
      0,
      [
        { kind: 'card', id: 'start', item: ids[0], x: 0, y: 0, w: 236, h: 202, common: true },
        { ...link('route', child, 390, 24, 'anchor'), tagIds: [world] },
        note('parallel', 'Проверь материалы', 390, 278, { tone: 'lilac', tagIds: [art] }),
      ],
      [wire('start', 'route', 'Свет'), wire('start', 'parallel', 'Фактура')],
      [{ tag: world }, { tag: art }]
    ),
    id: map,
    version: (await read(map)).version,
  })
  await db.rpc('trash', { ids: [ids[1]], trashed: true })
  const source = await read(map)
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(7500)
  await page.addInitScript(() =>
    localStorage.setItem('polka.shortcuts', JSON.stringify({ boardBack: 'Shift+KeyP' }))
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const reads = []
  let hold = false,
    replacement,
    beforeRead
  await page.route('**/api/rpc', async (route) => {
    const args = route.request().postDataJSON()
    if (hold && args.op === 'state') return route.abort()
    if (replacement && args.op === 'state') return route.fulfill({ json: replacement })
    if (args.op === 'board') {
      reads.push(args.id)
      if (beforeRead) {
        const change = beforeRead
        beforeRead = undefined
        await change(args.id)
      }
    }
    return route.continue()
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const node = (id) => page.locator('.work-area .react-flow__node[data-id="' + id + '"]')
  const active = (name) => button('Выбрать доску · ' + name).waitFor()
  const back = page.locator('.board-back')
  const linkCard = node('route').locator('.linked-board')
  const camera = () =>
    page
      .locator('.work-area .react-flow__viewport')
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).toString())
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  async function persisted(predicate) {
    for (let i = 0; i < 80; i++) {
      const board = await read(map)
      if (predicate(board)) return board
      await wait(60)
    }
    throw Error('Board change was not persisted')
  }
  async function checkLayout() {
    assert.ok(
      await page.evaluate(() => {
        const left = document.querySelector('.board-name').getBoundingClientRect()
        const right = document.querySelector('.board-history').getBoundingClientRect()
        return (
          left.right <= right.left &&
          right.right <= innerWidth &&
          document.documentElement.scrollWidth <= innerWidth
        )
      }),
      'Board controls overlap'
    )
  }
  async function picture(name) {
    if (!preview) return
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: path.join(dir, 'build', 'qa15', 'shots', 'board-links-' + name + '.png') })
  }
  async function pick(anchor = false) {
    const base = reads.length
    await button('Ссылка на доску').click()
    const field = dialog.getByLabel('Найти доску')
    await field.fill(anchor ? '#' + child : 'Атмосфера освещение')
    await field.press('Enter')
    await button('Вся доска', dialog).waitFor()
    assert.equal(reads.length, base, 'No scene read before choosing an anchor')
    if (!anchor) await button('Вся доска', dialog).click()
    else {
      await button('К блоку', dialog).click()
      const filter = dialog.getByLabel('Найти блок')
      await dialog.locator('.link-nodes').waitFor()
      assert.doesNotMatch(await dialog.innerText(), /Скрытая|Удалённый/)
      assert.equal(await dialog.locator('.link-nodes button').count(), 2)
      assert.equal(await dialog.locator('.anchor-preview path').count(), 2)
      await filter.fill('Ничего похожего')
      await dialog.getByText('Ничего не найдено').waitFor()
      await button('Очистить фильтр', dialog).click()
      assert.equal(await filter.inputValue(), '')
      assert.ok(await filter.evaluate((el) => el === document.activeElement))
      await filter.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      assert.equal(await dialog.locator('.link-nodes [aria-current] small').innerText(), 'details')
      await filter.fill('источники')
      assert.equal(await dialog.locator('.link-nodes [aria-current] small').innerText(), 'anchor')
      await picture('picker')
      await filter.press('Enter')
      assert.deepEqual(reads.slice(base), [child])
    }
    await dialog.waitFor({ state: 'hidden' })
    const saved = await persisted((file) => file.scene.nodes.length === 4)
    assert.deepEqual(saved.scene.nodes[3].link, anchor ? { board: child, node: 'anchor' } : { board: child })
    await page.keyboard.press('ControlOrMeta+z')
    const after = await persisted((file) => file.scene.nodes.length === 3)
    assert.deepEqual(after.scene, source.scene)
  }
  await page.goto(db.url)
  await button('Доска').click()
  await active('Карта тем')
  await linkCard.waitFor()
  assert.match(await linkCard.innerText(), /Освещение/)
  await checkLayout()
  if (preview) await page.waitForFunction(() => document.querySelector('.node-card img.remote')?.naturalWidth)
  await picture('wide')
  await pick()
  await pick(true)
  for (const [width, theme, touch] of [
    [1280, 'light', false],
    [360, 'dark', true],
  ]) {
    await page.setViewportSize({ width, height: 840 })
    await page.emulateMedia({ colorScheme: theme })
    await button('Ссылка на доску').click()
    await dialog.getByLabel('Найти доску').fill('#' + wide)
    await dialog.getByRole('menuitem', { name: 'Широкая карта', exact: true }).click()
    await button('К блоку', dialog).click()
    const sketch = dialog.locator('.anchor-preview')
    await sketch.waitFor()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(
      await sketch.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const dialog = el.closest('[role="dialog"]').getBoundingClientRect()
        return box.left >= dialog.left && box.right <= dialog.right && box.width > 0
      }),
      'Wide scene preview must stay inside its dialog'
    )
    const target = wideNodes.at(-1)
    const point = await sketch.evaluate((svg, block) => {
      const point = new DOMPoint(block.x + block.w / 2, block.y + block.h / 2).matrixTransform(
        svg.getScreenCTM()
      )
      return { x: point.x, y: point.y }
    }, target)
    if (touch) await page.touchscreen.tap(point.x, point.y)
    else {
      await page.mouse.move(point.x, point.y)
      await dialog.locator('figcaption').filter({ hasText: target.id }).waitFor()
      await page.mouse.click(point.x, point.y)
    }
    await dialog.waitFor({ state: 'hidden' })
    const saved = await persisted((file) => file.scene.nodes.length === 4)
    assert.deepEqual(saved.scene.nodes[3].link, { board: wide, node: target.id })
    await page.keyboard.press('ControlOrMeta+z')
    await persisted((file) => file.scene.nodes.length === 3)
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.emulateMedia({ colorScheme: 'light' })
  await pick(true)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await persisted((file) => file.scene.nodes.length === 4)
  await page.keyboard.press('ControlOrMeta+z')
  await persisted((file) => file.scene.nodes.length === 3)
  const baseline = (await read(map)).version
  async function copyBoard(name) {
    await button('Действия с доской').click()
    await menu('Создать копию').click()
    await dialog.getByLabel('Название доски').fill(name)
    await button('Сохранить', dialog).click()
    await active(name)
    const copy = (await db.rpc('state')).boards.find((b) => b.name === name)
    assert.deepEqual((await read(copy.id)).scene, source.scene)
    await button('Выбрать доску · ' + name).click()
    await menu('Карта тем').click()
    await active('Карта тем')
  }
  await copyBoard('Копия карты')

  async function overview(label, jump = false) {
    const base = reads.length
    await button('Действия с доской').click()
    await menu('Развернуть всё').click()
    await dialog.locator('.overview-status').getByText('Доски · 3', { exact: true }).waitFor()
    await dialog.locator('.overview-group[data-board="' + child + '"]').waitFor()
    assert.deepEqual(reads.slice(base), [child, finish])
    assert.doesNotMatch(await dialog.innerText(), /Скрытая|Удалённый|Закрытая связь|Чужая доска/)
    await page.keyboard.press('Delete')
    assert.equal((await read(map)).version, baseline)
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await picture(label)
    const fitBoard = dialog.getByRole('combobox', { name: 'Доски' })
    const overviewCamera = () => dialog.locator('.overview-stage .react-flow__viewport').getAttribute('style')
    const overviewTransform = await overviewCamera()
    assert.ok((await fitBoard.boundingBox()).height >= 34)
    const option = page.getByRole('option', { name: 'Атмосфера · #' + child })
    if (jump) {
      await fitBoard.press('Enter')
      await option.press('Enter')
    } else {
      await fitBoard.tap()
      await option.tap()
    }
    await fitBoard.getByText('Атмосфера · #' + child, { exact: true }).waitFor()
    await page.waitForFunction(
      (before) =>
        document.querySelector('.overview-stage .react-flow__viewport').getAttribute('style') !== before,
      overviewTransform
    )
    const fittedTransform = await overviewCamera()
    if (jump) {
      // Going back through the tab order must reveal the focused block,
      // even when a different board was previously fitted to the screen.
      await fitBoard.focus()
      await pressTab(page, true)
      await dialog.locator('.overview-block[data-node="inside"]:focus').waitFor()
      // Revealing a keyboard target is not a whole-board fit: a board can
      // exceed the viewport even at the minimum zoom.
      await fitBoard.getByText('Вместить доску', { exact: true }).waitFor()
      assert.equal(await dialog.locator('.overview-stage .react-flow').evaluate((el) => el.scrollLeft), 0)
      assert.ok(
        await dialog.locator('.overview-block[data-node="inside"]').evaluate((el) => {
          const target = el.getBoundingClientRect()
          const area = el.closest('.overview-stage').getBoundingClientRect()
          return (
            target.left >= area.left &&
            target.right <= area.right &&
            target.top >= area.top &&
            target.bottom <= area.bottom
          )
        })
      )
      // Preserve the natural keyboard check above, then force the proven
      // ordering: Select's real close-autofocus handler runs after Shift+Tab.
      // Hold only this listbox's one event, without changing timers or focus().
      await fitBoard.press('Enter')
      await option.evaluate((el) => {
        const content = el.closest('.overview-choices')
        if (!content) throw Error('Expected the overview Select listbox')
        const add = EventTarget.prototype.addEventListener
        const type = 'focusScope.autoFocusOnUnmount'
        const gate = { held: false, release: undefined, cleanup: undefined }
        window.__polkaOverviewClose = gate
        const hold = (event, listener) => {
          event.preventDefault()
          gate.held = true
          gate.release = () => {
            gate.release = undefined
            add.call(content, type, listener, { once: true })
            content.dispatchEvent(new CustomEvent(type, { cancelable: true }))
          }
        }
        const intercept = function (name, listener, options) {
          if (this !== content || name !== type) return add.call(this, name, listener, options)
          EventTarget.prototype.addEventListener = add
          add.call(this, name, (event) => hold(event, listener), { once: true })
        }
        EventTarget.prototype.addEventListener = intercept
        gate.cleanup = () => {
          if (EventTarget.prototype.addEventListener === intercept)
            EventTarget.prototype.addEventListener = add
          delete window.__polkaOverviewClose
        }
      })
      try {
        await option.press('Enter')
        await fitBoard.getByText('Атмосфера · #' + child, { exact: true }).waitFor()
        await page.waitForFunction(() => window.__polkaOverviewClose.held)
        await fitBoard.focus()
        await pressTab(page, true)
        await dialog.locator('.overview-block[data-node="inside"]:focus').waitFor()
        await page.evaluate(() => window.__polkaOverviewClose.release())
        assert.ok(
          await dialog
            .locator('.overview-block[data-node="inside"]')
            .evaluate((el) => el === document.activeElement),
          'A delayed Select close autofocus must not steal the newer keyboard focus'
        )
      } finally {
        await page.evaluate(() => window.__polkaOverviewClose?.cleanup())
      }
    }
    await button('Общая карта', dialog).click()
    await fitBoard.getByText('Вместить доску', { exact: true }).waitFor()
    assert.notEqual(await overviewCamera(), fittedTransform)
    if (jump) {
      await dialog.locator('.overview-block[data-node="anchor"]').click()
      await active('Атмосфера')
      await page.locator('.react-flow__node.selected[data-id="anchor"]:focus').waitFor()
      await back.click()
      await active('Карта тем')
    } else await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  await overview('overview', true)

  const before = await camera()
  await button('Направления').click()
  await button('Мир').click()
  const onDirection = await camera()
  await linkCard.click()
  await page.keyboard.press('f')
  await page.locator('.board-focus').waitFor()
  await page.keyboard.press('Shift+f')
  await node('parallel').waitFor({ state: 'hidden' })
  await button('Увеличить').click()
  const onFocus = await camera()
  await node('route').focus()
  await page.keyboard.press('Enter')
  await active('Атмосфера')
  await page.locator('.react-flow__node.selected[data-id="anchor"]').waitFor()
  assert.equal(await page.getByText('Чужая доска').count(), 0)
  await page.keyboard.press('Shift+1')
  const onChild = await camera()
  await node('details').dblclick()
  await active('Проверка')
  const onFinish = await camera()
  const totalReads = reads.length
  await node('inside').dblclick()
  await page.locator('.react-flow__node.selected[data-id="test"]').waitFor()
  await page.keyboard.press('Shift+p')
  await page.locator('.react-flow__node.selected[data-id="inside"]').waitFor()
  assert.equal(await camera(), onFinish)
  assert.equal(reads.length, totalReads)
  await back.click()
  await active('Атмосфера')
  await page.locator('.react-flow__node.selected[data-id="details"]').waitFor()
  assert.equal(await camera(), onChild)
  await back.click()
  await active('Карта тем')
  await page.locator('.react-flow__node.selected.focus-root[data-id="route"]').waitFor()
  await page.locator('.direction-trigger[data-active="' + world + '"]').waitFor()
  assert.equal(await camera(), onFocus)
  await node('parallel').waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })
  assert.equal(await camera(), onDirection)
  await page.keyboard.press('Escape')
  await page.locator('.direction-trigger[data-active]').waitFor({ state: 'hidden' })
  assert.equal(await camera(), before)
  assert.equal((await read(map)).version, baseline)

  // Search -> Focus -> linked board -> Back must retain not only the active
  // branch, but the independent cameras of directions visited before the jump.
  async function direction(name) {
    const menu = page.locator('.direction-switcher')
    await button('Направления').click()
    await button(name, menu).click()
    await menu.waitFor({ state: 'hidden' })
  }
  await direction('Мир')
  await button('Увеличить').click()
  const rememberedWorld = await camera()
  await direction('3D')
  await button('Увеличить').click()
  await button('Увеличить').click()
  const rememberedArt = await camera()
  await direction('Мир')
  assert.equal(await camera(), rememberedWorld)
  await page.keyboard.press('ControlOrMeta+f')
  const find = page.locator('.board-find')
  await find.getByRole('textbox').fill('Атмосфера')
  await page.locator('.board-find-hit[data-id="route"]').waitFor()
  await page.keyboard.press('ControlOrMeta+Enter')
  await find.waitFor({ state: 'hidden' })
  await page.keyboard.press('f')
  await page.locator('.focus-root[data-id="route"]').waitFor()
  const afterSearchFocus = await camera()
  await node('route').focus()
  await page.keyboard.press('Enter')
  await active('Атмосфера')
  await back.click()
  await active('Карта тем')
  await page.locator('.focus-root.selected[data-id="route"]').waitFor()
  assert.equal(await camera(), afterSearchFocus)
  await page.keyboard.press('Escape')
  await page.locator('.board-focus').waitFor({ state: 'hidden' })
  await direction('3D')
  assert.equal(await camera(), rememberedArt)
  await page.keyboard.press('Escape')
  await page.locator('.direction-trigger[data-active]').waitFor({ state: 'hidden' })
  assert.equal(await camera(), before)
  assert.equal((await read(map)).version, baseline)

  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.keyboard.press('Shift+1')
  await checkLayout()
  await picture('phone')
  await button('Ссылка на доску').tap()
  await dialog.getByLabel('Найти доску').fill('#' + child)
  await dialog.getByRole('menuitem', { name: 'Атмосфера', exact: true }).tap()
  await button('К блоку', dialog).tap()
  await dialog.locator('.link-nodes').waitFor()
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok((await dialog.locator('.link-nodes button').first().boundingBox()).height >= 40)
  await picture('phone-picker')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await overview('phone-overview')
  await linkCard.locator('button').tap()
  await active('Атмосфера')
  await checkLayout()
  await back.tap()
  await active('Карта тем')
  await page.setViewportSize({ width: 1280, height: 840 })
  await page.keyboard.press('Shift+1')

  const renamed = await db.rpc('renameBoard', {
    id: child,
    version: (await read(child)).version,
    name: 'Сумерки',
    generation,
  })
  await refresh()
  await linkCard.getByText('Сумерки', { exact: true }).waitFor()
  beforeRead = async (id) => {
    assert.equal(id, child)
    await db.rpc('trashBoard', { id: child, version: renamed.version, generation })
  }
  await linkCard.locator('button').click()
  await dialog.getByText('Доска в корзине').first().waitFor()
  await dialog.getByText('Освещение · #' + child, { exact: true }).waitFor()
  await picture('restore')
  await button('Отмена', dialog).click()
  await linkCard.getByText('В корзине', { exact: true }).waitFor()
  await copyBoard('Копия с временно недоступной доской')
  await linkCard.locator('button').click()
  await dialog.getByText('Доска в корзине').first().waitFor()
  await button('Восстановить и открыть', dialog).click()
  await active('Сумерки')
  await page.locator('.react-flow__node.selected[data-id="anchor"]').waitFor()
  assert.ok((await db.rpc('state')).boards.some((b) => b.id === child && b.name === 'Сумерки'))
  // The target may be removed by a different editor while we are on it.
  // Even when another board in that folder survives, don't redirect to it.
  await db.rpc('trashBoard', { id: child, version: (await read(child)).version, generation })
  await refresh()
  const unavailable = page.locator('.loading-board')
  await unavailable.getByText('Доска в корзине', { exact: true }).waitFor()
  const reason = await unavailable.getByRole('status').boundingBox()
  const action = await button('Назад', unavailable).boundingBox()
  assert.ok(action.y - reason.y - reason.height < 90)
  await picture('unavailable')
  assert.equal(await node('test').count(), 0)
  await button('Назад', unavailable).click()
  await active('Карта тем')
  const trashed = (await db.rpc('state')).trashedBoards.find((b) => b.id === child)
  await db.rpc('restoreBoard', { id: child, version: trashed.version, generation })
  await refresh()
  await linkCard.getByText('Освещение', { exact: true }).waitFor()
  const current = await read(child)
  await save({
    ...current,
    scene: { nodes: current.scene.nodes.filter((n) => n.id !== 'anchor'), edges: [] },
  })
  await linkCard.dblclick()
  await dialog.getByText('Блок недоступен').first().waitFor()
  assert.equal(await page.locator('.board-chooser').textContent(), 'Карта тем')
  await button('Открыть доску', dialog).click()
  await active('Сумерки')
  assert.equal(await node('anchor').count(), 0)
  await back.click()
  await active('Карта тем')
  assert.equal((await read(map)).version, baseline)
  await copyBoard('Копия с отсутствующим блоком')

  // A stale editor must not follow the link before its draft is safe.
  hold = true
  const local = await read(map)
  local.scene.nodes[2].text = 'Из другого окна'
  await save(local)
  await node('parallel').dblclick()
  const editor = page.getByLabel('Текст на доске')
  await editor.fill('Локальные изменения')
  await editor.press('Escape')
  await linkCard.locator('button').click()
  await page.locator('.board-conflict').waitFor()
  await active('Карта тем')
  await page.getByText('Локальные изменения', { exact: true }).waitFor()
  assert.equal((await read(map)).scene.nodes[2].text, 'Из другого окна')
  // A purge while that draft is open cannot resurrect the deleted target.
  await db.rpc('trashBoard', { id: child, version: (await read(child)).version, generation })
  const removed = (await db.rpc('state')).trashedBoards.find((b) => b.id === child)
  await db.rpc('purgeBoard', { id: child, version: removed.version, generation })
  hold = false
  await refresh()
  await linkCard.getByText('Доска не найдена', { exact: true }).waitFor()
  await button('Сохранить копию').click()
  await dialog.getByLabel('Название доски').fill('Черновик без удалённой доски')
  await button('Сохранить', dialog).click()
  await dialog
    .getByRole('alert')
    .getByText(/Копия сохранит подписи/)
    .waitFor()
  assert.ok(await dialog.getByRole('alert').evaluate((el) => document.activeElement === el))
  await picture('copy-warning')
  assert.equal(
    (await db.rpc('state')).boards.some((b) => b.name === 'Черновик без удалённой доски'),
    false
  )
  await button('Сохранить', dialog).click()
  await active('Черновик без удалённой доски')
  const saved = (await db.rpc('state')).boards.find((b) => b.name === 'Черновик без удалённой доски')
  const recovered = (await read(saved.id)).scene
  assert.equal(recovered.nodes[1].link, undefined)
  assert.equal(recovered.nodes[2].text, 'Локальные изменения')
  assert.deepEqual(recovered.edges, source.scene.edges)
  assert.deepEqual(recovered.pins, source.scene.pins)

  // Simulate a folder pull with different content under the same numeric
  // IDs while a Back read is outstanding. No old visit should survive it.
  await button('Выбрать доску · Черновик без удалённой доски').click()
  await menu('Проверка').click()
  await active('Проверка')
  await node('loop').dblclick()
  await active('Карта тем')
  const preference = 'polka.board.' + lib.identity + '.0'
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), preference), String(map))
  const startRead = reads.length
  beforeRead = async (id) => {
    assert.equal(id, finish)
    const snapshot = await db.rpc('state')
    replacement = {
      ...snapshot,
      rev: snapshot.rev + 1,
      generation: 'replaced',
      boards: snapshot.boards.map((board) => ({ ...board, name: 'Чужой снимок ' + board.id })),
    }
    await refresh()
    await page.waitForFunction((k) => !localStorage.getItem(k), preference)
  }
  await back.click()
  await page.waitForFunction((k) => !localStorage.getItem(k), preference)
  await page.locator('.work-area .board-frame').waitFor({ state: 'detached' })
  assert.deepEqual(reads.slice(startRead), [finish])
  assert.deepEqual(errors, [])
  console.log(
    'BOARD LINKS PASS · picker, anchors, undo/redo, guarded navigation, remapped Back, direction and focus, overview, phone, recovery, purge, conflict and generation switch'
  )
} finally {
  await browser?.close()
  await db.stop()
}
