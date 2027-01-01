import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

const db = await start(await fresh())
const preview = process.env.POLKA_BOARD_PREVIEW
let browser
try {
  await db.rpc('previews', { done: false })
  const lib = await db.rpc('state')
  const generation = lib.generation ?? lib.identity
  const tag = async (name, color) => (await db.rpc('createTag', { generation, name, color })).id
  const world = await tag('Мир', '#136b55')
  const three = await tag('3D', '#8844be')
  const xr = await tag('XR', '#365cbf')
  const { ids } = await db.rpc('add', {
    generation,
    items: [
      { title: 'Ландшафт', body: 'Создай рельеф. Проверь масштаб по фигуре человека.' },
      { title: 'Свет и туман', body: 'Сравни две сцены с тёплым и холодным светом.' },
      { title: 'Материалы', body: 'Настрой цвет и шероховатость поверхности.' },
      { title: 'Вне карты', body: 'Остаётся на полке.' },
    ],
  })
  const setTags = (id, tag_ids) => db.rpc('setMaterialTags', { generation, ids: [id], tag_ids, mode: 'add' })
  await setTags(ids[0], [world])
  await setTags(ids[1], [world, three])
  await setTags(ids[2], [three])
  await setTags(ids[3], [world])
  const card = (id, item, x, y) => ({ id, item, x, y, w: 224, h: 170, kind: 'card' })
  const nodes = [
    { id: 'h', kind: 'rect', x: 0, y: 168, w: 175, h: 86, text: 'Первая сцена', tone: 'paper', common: true },
    card('a', ids[0], 250, 0),
    card('b', ids[1], 580, 130),
    card('c', ids[2], 250, 270),
    {
      id: 'x',
      kind: 'note',
      x: 910,
      y: 140,
      w: 190,
      h: 130,
      text: 'Проверь баланс света и тени',
      tone: 'yellow',
    },
  ]
  const labels = { ha: 'Рельеф', hc: 'Объект', ab: 'Освети', cb: 'Сравни', bx: 'Проверь' }
  const wire = (id, tone = 'ink') => ({
    id,
    tone,
    from: id[0],
    to: id[1],
    text: labels[id],
    start: 'r',
    end: 'l',
  })
  const edges = [wire('ha'), wire('hc'), wire('ab', 'green'), wire('cb', 'orange'), wire('bx')]
  const pins = [{ tag: world }, { tag: three, color: '#c0592c' }]
  const board = await db.rpc('saveBoard', {
    generation,
    board_format: 4,
    scope: 0,
    name: 'Карта тем',
    scene: { nodes, edges, pins },
  })
  const read = async () => (await db.rpc('board', { generation, id: board.id })).scene
  const baseline = await read()
  const pairs = async () => (await db.rpc('state')).itemTags
  async function persisted(check) {
    for (let i = 0; i < 80; i++) {
      const current = await read()
      if (check(current)) return current
      await wait(70)
    }
    const current = await read()
    assert.ok(check(current), 'Expected a saved board edit')
    return current
  }

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    hasTouch: true,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(7500)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const assignmentsSent = []
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/rpc')) return
    const body = request.postDataJSON()
    if (body.op === 'addMaterialTagGroups' || body.op === 'setMaterialTags') assignmentsSent.push(body)
  })
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const dialog = (name) => page.getByRole('dialog', { name, exact: true })
  const menu = page.locator('.direction-switcher')
  const trigger = page.locator('.direction-trigger')
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const badge = (id, name) => button('Перейти к направлению «' + name + '»', node(id))
  const camera = () => page.locator('.react-flow__viewport').evaluate((element) => element.style.transform)
  const shot = async (name) => {
    if (preview)
      await page.screenshot({
        path: path.join(preview, 'directions-' + name + '.png'),
        animations: 'disabled',
      })
  }
  async function choose(name) {
    await trigger.click()
    await button(name, menu).click()
    await menu.waitFor({ state: 'hidden' })
  }
  function visible(ids) {
    return page.waitForFunction((ids) => {
      const shown = [...document.querySelectorAll('.react-flow__node')].filter(
        (el) =>
          el.getClientRects().length &&
          !el.classList.contains('outside-focus') &&
          getComputedStyle(el).visibility !== 'hidden'
      )
      return (
        shown
          .map((n) => n.dataset.id)
          .sort()
          .join('') === ids
      )
    }, ids)
  }
  async function fit(locator) {
    const rect = await locator.boundingBox()
    const { width, height } = page.viewportSize()
    assert.ok(
      rect &&
        rect.x >= -1 &&
        rect.y >= -1 &&
        rect.x + rect.width <= width + 1 &&
        rect.y + rect.height <= height + 1,
      JSON.stringify(rect)
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }

  await page.goto(db.url)
  await button('Доска').click()
  await visible('abchx')
  await badge('b', 'Мир').waitFor()
  await badge('b', '3D').waitFor()
  assert.equal(await page.locator('.node-card').count(), 3)
  await page.locator('.board-view-trigger').click()
  await page.getByRole('switch', { name: 'Показывать прогресс' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.board-view-trigger:focus').waitFor()
  const before = await camera()
  await trigger.focus()
  await page.keyboard.press('Enter')
  await menu.waitFor()
  assert.equal(await button('Вся карта', menu).locator('.direction-count').innerText(), '0 / 3')
  assert.equal(await button('Мир', menu).locator('.direction-count').innerText(), '0 / 2')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await menu.waitFor({ state: 'hidden' })
  await visible('abhx')
  assert.equal(await node('c').getAttribute('inert'), '')
  assert.ok(
    await page
      .locator('.wire-text[data-wire=cb]')
      .evaluate((el) => getComputedStyle(el).pointerEvents === 'none')
  )
  await node('b').click()
  await page.keyboard.press('f')
  await visible('abx')
  await page.keyboard.press('Shift+f')
  assert.equal(await node('c').isVisible(), false)
  await page.keyboard.press('Escape')
  await visible('abhx')
  const mark = node('b').locator('.board-progress')
  await mark.click()
  await persisted((scene) => scene.nodes.find((n) => n.id === 'b').done)
  const atShared = await camera()
  await badge('b', '3D').click()
  await visible('bchx')
  assert.equal(await camera(), atShared)
  assert.equal(await mark.getAttribute('aria-pressed'), 'true')
  await button('Вместить доску').click()
  await trigger.click()
  await menu.waitFor()
  for (const [name, text] of [
    ['Вся карта', '1 / 3'],
    ['Мир', '1 / 2'],
    ['3D', '1 / 2'],
  ])
    assert.equal(await button(name, menu).locator('.direction-count').innerText(), text)
  await fit(menu)
  await shot('desktop')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await page.locator('.direction-trigger:focus').waitFor()
  await visible('bchx')
  await page.keyboard.press('Escape')
  await visible('abchx')
  assert.equal(await camera(), before)
  assert.deepEqual((await read()).pins, pins)
  await shot('overview')

  // The download is the full scene. The legend contains both the inherited
  // color and the board-specific override, independent of the active view.
  await choose('Мир')
  await visible('abhx')
  // Graph commands operate on the full document. Editing and changing pins
  // while a branch is hidden must preserve its geometry, wires and progress.
  await node('x').dblclick()
  const editor = page.locator('.board-editor')
  const updated = 'Проверь, читаются ли детали в тени.'
  await editor.fill(updated)
  await editor.press('Escape')
  const edited = await persisted((s) => s.nodes.find((n) => n.id === 'x').text === updated)
  assert.deepEqual(
    edited.nodes.find((n) => n.id === 'c'),
    baseline.nodes.find((n) => n.id === 'c')
  )
  assert.deepEqual(edited.edges, baseline.edges)
  assert.deepEqual(edited.pins, pins)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  const removed = await persisted((s) => s.nodes.length === 1)
  assert.equal(removed.nodes[0].id, 'c')
  assert.deepEqual(removed.pins, pins)
  await page.keyboard.press('ControlOrMeta+z')
  await visible('abhx')
  assert.deepEqual(await persisted((s) => s.nodes.length === 5), edited)
  await choose('Настроить направления')
  const manage = dialog('Настроить направления')
  await button('Снять закрепление · Мир', manage).click()
  await button('Сохранить', manage).click()
  await visible('abchx')
  const afterUnpin = await persisted((s) => s.pins?.length === 1)
  assert.deepEqual(afterUnpin.nodes, edited.nodes)
  assert.deepEqual(afterUnpin.edges, edited.edges)
  await button('Отменить действие').click()
  assert.deepEqual(await persisted((s) => s.pins?.length === 2), edited)
  await choose('Мир')
  await visible('abhx')
  await button('Действия с доской').click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Сохранить в PNG', exact: true }).click()
  const png = await readFile(await (await download).path())
  if (preview) await writeFile(path.join(preview, 'directions-export.png'), png)
  assert.ok(
    await page.evaluate(async (data) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = 150
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, 150).data
      const colors = new Set()
      for (let i = 0; i < pixels.length; i += 4)
        colors.add((pixels[i] << 16) + (pixels[i + 1] << 8) + pixels[i + 2])
      return colors.has(0x136b55) && colors.has(0xc0592c)
    }, png.toString('base64'))
  )
  await page.keyboard.press('Escape')
  await visible('abchx')

  // Add a pin with the keyboard. Changing order and color is a single undo step.
  await choose('Закрепить тег')
  const picker = dialog('Закрепить тег')
  const query = picker.getByRole('textbox')
  await query.fill('xr')
  await query.press('ArrowDown')
  await page.keyboard.press('Enter')
  await button('Закрепить · 1', picker).click()
  await picker.waitFor({ state: 'hidden' })
  await persisted((s) => s.pins?.length === 3)
  await choose('Настроить направления')
  await button('Выше · XR', manage).click()
  await manage.getByLabel('Цвет направления · XR', { exact: true }).fill('#0077bb')
  await button('Сохранить', manage).click()
  await manage.waitFor({ state: 'hidden' })
  await persisted((s) => s.pins?.[1].tag === xr && s.pins[1].color === '#0077bb')
  await button('Отменить действие').click()
  await persisted((s) => s.pins?.[2].tag === xr && !s.pins[2].color)
  await button('Повторить действие').click()
  await persisted((s) => s.pins?.[1].tag === xr)
  const original = await pairs()
  await node('a').click()
  await button('Назначить направления', page.locator('.board-options')).click()
  const assignments = dialog('Назначить направления')
  await assignments.getByRole('checkbox', { name: 'XR' }).click()
  await button('Применить', assignments).click()
  await persisted((s) => s.nodes.find((n) => n.id === 'a').tagIds?.includes(xr))
  await choose('XR')
  await visible('ah')
  await page.keyboard.press('Escape')
  await visible('abchx')
  await choose('Настроить направления')
  await button('Снять закрепление · XR', manage).click()
  await button('Сохранить', manage).click()
  const unpinned = await persisted((s) => s.pins?.length === 2)
  assert.ok(unpinned.nodes.find((n) => n.id === 'a').tagIds.includes(xr))
  assert.deepEqual(await pairs(), original)
  await button('Отменить действие').click()
  await button('Отменить действие').click()
  await persisted((s) => s.pins?.length === 3 && !s.nodes.find((n) => n.id === 'a').tagIds?.length)

  // A common entry is visible in every branch, including an otherwise empty
  // one. Resetting to automatic membership brings back the material's tags.
  await node('a').click()
  await button('Назначить направления', page.locator('.board-options')).click()
  await assignments.getByRole('checkbox', { name: 'Общий вход' }).click()
  await button('Применить', assignments).click()
  await persisted((s) => s.nodes.find((n) => n.id === 'a').common)
  await button('Общий вход', node('a')).click()
  await button('XR', menu).click()
  await menu.waitFor({ state: 'hidden' })
  await node('a').locator('.direction-badges button:focus').waitFor()
  await visible('ah')
  await page.keyboard.press('Escape')
  await visible('abchx')
  await node('a').click()
  await button('Назначить направления', page.locator('.board-options')).click()
  await assignments.getByRole('checkbox', { name: 'Автоматически' }).click()
  await button('Применить', assignments).click()
  const automatic = await persisted((s) => !s.nodes.find((n) => n.id === 'a').common)
  assert.deepEqual(
    automatic.nodes.find((n) => n.id === 'a'),
    baseline.nodes.find((n) => n.id === 'a')
  )
  await badge('a', 'Мир').waitFor()
  assert.deepEqual(await pairs(), original)

  // Assign an explicit wire between differently tagged cards without
  // editing their global tags. Only its endpoints and common entry follow.
  await page.locator('.wire-text[data-wire=ab]').click()
  await button('Назначить направления', page.locator('.board-options')).click()
  await assignments.getByRole('checkbox', { name: 'XR' }).click()
  await button('Применить', assignments).click()
  await persisted((s) => s.edges.find((e) => e.id === 'ab').tagIds?.includes(xr))
  await choose('XR')
  await visible('abh')
  assert.deepEqual(await page.locator('.wire-text:not(.outside-focus)').allTextContents(), ['Освети'])
  await page.keyboard.press('Escape')
  await visible('abchx')
  await button('Отменить действие').click()
  await persisted((s) => !s.edges.find((e) => e.id === 'ab').tagIds?.length)
  assert.deepEqual(await pairs(), original)

  // Converting once only affects board pins and connectors. Explicit opt-in
  // requires a second confirmation and doesn't duplicate an existing mapping.
  const convert = 'Создать направления по цветам'
  const colors = dialog(convert)
  const green = colors.getByRole('checkbox', { name: 'Зелёный', exact: true })
  await choose(convert)
  await green.click()
  assert.equal(await colors.locator('.direction-color-row').count(), 2)
  assert.equal(await colors.locator('summary').first().innerText(), 'Общие карточки · 1')
  await colors.locator('summary').first().click()
  await shot('colors')
  await button('Применить к доске', colors).click()
  await colors.waitFor({ state: 'hidden' })
  const local = await persisted((s) => s.pins?.length === 4)
  const greenId = local.pins[3].tag
  assert.deepEqual(local.edges.find((e) => e.id === 'ab').tagIds, [greenId])
  assert.deepEqual(await pairs(), original)
  await choose(convert)
  await green.click()
  assert.ok(await button('Применить к доске', colors).isDisabled())
  await colors.getByRole('checkbox', { name: /во всей библиотеке/ }).click()
  await button('Проверить изменения', colors).click()
  await button('Добавить теги', colors).waitFor()
  assert.deepEqual(await pairs(), original)
  await button('Назад', colors).click()
  await button('Отмена', colors).click()
  await colors.waitFor({ state: 'hidden' })
  assert.deepEqual(await read(), local)
  assert.deepEqual(await pairs(), original)
  assert.deepEqual(assignmentsSent, [])

  // Both colors share one material. Send only the exact affected pairs
  // in one write bound to the generation and newly saved board version.
  await choose(convert)
  await green.click()
  await colors.getByRole('checkbox', { name: 'Оранжевый', exact: true }).click()
  await colors.getByRole('checkbox', { name: /во всей библиотеке/ }).click()
  await button('Проверить изменения', colors).click()
  assert.equal(await colors.locator('.direction-impact .direction-edit').count(), 2)
  await shot('confirm')
  await button('Добавить теги', colors).click()
  await colors.waitFor({ state: 'hidden' })
  const converted = await db.rpc('board', { generation, id: board.id })
  assert.equal(converted.scene.pins.length, 5)
  const orangeId = converted.scene.pins[4].tag
  assert.deepEqual(assignmentsSent, [
    {
      op: 'addMaterialTagGroups',
      id: board.id,
      version: converted.version,
      generation,
      groups: [
        { tag_id: greenId, ids: [ids[0], ids[1]] },
        { tag_id: orangeId, ids: [ids[2], ids[1]] },
      ],
    },
  ])
  const members = async (target) =>
    (await pairs())
      .filter(([, tag]) => tag === target)
      .map(([id]) => id)
      .sort()
  assert.deepEqual(await members(greenId), [ids[0], ids[1]].sort())
  assert.deepEqual(await members(orangeId), [ids[2], ids[1]].sort())
  await page.reload()
  await visible('abchx')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  await trigger.tap()
  await fit(menu)
  await button('3D', menu).tap()
  await visible('bchx')
  await shot('mobile-map')
  await node('b').tap()
  await button('Фокус', page.locator('.board-options')).tap()
  await button('Выбранное', page.locator('.board-focus')).tap()
  await visible('b')
  const phoneAnchor = await camera()
  await badge('b', 'Мир').tap()
  await visible('abhx')
  assert.equal(await camera(), phoneAnchor)
  const touchTarget = await badge('b', '3D').boundingBox()
  assert.ok(touchTarget && touchTarget.width >= 24 && touchTarget.height >= 24)
  await shot('mobile-lesson')
  await button('Все направления блока', node('b')).tap()
  await button('Оранжевый', menu).waitFor()
  await page.keyboard.press('Escape')
  await node('b').locator('.direction-more:focus').waitFor()
  await visible('abhx')
  await badge('b', '3D').tap()
  await visible('bchx')
  await trigger.tap()
  await fit(menu)
  await shot('mobile')
  await button('Настроить направления', menu).tap()
  await fit(manage)
  await page.keyboard.press('Escape')
  await manage.waitFor({ state: 'hidden' })
  await page.locator('.direction-trigger:focus').waitFor()
  await visible('bchx')
  await page.keyboard.press('Escape')
  await visible('abchx')
  assert.deepEqual(errors, [])
  console.log(
    'BOARD DIRECTIONS PASS · pins, projection, shared camera and marks, color preview, assignments, PNG, undo, reload and touch'
  )
} finally {
  await browser?.close()
  await db.stop()
}
