import assert from 'node:assert/strict'
import { mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pointer } from './pointer.mjs'
import { dir, result, wait } from '../fixture.mjs'

const subjects = ['shelf', 'study', 'board', 'capture', 'gallery', 'focus', 'detail', 'storage', 'agents']
const fps = 60
async function encode(frames, file) {
  const format = ['-an', '-pix_fmt', 'yuv420p', '-threads', '2', '-g', '120']
  const tool = spawn(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-threads',
      '2',
      '-f',
      'image2pipe',
      '-c:v',
      'png',
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-filter_threads',
      '1',
      ...format,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-movflags',
      '+faststart',
      file + '.mp4',
      ...format,
      '-c:v',
      'libvpx-vp9',
      '-crf',
      '23',
      '-b:v',
      '0',
      '-deadline',
      'realtime',
      '-cpu-used',
      '5',
      '-row-mt',
      '1',
      file + '.webm',
    ],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const done = once(tool, 'close')
  for (const frame of frames) if (!tool.stdin.write(frame)) await once(tool.stdin, 'drain')
  tool.stdin.end()
  assert.equal((await done)[0], 0)
}
export async function recordTour(slug, context) {
  assert(subjects.includes(slug), 'Unknown tour')
  const { page, db, code, B } = context
  const { default: run } = await import('./' + slug + '.mjs')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 12000 })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(pointer)
  let cursor = { x: 700, y: 43 }
  await page.mouse.move(cursor.x, cursor.y)
  await wait(350)
  const frames = []
  const session = await page.context().newCDPSession(page)
  async function hold(seconds = 0.1) {
    if (!frames.length) await page.mouse.move(cursor.x, cursor.y)
    if (seconds >= 0.5) await wait(300)
    const leak = await page.evaluate(
      (keys) => {
        const rendered = [
          document.body.innerText,
          ...Array.from(document.querySelectorAll('input,textarea'), (el) => el.value),
        ]
        return keys.some((k) => k && rendered.some((t) => t.includes(k)))
      },
      [db.key, db.clip]
    )
    assert(!leak, 'Credentials in frame')
    const { data } = await session.send('Page.captureScreenshot', {
      format: 'png',
      optimizeForSpeed: true,
      clip: { x: 0, y: 0, width: 1440, height: 900, scale: 8 / 9 },
    })
    const bytes = Buffer.from(data, 'base64')
    assert.equal(bytes.readUInt32BE(16), 1280)
    assert.equal(bytes.readUInt32BE(20), 800)
    for (let i = 0; i < Math.max(1, Math.round(seconds * fps * (seconds >= 0.5 ? 0.87 : 1))); i++)
      frames.push(bytes)
  }
  async function point(target, x = 0.5, y = 0.5) {
    if (Number.isFinite(target.x) && Number.isFinite(target.y)) return target
    await target.waitFor({ state: 'visible' })
    const box = await target.boundingBox()
    assert(box)
    return { x: box.x + x * box.width, y: box.y + y * box.height }
  }
  async function move(target, seconds = 0.45) {
    const to = await point(target)
    const n = Math.max(1, Math.round(seconds * fps * 0.82))
    for (let i = 1; i <= n; i++) {
      const k = i / n,
        t = k * k * (3 - 2 * k)
      await page.mouse.move(cursor.x + (to.x - cursor.x) * t, cursor.y + (to.y - cursor.y) * t)
      await hold(1 / fps)
    }
    cursor = to
  }
  async function click(target, seconds = 0.48) {
    await move(target, seconds)
    await page.mouse.down()
    await hold()
    await page.mouse.up()
    await wait(125)
    await hold()
  }
  async function drag(from, to, seconds = 0.9) {
    await move(from)
    await page.mouse.down()
    await hold()
    await move(to, seconds)
    await page.mouse.up()
    await wait(165)
    await hold()
  }
  async function press(key) {
    await page.keyboard.press(key)
    await wait(110)
    await hold()
  }
  const view = (key) => B(key, page.locator('.view-toggle')).click()
  await run({ ...context, wait, hold, point, click, press, drag, move, view })
  assert(frames.length > 2 * fps && frames.length <= 20 * fps, 'Unexpected duration')
  const out = process.argv.includes('--site') ? path.join(dir, 'site', 'tours') : path.join(result, 'tours')
  await mkdir(out, { recursive: true })
  const file = path.join(out, slug + '-' + code.toLowerCase())
  await encode(frames, file)
  console.log(
    code,
    slug,
    frames.length / fps + 's',
    (await stat(file + '.mp4')).size,
    (await stat(file + '.webm')).size,
    'bytes'
  )
}
