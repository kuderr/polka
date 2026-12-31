import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const [square, portrait] = await page.evaluate(() =>
    [300, 150].map((width) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = 300
      const ctx = canvas.getContext('2d')
      ctx.translate(width / 2, 150)
      ctx.scale(width / 300, 1)
      for (let k = 0; k < 8; k++) {
        ctx.rotate(Math.PI / 4)
        ctx.beginPath()
        ctx.ellipse(0, -85, 22, 53, 0, 0, Math.PI * 2)
        ctx.fillStyle = k % 2 ? '#0da6a4' : '#f49745'
        ctx.fill()
      }
      return canvas.toDataURL()
    })
  )
  async function upload(name, data) {
    const response = await fetch(db.base + '/api/file?name=' + name + '&folder=0&plan=0&cover=0', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(data.split(',')[1], 'base64'),
    })
    assert.ok(response.ok)
    return (await response.json()).ids[0]
  }
  const flower = await upload('flower.png', square)
  const titled = await upload('portrait.png', portrait)
  await db.rpc('edit', { id: titled, title: 'Портрет' })
  const { ids } = await db.rpc('add', { items: [{ title: 'Карточка', body: 'Текст', screenshot: square }] })
  const nodes = [
    { id: 'a', kind: 'card', item: flower, x: 0, y: 0, w: 300, h: 300, done: true },
    { id: 'b', kind: 'card', item: titled, x: 370, y: 0, w: 290, h: 300 },
    { id: 'c', kind: 'card', item: ids[0], x: 720, y: 0, w: 200, h: 190 },
    { id: 'note', kind: 'note', text: 'Заметка', tone: 'rose', x: 720, y: 230, w: 200, h: 90 },
  ]
  const edges = [{ id: 'line', from: 'c', to: 'note', start: 'b', end: 't', tone: 'green' }]
  const { id } = await db.rpc('saveBoard', { name: 'Фон картинок', scene: { nodes, edges } })
  const read = async (board = id) => (await db.rpc('board', { id: board })).scene
  const original = await read()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const radio = (name) => page.getByRole('menuitemradio', { name, exact: true })
  const card = (name) => page.locator('.node-card[data-id="' + name + '"]')
  const saved = () => page.locator('.board-frame:not([data-unsaved])').waitFor()
  const key = (stroke) => page.keyboard.press(stroke)
  const ready = () =>
    page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.node-card .preview img')]
      return images.length === 3 && images.every((image) => image.naturalWidth > 0)
    })
  async function choose(color, selected, context = false) {
    if (context) await menu('Фон').click()
    else await button('Фон').click()
    await radio('Прозрачный').waitFor()
    assert.deepEqual(
      await page.getByRole('menuitemradio', { checked: true }).allTextContents(),
      selected ? [selected] : []
    )
    await radio(color).click()
    await radio(color).waitFor({ state: 'hidden' })
  }
  // Sample the rendered center and the spare space in a legacy portrait
  // frame. A CSS change on the card or its caption must not paint that space.
  async function pixels(name) {
    const png = await card(name).screenshot({ animations: 'disabled' })
    return page.evaluate(async (data) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return [0.5, 0.1].map((x) =>
        [...ctx.getImageData(image.width * x, image.height * 0.45, 1, 1).data].slice(0, 3)
      )
    }, png.toString('base64'))
  }
  const white = [255, 255, 255]
  const black = [0, 0, 0]
  await page.goto(db.url)
  await button('Доска').click()
  await ready()
  await card('a').click()
  assert.equal(await card('a').locator('.live-caption').count(), 0)
  const before = (await pixels('a'))[0]
  assert.notDeepEqual(before, white)
  assert.notDeepEqual(before, black)
  await choose('Белый', 'Прозрачный')
  assert.deepEqual((await pixels('a'))[0], white)
  await choose('Белый', 'Белый')
  await key('ControlOrMeta+z')
  assert.deepEqual((await pixels('a'))[0], before)
  await key('ControlOrMeta+Shift+z')
  assert.deepEqual((await pixels('a'))[0], white)
  await card('b').click({ button: 'right' })
  await choose('Чёрный', 'Прозрачный', true)
  const [center, margin] = await pixels('b')
  assert.deepEqual(center, black)
  assert.notDeepEqual(margin, black)
  assert.equal(await card('b').locator('.live-caption').innerText(), 'Портрет')
  await saved()
  const twoColors = await read()
  assert.deepEqual(
    twoColors.nodes.map((n) => n.tone || ''),
    ['paper', 'ink', '', 'rose']
  )
  assert.deepEqual(twoColors.nodes.slice(2), original.nodes.slice(2))
  assert.deepEqual(twoColors.edges, original.edges)
  assert.equal(twoColors.nodes[0].done, true)
  await page.reload()
  await ready()
  assert.deepEqual((await pixels('a'))[0], white)
  assert.deepEqual((await pixels('b'))[0], black)

  await card('c').click({ button: 'right' })
  await menu('Открыть карточку').waitFor()
  assert.equal(await menu('Фон').count(), 0)
  await key('Escape')
  await menu('Открыть карточку').waitFor({ state: 'hidden' })
  assert.equal(await button('Фон').count(), 0)
  await key('ControlOrMeta+a')
  await choose('Белый', null)
  assert.deepEqual((await pixels('b'))[0], white)
  await key('ControlOrMeta+z')
  await saved()
  assert.deepEqual(await read(), twoColors)
  await button('Действия с доской').click()
  await menu('Создать копию').click()
  await page.getByRole('textbox', { name: 'Название доски' }).fill('Копия')
  await button('Сохранить').click()
  await page.locator('.board-chooser').filter({ hasText: 'Копия' }).waitFor()
  await ready()
  const copy = (await db.rpc('state')).boards.find((b) => b.name === 'Копия')
  assert.deepEqual(await read(copy.id), twoColors)
  await key('ControlOrMeta+a')
  await choose('Прозрачный', null)
  await saved()
  assert.deepEqual(await read(copy.id), original)
  assert.deepEqual(await read(), twoColors)
  assert.deepEqual(errors, [])
  console.log('BOARD BACKGROUND PASS · PNG, caption, context, mixed selection, history, reload, copy')
} finally {
  await browser?.close()
  await db.stop()
}
