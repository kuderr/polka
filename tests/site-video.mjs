// Run node tests/site-video.mjs [output.mp4] [--webm] with a built server, headless Chromium and FFmpeg.
// The MP4 uses libx264. Pass --webm for a matching VP9 file from the same source frames.
// Set CARGO_TARGET_DIR and FFMPEG to use a different build or encoder executable.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, open, readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start, wait } from './fixture.mjs'

const output = path.resolve(
  process.argv.slice(2).find((arg) => arg !== '--webm') || path.join(result, 'guide.mp4')
)
assert.match(output, /\.mp4$/i)
const webm = process.argv.includes('--webm') ? output.replace(/\.mp4$/i, '.webm') : null
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const fps = 30
const run = promisify(execFile)
const root = await fresh()
const frames = path.join(root, 'frames.png')
const name = 'Lighting study'
const folder = 'Light and atmosphere'

// The built-in example creates the items, local cover art and the three-step study list.
async function sample(db) {
  const library = await db.rpc('state')
  const scope = library.folders.find((f) => f.name === folder).id
  const card = (id, title, x, y) => ({
    id,
    kind: 'card',
    item: library.items.find((i) => i.title === title).id,
    x,
    y,
    w: 276,
    h: 222,
  })
  const scene = {
    nodes: [
      card('dawn', 'A cold dawn', 0, 0),
      card('fog', 'Fog in a pine forest', 0, 310),
      card('lumen', 'Lighting with Lumen', 548, 0),
      {
        id: 'plan',
        kind: 'note',
        x: 404,
        y: 324,
        w: 236,
        h: 160,
        tone: 'yellow',
        text: 'Keep nearby trees dark. Let the distant forest fade into the fog.',
      },
    ],
    edges: [
      { id: 'a', from: 'dawn', to: 'lumen', text: 'compare light', start: 'r', end: 'l', tone: 'green' },
      { id: 'b', from: 'fog', to: 'plan', text: 'depth', start: 'r', end: 'l', tone: 'orange' },
      { id: 'c', from: 'dawn', to: 'fog', text: 'fog', start: 'b', end: 't', tone: 'ink', dashed: true },
      { id: 'd', from: 'lumen', to: 'plan', text: 'test', start: 'b', end: 't', tone: 'green' },
    ],
  }
  return db.rpc('saveBoard', { scope, name, scene })
}

// The browser compositor omits the native pointer. Draw just its outline and press feedback at real input events.
function pointer() {
  const cursor = document.createElement('div')
  cursor.setAttribute('aria-hidden', 'true')
  cursor.style.cssText =
    'pointer-events:none;position:fixed;left:-3px;top:-3px;z-index:2147483647;line-height:0'
  cursor.innerHTML = `<svg width="25" height="30" viewBox="0 0 25 30" style="filter:drop-shadow(0 1px 1.4px #0006);transform-origin:3px 3px">
    <path d="M3 3L20 16.8L12.9 17.6L17 25.8L12.8 27.8L8.7 19.5L3 24Z" fill="#16201f" stroke="white" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`
  document.documentElement.append(cursor)
  const arrow = cursor.firstElementChild
  window.addEventListener(
    'pointermove',
    (e) => {
      cursor.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'
    },
    true
  )
  window.addEventListener(
    'pointerdown',
    () => {
      arrow.style.transform = 'scale(.84)'
      const ring = document.createElement('div')
      ring.style.cssText =
        'position:absolute;inset:-17px auto auto -17px;width:40px;height:40px;border-radius:50%;border:2px solid #197550;box-shadow:0 0 0 1px #fffd'
      cursor.prepend(ring)
      ring
        .animate(
          [
            { transform: 'scale(.3)', opacity: 0.9 },
            { transform: 'scale(1.2)', opacity: 0 },
          ],
          { duration: 340, easing: 'ease-out' }
        )
        .finished.then(() => ring.remove())
    },
    true
  )
  window.addEventListener(
    'pointerup',
    () => {
      arrow.style.transform = ''
    },
    true
  )
}

async function record(db, page, file) {
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  const button = (label, parent = page) => parent.getByRole('button', { name: label, exact: true })
  const side = page.locator('.drawer')
  const entry = button(name, side)
  await db.rpc('previews', { done: false })
  await page.goto(db.url)
  await button('Try the Unreal Engine example').click()
  await button('Lighting with Lumen').waitFor()
  const board = await sample(db)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await entry.waitFor({ timeout: 11000 })
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(
    () => [...document.querySelectorAll('.mat-grid img')].filter((i) => i.naturalWidth).length === 5
  )
  await page.evaluate(pointer)
  const cdp = await page.context().newCDPSession(page)
  const home = { x: 262, y: 253 }
  let position = home
  await page.mouse.move(home.x, home.y)
  await wait(350)
  let count = 0

  // Keep the output cadence independent of capture throughput. All frames come from the live app.
  async function frame() {
    const start = performance.now()
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      optimizeForSpeed: true,
      clip: { x: 0, y: 0, width: 1152, height: 720, scale: 10 / 9 },
    })
    const image = Buffer.from(data, 'base64')
    if (!count) {
      assert.equal(image.readUInt32BE(16), 1280)
      assert.equal(image.readUInt32BE(20), 800)
    }
    await file.writeFile(image)
    count++
    const left = 1000 / fps - (performance.now() - start)
    if (left > 0) await wait(left)
  }
  async function pause(seconds) {
    for (let i = 0; i < Math.round(seconds * fps); i++) await frame()
  }
  async function spot(element, x = 0.5, y = 0.5) {
    const box = await element.boundingBox()
    assert.ok(box)
    return { x: box.x + box.width * x, y: box.y + box.height * y }
  }
  async function glide(to, seconds, bend = 0) {
    const n = Math.round(seconds * fps)
    const dx = to.x - position.x,
      dy = to.y - position.y
    const length = Math.hypot(dx, dy) || 1
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const u = t * t * (3 - 2 * t)
      const curve = (4 * u * (1 - u) * bend) / length
      await page.mouse.move(position.x + dx * u - dy * curve, position.y + dy * u + dx * curve)
      await frame()
    }
    position = to
  }
  async function click() {
    await page.mouse.down()
    await pause(0.1)
    await page.mouse.up()
  }

  await pause(0.65)
  await glide({ x: 491, y: 48 }, 0.92, 54)
  await page.keyboard.press('Control+k')
  await page.locator('.quick-search input').waitFor()
  await pause(0.42)
  for (const letter of 'Lumen') {
    await page.keyboard.type(letter)
    await pause(0.17)
  }
  await pause(0.45)
  await glide(await spot(button('Lighting with Lumen'), 0.55, 0.4), 0.76, -24)
  await click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Lighting with Lumen', exact: true }).waitFor()
  await pause(1.38)
  await glide(await spot(button('Close', dialog)), 0.88, 34)
  await click()
  await pause(0.42)
  await page.keyboard.press('Escape')
  await pause(0.35)
  await glide(await spot(entry), 1.08, -60)
  await click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.node-card img')].filter((i) => i.naturalWidth).length === 3
  )
  await pause(0.92)

  // Align the sticky with both neighboring cards by dragging it in the actual board.
  const sticky = page.locator('.node-note')
  const origin = await spot(sticky)
  const lumen = await spot(page.locator('.node-card').filter({ hasText: 'Lighting with Lumen' }))
  const forest = await spot(page.locator('.node-card').filter({ hasText: 'Fog in a pine forest' }))
  await glide(await spot(sticky, 0.68, 0.75), 1.14, 25)
  await pause(0.22)
  await page.mouse.down()
  await pause(0.17)
  await glide({ x: position.x + lumen.x - origin.x, y: position.y + forest.y - origin.y }, 1.15, -18)
  // React Flow starts moving the note only after the pointer crosses its drag threshold.
  const moved = await spot(sticky)
  await glide({ x: position.x + lumen.x - moved.x, y: position.y + forest.y - moved.y }, 0.1)
  await page.mouse.up()
  await pause(0.35)
  const center = await spot(sticky)
  assert.ok(Math.hypot(center.x - lumen.x, center.y - forest.y) < 3)
  await glide({ x: (lumen.x + forest.x) / 2, y: (lumen.y + forest.y) / 2 }, 0.6, 14)
  await click()
  await pause(0.75)
  assert.equal(await page.locator('.react-flow__node.selected').count(), 0)
  assert.equal(await page.locator('.react-flow__edge').count(), 4)
  assert.equal(await page.locator('.board-frame[data-unsaved]').count(), 0)

  await glide(await spot(button('Today', side)), 1.08, -50)
  await click()
  const study = page.locator('.study-main')
  await study.getByText('Lighting with Lumen', { exact: true }).waitFor()
  await pause(0.92)
  await glide(await spot(button('Completed', study)), 0.97, 52)
  await click()
  await study.getByText('Fog in a pine forest', { exact: true }).waitFor()
  await pause(0.42)
  await glide({ x: 680, y: 640 }, 0.63, 23)
  await pause(1.15)

  // Return to the exact opening view and pointer position for a seamless loop.
  await glide(await spot(button(folder, side)), 1.14, -34)
  await click()
  await button('Lighting with Lumen').waitFor()
  await pause(0.48)
  await glide(home, 0.55, 14)
  // Release the folder button's focus, which would otherwise keep its overflow menu visible.
  await click()
  await pause(0.55)
  assert.equal((await db.rpc('state')).steps.filter((s) => s.done).length, 1)
  assert.ok((await db.rpc('board', { id: board.id })).scene.nodes.find((n) => n.id === 'plan').x > 540)
  assert.deepEqual(errors, [])
  return count
}

const server = await start(root)
let browser, file, count
try {
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'en-US',
    colorScheme: 'light',
    viewport: { width: 1152, height: 720 },
    deviceScaleFactor: 10 / 9,
  })
  file = await open(frames, 'wx')
  count = await record(server, page, file)
} finally {
  await file?.close()
  await browser?.close()
  await server.stop()
}

assert.ok(count >= 15 * fps && count <= 24 * fps)
await mkdir(path.dirname(output), { recursive: true })
const color = [
  '-an',
  '-vf',
  'scale=out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-colorspace',
  'bt709',
  '-g',
  String(fps * 3),
]
await run(
  ffmpeg,
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    String(fps),
    '-c:v',
    'png',
    '-i',
    frames,
    ...color,
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '19',
    '-profile:v',
    'high',
    '-level:v',
    '4.0',
    '-tag:v',
    'avc1',
    '-movflags',
    '+faststart',
    output,
    ...(webm
      ? [
          ...color,
          '-c:v',
          'libvpx-vp9',
          '-crf',
          '26',
          '-b:v',
          '0',
          '-row-mt',
          '1',
          '-cpu-used',
          '2',
          '-threads',
          '6',
          '-cues_to_front',
          '1',
          webm,
        ]
      : []),
  ],
  { windowsHide: true }
)
const video = await readFile(output)
assert.ok(video.includes('avc1') && !video.includes('soun'))
assert.ok(video.indexOf('moov') > 0 && video.indexOf('moov') < video.indexOf('mdat'))
if (webm) {
  const alternate = await readFile(webm)
  assert.ok(alternate.includes('V_VP9'))
  console.log('VP9', alternate.length, 'bytes', webm)
}
console.log(
  'SITE VIDEO PASS',
  count,
  'frames',
  (count / fps).toFixed(2),
  'seconds',
  video.length,
  'bytes',
  output
)
