import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fills, pens } from '../src/board/scene.ts'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

// Older versions allowed mixed selections to put light fills on text and dark ink on notes.
const db = await start(await fresh())
let browser
try {
  const { ids } = await db.rpc('add', { items: [{ body: 'Материал' }] })
  const { id } = await db.rpc('saveBoard', {
    name: 'Палитра',
    scene: {
      nodes: [
        { id: 'a', kind: 'note', x: 0, y: 0, w: 190, h: 130, text: 'Заметка', tone: 'ink' },
        { id: 'b', kind: 'text', x: 440, y: 0, w: 180, h: 130, text: 'Заголовок', tone: 'yellow' },
        {
          id: 'c',
          kind: 'ink',
          x: 20,
          y: 180,
          w: 190,
          h: 44,
          weight: 12,
          tone: 'rose',
          points: [
            [5, 20],
            [60, 20],
            [105, 20],
            [150, 20],
            [180, 20],
          ],
        },
        { id: 'd', kind: 'card', x: 450, y: 200, w: 200, h: 160, item: ids[0] },
      ],
      edges: [{ id: 'link', from: 'a', to: 'b', tone: 'mint', start: 'r', end: 'l' }],
    },
  })
  const read = () => db.rpc('board', { id })
  const initial = await read()
  const after = async (version) => {
    for (let i = 0; i < 80; i++) {
      const file = await read()
      if (file.version > version) return file
      await wait(75)
    }
    throw Error('Board change was not saved')
  }
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(7500)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const scheme = async (colorScheme) => {
    await page.emulateMedia({ colorScheme })
    await page.waitForFunction(
      (dark) => document.documentElement.classList.contains('dark') === dark,
      colorScheme === 'dark'
    )
  }
  const color = (selector, property = 'backgroundColor') =>
    page
      .locator(selector)
      .first()
      .evaluate((el, key) => getComputedStyle(el)[key], property)
  const ink = () => color('.node-ink .ink path', 'fill')
  const swatch = () => color('.palette button[aria-pressed=true]')
  const checkContrast = async () => {
    const ratios = await page.locator('.board-frame').evaluate(
      (frame, { fills, pens }) => {
        const css = getComputedStyle(frame)
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
        const luminance = (key) => {
          ctx.fillStyle = css.getPropertyValue('--' + key).trim()
          ctx.fillRect(0, 0, 1, 1)
          const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (channel) => {
            const v = channel / 255
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
          })
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const ratio = (a, b) => {
          const x = luminance(a),
            y = luminance(b)
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
        }
        return [
          ['connectors', ratio('board-wire', 'canvas'), 3],
          ...pens.map((tone) => [tone, ratio('paint-' + tone, 'canvas'), 4.5]),
          ...fills.map((tone) => [
            tone,
            ratio('paint-' + tone, tone === 'paper' ? 'foreground' : 'board-label'),
            4.5,
          ]),
        ]
      },
      { fills, pens }
    )
    for (const [label, value, minimum] of ratios) assert.ok(value >= minimum, label + ' contrast ' + value)
  }
  const checkPicture = async () => {
    await checkContrast()
    const palette = {
      canvas: await color('.board-frame'),
      paper: await color('.node-note .board-block'),
      title: await color('.node-text .board-block', 'color'),
      ink: await ink(),
      wire: await color('.react-flow__edge-path', 'stroke'),
      card: await color('.node-card .board-block'),
    }
    assert.equal(await color('.arrowclosed', 'fill'), palette.wire)
    await button('Действия с доской').click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Сохранить в PNG', exact: true }).click()
    const png = await readFile(await (await download).path())
    // Decode the actual download. Solid colors have many interior pixels regardless of font rendering.
    const missing = await page.evaluate(
      async ({ data, palette }) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data
        const counts = new Map()
        for (let i = 0; i < pixels.length; i += 4) {
          const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]
          counts.set(key, (counts.get(key) || 0) + 1)
        }
        return Object.entries(palette).filter(([, css]) => {
          const [r, g, b] = css.match(/\d+/g).map(Number)
          return (counts.get((r << 16) | (g << 8) | b) || 0) < 10
        })
      },
      { data: png.toString('base64'), palette }
    )
    assert.deepEqual(missing, [], 'Missing board colors in the exported PNG')
    return palette
  }

  await page.goto(db.url)
  await button('Доска').click()
  await page.locator('.node-note [data-tone=paper]').waitFor()
  await page.locator('.node-text [data-tone=orange]').waitFor()
  await page.locator('.node-ink [data-tone=red]').waitFor()
  const light = await checkPicture()
  await button('Карандаш').click()
  await button('Коралловый').click()
  const path = await page.locator('.paint-layer path').elementHandle()
  const preview = () => path.evaluate((el) => getComputedStyle(el).fill)
  assert.equal(await preview(), light.ink)
  assert.equal(await swatch(), light.ink)
  await scheme('dark')
  assert.equal(await preview(), await ink())
  assert.equal(await swatch(), await ink())
  await button('Указатель').click()
  const dark = await checkPicture()
  for (const key of Object.keys(light)) assert.notEqual(dark[key], light[key], key)

  // Change theme while a new sticky note is being sized, then cancel without saving it.
  await button('Стикер').click()
  await button('Мята').click()
  const layer = await page.locator('.paint-layer').boundingBox()
  const x = layer.x + layer.width * 0.6,
    y = layer.y + layer.height * 0.6
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 95, y + 55, { steps: 4 })
  const shape = () => color('.paint-layer rect', 'fill')
  const darkFill = await shape()
  assert.equal(darkFill, await swatch())
  await scheme('light')
  assert.notEqual(await shape(), darkFill)
  assert.equal(await shape(), await swatch())
  await page.keyboard.press('Escape')
  await page.locator('.paint-layer').waitFor({ state: 'detached' })
  await page.mouse.up()
  assert.deepEqual(await read(), initial, 'Changing the theme or exporting must not edit a saved board')

  await page.keyboard.press('ControlOrMeta+a')
  await button('Фиолетовый').click()
  const updated = await after(initial.version)
  const [note, title, stroke, card] = updated.scene.nodes
  assert.deepEqual(
    [note.tone, title.tone, stroke.tone, updated.scene.edges[0].tone],
    ['lilac', 'violet', 'violet', 'violet']
  )
  assert.deepEqual(card, initial.scene.nodes[3])
  await button('Отменить действие').click()
  assert.deepEqual((await after(updated.version)).scene, initial.scene)
  assert.deepEqual(errors, [])
  console.log('BOARD THEME PASS · live colors, legacy tones, both PNG palettes, mixed selection and undo')
} finally {
  await browser?.close()
  await db.stop()
}
