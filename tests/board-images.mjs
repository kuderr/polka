import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'
import { bounds } from '../src/board/scene.ts'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 980 },
  })
  page.setDefaultTimeout(8000)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const surface = page.locator('.work-area')
  const cards = page.locator('.node-card')
  const node = (n) => page.locator('.node-card[data-id="' + n.id + '"]')
  const ready = (count) =>
    page.waitForFunction((n) => {
      const images = [...document.querySelectorAll('.node-card .preview img')]
      return (
        images.length === n && images.every((im) => im.naturalWidth && im.getBoundingClientRect().height > 0)
      )
    }, count)
  async function openSavedBoard(name, count) {
    await page.reload()
    await page.locator('.board-chooser').click()
    await menu(name).click()
    // The chooser switches boards after closing. The preceding board can have
    // the same three decoded images, so wait for the new workspace first.
    await button('Выбрать доску · ' + name).waitFor()
    await ready(count)
  }
  const palette = ['#e33125', '#04ad62', '#1d50de', '#fecc31']
  // Four distinct edges and a transparent center make cropping, distortion
  // and a matte behind the image observable in the exported pixels.
  const [portrait, landscape, square, tall, wide] = await page.evaluate(
    (colors) =>
      [
        [180, 320],
        [320, 180],
        [240, 240],
        [120, 300],
        [360, 120],
      ].map(([w, h]) => {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = colors[0]
        ctx.fillRect(0, 0, w, h * 0.12)
        ctx.fillStyle = colors[1]
        ctx.fillRect(w * 0.88, 0, w * 0.12, h)
        ctx.fillStyle = colors[2]
        ctx.fillRect(0, h * 0.88, w, h * 0.12)
        ctx.fillStyle = colors[3]
        ctx.fillRect(0, 0, w * 0.12, h)
        return canvas.toDataURL()
      }),
    palette
  )
  const {
    ids: [note, link],
  } = await db.rpc('add', {
    items: [
      { title: 'Вертикаль', body: 'Проба', screenshot: tall },
      { title: 'Панорама', url: 'https://example.net/panorama', screenshot: wide },
    ],
  })
  async function upload(name, data) {
    const response = await fetch(db.base + '/api/file?name=' + name + '&folder=0&plan=0&cover=0', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(data.split(',')[1], 'base64'),
    })
    assert.ok(response.ok)
    return (await response.json()).ids[0]
  }
  const titled = await upload('square.png', square)
  await db.rpc('edit', { id: titled, title: 'Маяк', body: 'Тёплый свет' })
  await page.goto(db.url)
  await button('Доска').click()
  await surface.waitFor()
  // Synthetic transfers exercise the application handlers without reading or
  // changing either the operating system clipboard or a real file.
  async function send(name, data, at) {
    await surface.evaluate(
      (el, { name, data, at }) => {
        const bytes = Uint8Array.from(atob(data.split(',')[1]), (c) => c.charCodeAt(0))
        const transfer = new DataTransfer()
        transfer.items.add(new File([bytes], name, { type: 'image/png' }))
        const event = at
          ? new DragEvent('drop', {
              bubbles: true,
              cancelable: true,
              dataTransfer: transfer,
              clientX: at.x,
              clientY: at.y,
            })
          : new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
        if (!at && !event.clipboardData?.files.length)
          Object.defineProperty(event, 'clipboardData', { value: transfer })
        if (el.dispatchEvent(event)) throw Error('Unhandled board transfer')
      },
      { name, data, at }
    )
  }
  async function saved(test) {
    const until = Date.now() + 8000
    do {
      const { boards } = await db.rpc('state')
      if (boards.length) {
        const { scene } = await db.rpc('board', { id: boards[0].id })
        if (test(scene.nodes)) return scene.nodes
      }
      await wait(60)
    } while (Date.now() < until)
    throw Error('Missing saved board change ' + test)
  }
  const area = await surface.boundingBox()
  const at = { x: Math.round(area.x + area.width * 0.74), y: Math.round(area.y + area.height * 0.44) }
  // Start a paste on an unsaved board. The drop finishes first and assigns
  // the board its permanent ID while the pasted image is still uploading.
  const slow = '**/api/file?name=clipboard.png*'
  let release, first
  const paused = new Promise((resolve) => {
    release = resolve
  })
  await page.route(slow, async (route) => {
    await paused
    await route.continue()
  })
  try {
    const request = page.waitForRequest(slow)
    await send('clipboard.png', landscape)
    await request
    await send('portrait.png', portrait, at)
    await ready(1)
    first = (await saved((nodes) => nodes.length === 1))[0]
    await page.locator('.board-frame:not([data-unsaved])').waitFor()
    const box = await node(first).boundingBox()
    assert.ok(Math.abs(box.x + box.width / 2 - at.x) < 2 && Math.abs(box.y + box.height / 2 - at.y) < 2)
    assert.equal(await cards.locator('.live-caption, .live-open').count(), 0)
    assert.equal(await cards.locator('.live-card').innerText(), '')
    assert.equal(await cards.locator('.board-block').evaluate((el) => getComputedStyle(el).boxShadow), 'none')
    assert.equal(
      await cards.locator('.preview').evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgba(0, 0, 0, 0)'
    )
  } finally {
    release()
  }
  await ready(2)
  const second = (await saved((nodes) => nodes.length === 2)).find((n) => n.id !== first.id)
  async function resize(n, ratio, caption) {
    const card = node(n)
    await card.click()
    const corner = await card.locator('.resize-handle.top.left').boundingBox()
    const x = corner.x + corner.width / 2,
      y = corner.y + corner.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 47, y - 64, { steps: 12 })
    await page.mouse.up()
    const find = (nodes) => nodes.find((a) => a.id === n.id)
    const changed = find(await saved((nodes) => find(nodes)?.w > n.w + 10))
    assert.ok(Math.abs(changed.w / (changed.h - caption) - ratio) < 0.002)
    assert.ok(Math.abs(changed.x + changed.w - n.x - n.w) < 2)
    assert.ok(Math.abs(changed.y + changed.h - n.y - n.h) < 2)
    const restored = (frame) =>
      page.waitForFunction(({ id, w, h }) => {
        const style = document.querySelector('.node-card[data-id="' + id + '"]')?.style
        return Math.abs(parseFloat(style?.width) - w) < 0.2 && Math.abs(parseFloat(style?.height) - h) < 0.2
      }, frame)
    await page.keyboard.press('ControlOrMeta+z')
    await restored(n)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await restored(changed)
  }
  await resize(first, 9 / 16, 0)
  await button('Добавить с полки').click()
  for (const title of ['Маяк', 'Вертикаль', 'Панорама'])
    await page.locator('.board-match').filter({ hasText: title }).click()
  await button('Разместить · 3').click()
  await ready(5)
  await page.keyboard.press('ControlOrMeta+z')
  await ready(2)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await ready(5)
  let placed = await saved((nodes) => nodes.length === 5)
  const captioned = placed.find((n) => n.item === titled)
  assert.deepEqual(await node(captioned).locator('.live-caption > *').allTextContents(), [
    'Маяк',
    'Тёплый свет',
  ])
  const specs = new Map([
    [first.item, [9 / 16, 0]],
    [second.item, [16 / 9, 0]],
    [titled, [1, 50]],
    [note, [2 / 5, 66]],
    [link, [3, 66]],
  ])
  for (const n of placed) {
    const [ratio, caption] = specs.get(n.item)
    assert.ok(Math.abs(n.w / (n.h - caption) - ratio) < 0.002)
    assert.equal(
      await node(n)
        .locator('img')
        .evaluate((img) => getComputedStyle(img).objectFit),
      'contain'
    )
  }
  await resize(captioned, 1, 50)
  placed = await saved((nodes) => nodes.find((n) => n.item === titled)?.w > captioned.w + 10)
  async function downloadPNG() {
    await button('Действия с доской').click()
    const [download] = await Promise.all([page.waitForEvent('download'), menu('Сохранить в PNG').click()])
    return (await readFile(await download.path())).toString('base64')
  }
  async function checkPNG(nodes, centers = {}, points = []) {
    const data = await downloadPNG()
    const output = await page.evaluate(
      async ({ data, box, frames, points }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + data
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0)
        const pixel = (x, y) =>
          '#' +
          [...ctx.getImageData(x, y, 1, 1).data]
            .slice(0, 3)
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
        const sample = (x, y) =>
          pixel(((x - box.x) * img.width) / box.width, ((y - box.y) * img.height) / box.height)
        const photos = frames.map(({ n, ratio, caption }) => {
          const w = Math.min(n.w, (n.h - caption) * ratio),
            h = w / ratio
          const read = (x, y) => sample(n.x + n.w / 2 + w * x, n.y + (n.h - caption) / 2 + h * y)
          return {
            id: n.id,
            edges: [read(0, -0.44), read(0.44, 0), read(0, 0.44), read(-0.44, 0)],
            center: caption === 66 ? null : read(0, 0),
          }
        })
        return { photos, canvas: pixel(1, 1), samples: points.map(([x, y]) => sample(x, y)) }
      },
      {
        data,
        box: bounds(nodes, 72),
        points,
        frames: nodes
          .filter((n) => n.kind === 'card')
          .map((n) => {
            const [ratio, caption] = specs.get(n.item)
            return { n, ratio, caption }
          }),
      }
    )
    for (const result of output.photos) {
      assert.deepEqual(result.edges, palette)
      if (result.center) assert.equal(result.center, centers[result.id] ?? output.canvas, result.id)
    }
    return output.samples
  }
  await checkPNG(placed)
  const legacy = {
    nodes: [
      { ...first, x: 0, y: 0, w: 236, h: 202 },
      { ...second, x: 320, y: 0, w: 170, h: 350 },
      { ...captioned, x: 560, y: 0, w: 280, h: 160 },
    ],
    edges: [],
  }
  const { id } = await db.rpc('saveBoard', { name: 'Старые рамки', scope: 0, scene: legacy })
  const original = await db.rpc('board', { id })
  await openSavedBoard('Старые рамки', 3)
  await checkPNG(legacy.nodes)

  // The same images on another board. A lower shape must show through the
  // unused frame space, and an upper shape must still cover the image.
  const layers = [
    { id: 'under', kind: 'rect', tone: 'rose', x: -20, y: -20, w: 880, h: 390 },
    { ...legacy.nodes[0], tone: 'paper' },
    { ...legacy.nodes[1], tone: 'ink' },
    { ...legacy.nodes[2], tone: 'ink' },
    { id: 'over', kind: 'rect', tone: 'blue', x: 90, y: 40, w: 120, h: 40 },
  ]
  await db.rpc('saveBoard', { name: 'Фон картинок', scope: 0, scene: { nodes: layers, edges: [] } })
  await openSavedBoard('Фон картинок', 3)
  const [under, left, above, caption, over, beside] = await checkPNG(
    layers,
    { [first.id]: '#ffffff', [second.id]: '#000000', [captioned.id]: '#000000' },
    [
      [-10, 100], // lower shape
      [10, 100], // left of portrait
      [405, 100], // above landscape
      [650, 124], // below the square, beside the caption
      [118, 60], // upper shape inside the portrait
      [195, 60], // same shape outside the portrait
    ]
  )
  assert.deepEqual([left, above, caption], [under, under, under])
  assert.notEqual(over, under)
  assert.equal(over, beside)
  assert.deepEqual(await db.rpc('board', { id }), original)

  // Fine stripes disappear in the 780 px preview. The full image should
  // appear only on zoom, and a PNG at twice the board resolution keeps them.
  const chart = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1350
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = 'black'
    for (let x = 0; x < canvas.width; x += 4) ctx.fillRect(x, 0, 2, canvas.height)
    // Half-opaque white over the black matte should export as middle gray
    // with either the original or the fallback thumbnail.
    ctx.clearRect(0, 0, 14, 14)
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    ctx.fillRect(0, 0, 14, 14)
    return canvas.toDataURL()
  })
  const item = await upload('chart.png', chart)
  const file = (await db.rpc('state')).items.find((it) => it.id === item)
  const chartNode = { id: 'chart', item, kind: 'card', tone: 'ink', x: 0, y: 0, w: 1200, h: 675 }
  const marker = { id: 'marker', kind: 'note', text: 'A', x: 2050, y: 0, w: 150, h: 100 }
  await db.rpc('saveBoard', { scope: 0, name: 'Чертёж', scene: { nodes: [chartNode, marker], edges: [] } })
  let previews = 0,
    originals = 0
  page.on('request', (r) => {
    if (r.url().endsWith(file.cover)) previews++
    if (r.url().endsWith(file.attachment)) originals++
  })
  await openSavedBoard('Чертёж', 1)
  assert.equal(
    await node(chartNode)
      .locator('.preview img')
      .evaluate((im) => im.naturalWidth),
    780
  )
  assert.equal(originals, 0)
  await page.locator('.zoom-value').click()
  const detail = node(chartNode).locator('.board-detail img')
  await detail.waitFor()
  assert.equal(await detail.evaluate((im) => im.naturalWidth), 2400)
  async function contrast() {
    const [range, gray] = await page.evaluate(
      async (data) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.drawImage(image, 0, 0)
        const values = [...ctx.getImageData(160, 146, 120, 1).data].filter((_, i) => i % 4 === 0)
        return [Math.max(...values) - Math.min(...values), ctx.getImageData(149, 149, 1, 1).data[0]]
      },
      await downloadPNG()
    )
    assert.ok(Math.abs(gray - 128) <= 2, 'half-opaque white over black: ' + gray)
    return range
  }
  assert.ok((await contrast()) > 220)
  assert.equal(originals, 1, 'mounted original should be reused')
  await button('Вместить доску').click()
  await detail.waitFor({ state: 'detached' })
  assert.ok((await contrast()) > 220)
  assert.equal(originals, 2, 'export should use the original even when zoomed out')
  await page.route('**/api/media/' + file.attachment, (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' })
  )
  const fallback = await contrast()
  assert.ok(fallback > 0 && fallback < 200, 'unsupported originals should keep the preview')
  assert.equal(previews, 1, 'export should reuse mounted previews')
  assert.deepEqual(errors, [])
  console.log(
    'BOARD IMAGES PASS · drop, paste, picker, captions, resize, undo, PNG edges, backgrounds, layers, legacy frames'
  )
} finally {
  await browser?.close()
  await db.stop()
}
