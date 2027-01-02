// A real project subpath keeps absolute-URL mistakes visible before Pages deploys.
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright-core'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { dir, freePort, result } from './fixture.mjs'

import { guide } from '../scripts/site-guide.mjs'
import { copy, locales, pagePath, picturePath } from '../scripts/site-languages.mjs'
const root = path.join(dir, 'site')
const prefix = '/polka/'
const live = process.argv.includes('--deployed')
const preview = process.argv.includes('--preview')
const share = process.argv.includes('--social')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
}
const engineName = process.env.POLKA_SITE_BROWSER || 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error('Choose chromium, firefox or webkit with POLKA_SITE_BROWSER')
const browser = await engine.launch({
  ...(engine === chromium ? { channel: process.env.CHROME_CHANNEL || 'chrome' } : {}),
  headless: true,
})
console.log(engineName, browser.version())
const publicBase = 'https://kuderr.github.io/polka/'
const repo = 'https://github.com/kuderr/polka'
const changelog = repo + '/blob/main/CHANGELOG.md'
const report = repo + '/blob/main/docs/STATUS.md#website-measurements'
// WebKit can request video ranges outside Playwright's routing. Keep this server
// restricted to the media directory. Other local files come from the route below.
const mediaPath = /^tours\/[a-z-]+\.(?:mp4|webm)$/
const media = live
  ? null
  : createServer(async (req, res) => {
      const pathname = req.url?.split('?')[0] || ''
      const name = pathname.slice(prefix.length)
      if (!pathname.startsWith(prefix) || !mediaPath.test(name)) return res.writeHead(404).end()
      const file = path.join(root, name)
      const info = await fs.stat(file).catch(() => null)
      if (!info?.isFile()) return res.writeHead(404).end()
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
      const start = range ? Number(range[1]) : 0
      const end = range?.[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
      if (start > end) return res.writeHead(416, { 'content-range': 'bytes */' + info.size }).end()
      res.setHeader('content-type', types[path.extname(name)])
      res.setHeader('accept-ranges', 'bytes')
      res.setHeader('content-length', end - start + 1)
      if (range) {
        res.statusCode = 206
        res.setHeader('content-range', 'bytes ' + start + '-' + end + '/' + info.size)
      }
      if (req.method === 'HEAD') return res.end()
      const stream = createReadStream(file, { start, end })
      res.once('close', () => stream.destroy())
      stream.once('error', () => res.destroy()).pipe(res)
    })
if (media) {
  const port = await freePort()
  await new Promise((resolve, reject) => media.once('error', reject).listen(port, '127.0.0.1', resolve))
}
const url = live ? publicBase : 'http://127.0.0.1:' + media.address().port + prefix
const route = (lang) => (lang ? pagePath(lang) : '')
await fs.mkdir(result, { recursive: true })
const failures = []
async function tab(width, height, lang = 'ru', options = {}) {
  const { platform, ...context } = options
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', ...context })
  if (platform)
    await page.addInitScript((platform) => {
      Object.defineProperty(navigator, 'platform', { value: platform })
      Object.defineProperty(navigator, 'userAgentData', { value: { platform } })
    }, platform)
  // Only media requests reach the loopback server. Static routes stay inside this checkout.
  if (!live) {
    await page.route('**/*', async (route) => {
      if (!route.request().url().startsWith(url)) return route.abort('blockedbyclient')
      const pathname = new URL(route.request().url()).pathname
      const name = pathname.slice(prefix.length) || 'index.html'
      if (mediaPath.test(name)) return route.continue()
      const type = types[path.extname(name)]
      if (!type || !pathname.startsWith(prefix) || !/^[a-z0-9._/-]+$/i.test(name) || name.includes('..')) {
        await route.fulfill({ status: 404 })
        return
      }
      const body = await fs.readFile(path.join(root, name)).catch(() => null)
      if (!body) return route.fulfill({ status: 404 })
      await route.fulfill({ status: 200, contentType: type, body })
    })
  }
  page.setDefaultTimeout(live ? 18000 : 12000)
  page.on('pageerror', (e) => failures.push(`${page.url()} · ${e.message}\n${e.stack || ''}`))
  page.on('response', (r) => {
    if (r.status() >= 400) failures.push(r.status() + ' ' + r.url())
  })
  page.on('request', (r) => {
    if (!r.url().startsWith(url) && r.url().startsWith('http'))
      failures.push('external request ' + new URL(r.url()).origin)
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.denyClipboard) throw new Error('Permission denied')
          window.copiedText = text
        },
      },
    })
  })
  await page.goto(url + route(lang), { waitUntil: 'load' })
  if (options.javaScriptEnabled !== false) {
    await page.evaluate(async () => {
      await document.fonts.ready
      await document.querySelector('.cover').decode()
    })
  }
  return page
}

// Selection.toString() can turn NBSP into spaces in Firefox. Keep the actual clipboard checks exact.
async function checkSelection(page, expected) {
  const selected = await page.evaluate(() => getSelection().toString())
  const normalize = (s) => (engine === firefox ? s.replaceAll('\u00a0', ' ') : s)
  assert.equal(normalize(selected), normalize(expected))
}

// Apply the same copy checks to article text, metadata and accessibility labels.
const planningPhrases = [
  /в разработке|тестов\p{L}* сборк|скоро(?!\p{L})|дорожная карта|черновик/iu,
  /\b(in development|under development|test[- ]builds?|preview builds?|coming soon|road[ -]?map|drafts?)\b/i,
  /en desarrollo|versión de prueba|próximamente|hoja de ruta|borrador/i,
  /em desenvolvimento|versão de teste|em breve|roteiro de desenvolvimento|rascunho/i,
  /in Entwicklung|Test-Build|Testversion|demnächst|Entwurf/i,
  /en développement|version de test|bientôt|feuille de route|brouillon/i,
  /開発中|テスト版|近日公開|ロードマップ|下書き|开发中|测试版|即将推出|路线图|草稿/u,
]

// Collect actual destinations while visiting all three pages so cross-page fragments are checked too.
const documents = new Map()
async function rememberLinks(page) {
  const { ids, links, text } = await page.evaluate(() => ({
    text: [
      document.title,
      document.body.textContent,
      ...Array.from(document.querySelectorAll('meta[content]'), (el) => el.content),
      ...['title', 'alt', 'aria-label'].flatMap((key) =>
        Array.from(document.querySelectorAll('[' + key + ']'), (el) => el.getAttribute(key))
      ),
    ].join('\n'),
    ids: [...document.querySelectorAll('[id]')].map((node) => node.id),
    links: [...document.querySelectorAll('a[href]')]
      .filter((a) => a.origin === location.origin && a.pathname.endsWith('.html'))
      .map((a) => a.href),
  }))
  const file = new URL(page.url()).pathname
  for (const pattern of planningPhrases) {
    const phrase = text.match(pattern)?.[0]
    assert.ok(!phrase, file + ' · ' + phrase)
  }
  assert.equal(new Set(ids).size, ids.length, file + ' · duplicate anchor')
  assert.equal(await page.locator('#preview, #preview-keys, #released-keys, #development').count(), 0)
  for (const heading of await page.locator('h1,h2,h3').allTextContents())
    assert.doesNotMatch(heading, /\d+\.\d+\.\d+/)
  documents.set(file, { ids: new Set(ids), links })
}

function checkLinks() {
  for (const [source, { links }] of documents) {
    for (const href of links) {
      const { pathname, hash } = new URL(href)
      const page = documents.get(pathname)
      assert.ok(page && (!hash || page.ids.has(decodeURIComponent(hash.slice(1)))), source + ' → ' + href)
    }
  }
}

function hrefs(page, selector) {
  return page.locator(selector).evaluateAll((links) => links.map((a) => a.getAttribute('href')))
}

async function checkHeader(page, lang, kind = '') {
  const home = kind ? pagePath(lang) : ''
  assert.deepEqual(
    await hrefs(page, '#nav > a'),
    ['demo', 'storage', 'agents', 'downloads'].map((id) => home + '#' + id)
  )
  const entries = ['features', 'server'].map((name) => name + '-' + pagePath(lang))
  entries.splice(1, 0, (kind === 'features' ? '' : home) + '#shortcuts')
  assert.deepEqual(await hrefs(page, '.resources .resource-links a'), entries)
  assert.deepEqual(
    await hrefs(page, '.resource-links [aria-current="page"]'),
    kind ? [kind + '-' + pagePath(lang)] : []
  )
  const trigger = page.locator('summary.resources-toggle')
  const active = page.locator('.resource-links a:focus')
  await trigger.press('ArrowDown')
  assert.equal(await active.getAttribute('href'), entries[0])
  const menu = await page.locator('.resource-links').boundingBox()
  assert.ok(menu && menu.x >= -1 && menu.x + menu.width <= page.viewportSize().width + 1)
  await page.keyboard.press('ArrowDown')
  assert.equal(await active.getAttribute('href'), entries[1])
  await page.keyboard.press('End')
  assert.equal(await active.getAttribute('href'), entries[2])
  await page.keyboard.press('Home')
  assert.equal(await active.getAttribute('href'), entries[0])
  await page.keyboard.press('Escape')
  await page.locator('.resources-toggle:focus').waitFor()
  assert.equal(await page.locator('.resources[open]').count(), 0)
  await trigger.press('ArrowUp')
  assert.equal(await active.getAttribute('href'), entries[2])
  await page.keyboard.press('Escape')
  await page.locator('.resources-toggle:focus').waitFor()
}

// After scrolling a resized page WebKit can deliver a non-finite coordinate
// to Playwright's click interceptor. Check the actual hit target at a stable
// point before sending the mouse input. Keep page errors fatal.
async function clickInView(control) {
  if (engine !== webkit) return control.click()
  await control.scrollIntoViewIfNeeded()
  const box = await control.boundingBox()
  assert.ok(box && box.width > 0 && box.height > 0, String(control))
  const x = Math.floor(box.x + box.width / 2)
  const y = Math.floor(box.y + box.height / 2)
  assert.ok(Number.isFinite(x) && Number.isFinite(y), String(control))
  const mouse = control.page().mouse
  await mouse.move(x, y)
  assert.ok(await control.isEnabled(), String(control))
  assert.ok(
    await control.evaluate((el, point) => el.contains(document.elementFromPoint(...point)), [x, y]),
    'Pointer missed ' + control
  )
  await mouse.click(x, y)
}

async function checkZoomFocus(page, zoom) {
  await clickInView(zoom)
  await page.locator('dialog[open] img').waitFor()
  await clickInView(page.locator('dialog .close'))
  await page.locator('dialog').waitFor({ state: 'hidden' })
  // The dialog's async close handler puts the controls back in the tab order.
  await page.locator('dialog img').waitFor({ state: 'detached' })
  await zoom.evaluate((el) => {
    if (el !== document.activeElement) throw Error('Zoom link lost focus')
    if (getComputedStyle(el).outlineStyle !== 'none') throw Error('Pointer left a keyboard ring')
  })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  assert.deepEqual(
    await zoom.evaluate((el) => [el === document.activeElement, getComputedStyle(el).outlineStyle]),
    [true, 'solid'],
    page.url()
  )
}

const galleryTours = ['shelf', 'board', 'study']
const featureTours = ['capture', 'shelf', 'gallery', 'detail', 'board', 'focus', 'study', 'storage', 'agents']
const examples = {
  quick: 'capture',
  browser: 'capture',
  selection: 'shelf',
  preview: 'gallery',
  passage: 'detail',
  reference: 'board',
  reader: 'study',
}
const allTours = featureTours.flatMap((id) => [
  id,
  ...Object.keys(examples).filter((example) => examples[example] === id),
])
const videoPath = (lang, id) => 'tours/' + id + '-' + lang.toLowerCase()
const poster = (lang, id) =>
  Object.hasOwn(examples, id)
    ? 'media/preview/' + lang.toLowerCase() + '/' + id + '.webp'
    : picturePath(
        lang,
        { capture: 'cards', shelf: 'cards', storage: 'library', agents: 'preferences' }[id] || id
      )

async function checkPosters(page, lang, parent, ids, scripted = true) {
  const tours = page.locator(parent + ' .tour')
  assert.equal(await tours.locator('video').count(), 0)
  assert.equal(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => /\.(mp4|webm)$/.test(r.name))
    ),
    false
  )
  const actual = await tours.evaluateAll((elements) =>
    elements.map((tour) => ({
      video: tour.dataset.video,
      image: tour.querySelector('.zoom img')?.getAttribute('src'),
      href: tour.querySelector('.zoom')?.getAttribute('href'),
      paused: tour.querySelector('.tour-toggle')?.getAttribute('aria-pressed') === 'false',
      controls: !tour.querySelector('.tour-buttons')?.hidden,
      play: tour.querySelector('.tour-toggle')?.getAttribute('aria-label'),
      replay: tour.querySelector('.tour-replay')?.getAttribute('aria-label'),
    }))
  )
  assert.deepEqual(
    actual,
    ids.map((id) => ({
      video: videoPath(lang, id),
      image: poster(lang, id),
      href: poster(lang, id),
      paused: true,
      controls: scripted,
      play: copy[lang].tour.play,
      replay: copy[lang].tour.replay,
    }))
  )
  if (!scripted) {
    assert.equal(await tours.locator('.tour-toggle:visible').count(), 0)
    assert.deepEqual(
      await tours.locator('noscript a').evaluateAll((as) => as.map((a) => a.getAttribute('href'))),
      ids.map((id) => videoPath(lang, id) + '.mp4')
    )
  }
}

const played = new Set()
const checkedHeaders = new Set()
const windowsWebKit = engine === webkit && process.platform === 'win32'

// Windows WebKit exposes the rendered box as videoWidth/videoHeight. Check the
// encoded dimensions in the actual file's first range, once per source.
async function checkEncodedSize(src) {
  if (checkedHeaders.has(src)) return
  const response = await fetch(src, { headers: { Range: 'bytes=0-4095' } })
  assert.ok(response.ok, src)
  const bytes = Buffer.from(await response.arrayBuffer())
  let dimensions
  if (src.endsWith('.mp4')) {
    // The encoder puts the AVC visual sample entry in the fast-start header.
    const table = bytes.indexOf('stsd')
    assert.ok(table > 0 && bytes.toString('ascii', table + 16, table + 20) === 'avc1', src)
    dimensions = [bytes.readUInt16BE(table + 44), bytes.readUInt16BE(table + 46)]
  } else {
    // VP9 track, with two-byte PixelWidth and PixelHeight elements.
    const track = bytes.indexOf('V_VP9')
    const width = bytes.indexOf(Buffer.from([0xb0, 0x82]), track)
    const height = bytes.indexOf(Buffer.from([0xba, 0x82]), track)
    assert.ok(track > 0 && width > track && height > track, src)
    dimensions = [bytes.readUInt16BE(width + 2), bytes.readUInt16BE(height + 2)]
  }
  assert.deepEqual(dimensions, [1280, 800], src)
  checkedHeaders.add(src)
}

async function checkVideo(page, container, file) {
  const video = container.locator('video')
  await video.waitFor()
  const handle = await video.elementHandle()
  await page.waitForFunction(
    (v) => v.error || (v.readyState >= 2 && !v.paused && v.currentTime > 0.1),
    handle
  )
  const { src, width, height, muted, inline, error } = await video.evaluate((v) => ({
    src: v.currentSrc,
    width: v.videoWidth,
    height: v.videoHeight,
    muted: v.muted,
    inline: v.playsInline,
    error: v.error?.message,
  }))
  assert.ok(!error, file + ' · ' + error)
  assert.ok([url + file + '.mp4', url + file + '.webm'].includes(src), src)
  if (windowsWebKit) {
    await checkEncodedSize(src)
    // The reported size can stay at the original preview size even in the dialog.
    // Its aspect ratio should hold to within rounding of the two CSS dimensions.
    assert.ok(width > 0 && height > 0 && Math.abs(width - height * 1.6) < 2, src)
  } else assert.deepEqual([width, height], [1280, 800], src)
  assert.ok(muted && inline, 'Silent inline playback · ' + src)
  played.add(file)
  return video
}

// Sample the decoded image as well as currentTime. A running clock alone can hide a frozen frame.
async function frame(video) {
  return video.evaluate((v) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 400
    canvas.getContext('2d').drawImage(v, 0, 0, 640, 400)
    return canvas.toDataURL('image/jpeg', 0.6)
  })
}

async function checkPlayback(page, lang, id) {
  const file = videoPath(lang, id)
  const tour = page.locator('.tour[data-video="' + file + '"]')
  const toggle = tour.locator('.tour-toggle')
  const playing = tour.locator('.tour-toggle[aria-pressed="true"]')
  const paused = tour.locator('.tour-toggle[aria-pressed="false"]')
  const zoom = tour.locator('.zoom')
  await tour.scrollIntoViewIfNeeded()
  await paused.waitFor()
  await toggle.press('Enter')
  await playing.waitFor()
  const video = await checkVideo(page, zoom, file)
  assert.equal(await toggle.getAttribute('title'), copy[lang].tour.pause)
  assert.equal(await toggle.getAttribute('aria-label'), copy[lang].tour.pause)
  const inspect = id === 'shelf' && lang === 'ru'
  if (inspect) {
    const first = await frame(video)
    const limit = Date.now() + 7000
    while ((await frame(video)) === first) {
      assert.ok(Date.now() < limit, 'No change in decoded pixels for ' + file)
      await page.waitForTimeout(100)
    }
  }
  await toggle.press('Space')
  await paused.waitFor()
  assert.equal(await toggle.getAttribute('aria-label'), copy[lang].tour.play)
  const stopped = await video.evaluate((v) => v.paused && v.currentTime)
  assert.ok(stopped > 0, 'Pause must preserve the frame · ' + file)
  if (inspect) {
    const still = await frame(video)
    await page.waitForTimeout(250)
    assert.equal(await video.evaluate((v) => v.currentTime), stopped)
    assert.ok((await frame(video)) === still, 'Paused preview changed')
  }
  if (id === 'shelf' && lang === 'en') {
    await tour.locator('.tour-replay').click()
    await playing.waitFor()
    await checkVideo(page, zoom, file)
    const before = await video.elementHandle()
    await zoom.click()
    const dialog = page.locator('dialog[open]')
    const expanded = await checkVideo(page, dialog.locator('.tour-view'), file)
    assert.ok(
      await expanded.evaluate((v, original) => v === original, before),
      'Zoom must preserve the video'
    )
    await dialog.locator(':scope > .tour-buttons .tour-toggle[aria-pressed="true"]').click()
    await dialog.locator('.tour-toggle[aria-pressed="false"]').waitFor()
    assert.ok(await expanded.evaluate((v) => v.paused && v.currentTime > 0))
    await page.keyboard.press('Escape')
    await paused.waitFor()
    assert.ok(await video.evaluate((v, original) => v === original && v.paused, before))
  }
}

async function checkFallback() {
  const page = await tab(1080, 713, 'en')
  const box = page.locator('#view-cards .tour')
  const file = videoPath('en', 'shelf')
  await box.scrollIntoViewIfNeeded()
  await box.locator('.tour-toggle[aria-pressed="false"]').waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const video = await checkVideo(page, box.locator('.zoom'), file)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await box.locator('.tour-toggle[aria-pressed="false"]').waitFor()
  assert.ok(await video.evaluate((v) => v.paused))

  // Make the first codec claim support but fail to decode. The fallback uses real bytes.
  await page.addInitScript(() => {
    const media = HTMLMediaElement.prototype
    const original = Object.getOwnPropertyDescriptor(media, 'src')
    media.canPlayType = () => 'probably'
    window.videoSources = []
    Object.defineProperty(media, 'src', {
      ...original,
      set(source) {
        original.set.call(this, source)
        if (this instanceof HTMLVideoElement && source) {
          window.videoSources.push(this.src)
          if (window.videoSources.length === 1) queueMicrotask(() => this.dispatchEvent(new Event('error')))
        }
      },
    })
  })
  await page.reload()
  await box.locator('.tour-toggle').click()
  await page.waitForFunction(() => window.videoSources.length >= 2)
  const sources = await page.evaluate(() => window.videoSources)
  assert.deepEqual(sources, [url + file + '.mp4', url + file + '.webm'])
  const fallback = box.locator('.zoom video')
  let canDecode = true
  if (windowsWebKit) {
    // On Windows, WebKit can report "probably" for VP9 but never deliver metadata.
    // Distinguish an engine limitation from a player bug with an independent video.
    await checkEncodedSize(sources[1])
    canDecode = await page.evaluate(
      async ({ src, timeout }) => {
        const probe = document.createElement('video')
        probe.muted = probe.playsInline = true
        document.body.append(probe)
        probe.src = src
        try {
          return await Promise.race([
            probe.play().then(
              () => true,
              () => false
            ),
            new Promise((resolve) => setTimeout(() => resolve(false), timeout)),
          ])
        } finally {
          probe.pause()
          probe.remove()
        }
      },
      { src: sources[1], timeout: live ? 15000 : 4000 }
    )
  }
  if (canDecode) await checkVideo(page, box.locator('.zoom'), file)
  else {
    await page.waitForFunction(
      (v) => v.networkState === v.NETWORK_LOADING && v.readyState === v.HAVE_NOTHING,
      await fallback.elementHandle()
    )
    console.warn(
      'Windows WebKit cannot decode standalone VP9 · verifying source selection and error recovery'
    )
  }
  assert.equal(await fallback.evaluate((v) => v.currentSrc), sources[1])
  await fallback.dispatchEvent('error')
  await fallback.waitFor({ state: 'detached' })
  await box.locator('.tour-buttons').waitFor({ state: 'hidden' })
  await box.locator('.zoom img').waitFor()
  await checkZoomFocus(page, box.locator('.zoom'))
  await page.keyboard.press('Enter')
  await page.locator('dialog[open] .tour-view img').waitFor()
  assert.equal(await page.locator('dialog .tour-buttons:visible, dialog video:visible').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('dialog img').waitFor({ state: 'detached' })
  await page.close()
}

async function checkServer(page, lang) {
  const installer = 'curl -fsSL https://kuderr.github.io/polka/install.sh | sh -s --'
  const setup = [installer + ' --service', '${XDG_DATA_HOME:-$HOME/.local/share}/Polka/Library/access.key']
  assert.deepEqual(await page.locator('#server .server-command code').allTextContents(), setup)
  assert.deepEqual(await page.locator('#service .server-command code').allTextContents(), [
    'systemctl --user status polka-server.service',
    'systemctl --user stop polka-server.service',
    'systemctl --user start polka-server.service',
    'loginctl enable-linger "$(id -un)"',
    installer + ' --remove-service',
  ])
  assert.deepEqual(await page.locator('#remote .server-command code').allTextContents(), [
    'ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:37842:127.0.0.1:37841 user@host',
    'http://127.0.0.1:37842/',
  ])
  assert.equal(await page.locator('#login .shot-login').getAttribute('href'), picturePath(lang, 'login'))
  assert.equal(await page.locator('#remote .shot-connect').getAttribute('href'), picturePath(lang, 'connect'))
  for (const id of ['login', 'revoke'])
    assert.match(await page.locator('#' + id).textContent(), /access\.key/)

  const commands = page.locator('.server-command')
  await page.evaluate(() => {
    window.denyClipboard = false
  })
  for (const group of await commands.all()) {
    const command = await group.locator('code').textContent()
    await group.locator('.copy').click()
    await group.locator('.copy.done').waitFor()
    assert.equal(await page.evaluate(() => window.copiedText), command)
  }
  await page.evaluate(() => {
    window.denyClipboard = true
  })
  const first = commands.first()
  await first.locator('.copy').click()
  await first.locator('.copy.manual').waitFor()
  await checkSelection(page, setup[0])
}

async function checkFeatureScreen(page, link, lang, id) {
  const file = 'media/preview/' + lang.toLowerCase() + '/' + id + '.webp'
  assert.equal(await link.getAttribute('href'), file)
  await clickInView(link)
  const image = page.locator('dialog[open] img')
  await image.waitFor()
  assert.deepEqual(
    await image.evaluate(async (img) => {
      await img.decode()
      return [img.src, img.naturalWidth, img.naturalHeight, !!img.alt]
    }),
    [url + file, 1440, 900, true]
  )
  await page.keyboard.press('Escape')
  await page.locator('dialog img').waitFor({ state: 'detached' })
  assert(await link.evaluate((el) => el === document.activeElement))
}

async function checkChord(chord, keys) {
  assert.deepEqual(await chord.locator('kbd').allTextContents(), keys)
  assert.equal(await chord.getAttribute('aria-label'), keys.join(' '))
}

async function checkBrowserKeys(section, labels, mac) {
  assert.deepEqual(await section.locator('dt:visible').allTextContents(), [
    labels.page,
    labels.tags,
    labels.screenshot,
    labels.video,
  ])
  const chords = section.locator('dd:visible')
  assert.equal(await chords.count(), 4)
  for (const [i, key] of [...'HJKL'].entries())
    await checkChord(chords.nth(i), [mac ? '⌥' : 'Alt', mac ? '⇧' : 'Shift', key])
}

async function checkKeySummary(page, lang, mac = false) {
  const { label, more, summary, extension, browser } = copy[lang].shortcuts
  const section = page.locator('#shortcuts')
  assert.equal(await section.locator('h2').innerText(), label)
  assert.equal(await section.locator('.key-more').innerText(), more)
  assert.deepEqual(
    await hrefs(page, '#shortcuts a'),
    ['shortcuts', 'quick', 'reference', 'browser'].map((id) => 'features-' + pagePath(lang) + '#' + id)
  )
  assert.equal(await section.locator('details, small').count(), 0)
  assert.deepEqual(await section.locator('h3:visible').allTextContents(), [summary.window, summary.browser])
  const windows = section.locator('[aria-labelledby="window-keys"]')
  const web = section.locator('[aria-labelledby="web-keys"]')
  assert.deepEqual(await windows.locator('dt:visible').allTextContents(), [
    summary.capture,
    summary.reference,
  ])
  const shift = mac ? '⇧' : 'Shift'
  await checkChord(windows.locator('dd').first(), [mac ? '⌘' : 'Ctrl', shift, 'Space'])
  await checkChord(windows.locator('dd').last(), [mac ? '⌥' : 'Alt', shift, 'R'])
  assert.equal(await web.locator('#extension-keys:visible').innerText(), extension)
  assert.match(extension, /Chrome.*Edge/)
  await checkBrowserKeys(web, browser, mac)
}

async function checkKeyGuide(page, lang, mac = false) {
  const { shortcuts } = copy[lang]
  const primary = mac ? '⌘' : 'Ctrl'
  const shift = mac ? '⇧' : 'Shift'
  const alt = mac ? '⌥' : 'Alt'
  const guide = page.locator('#shortcuts')
  assert.equal(await guide.locator('h2').innerText(), shortcuts.label)
  assert.equal(await guide.locator('details, a, button, p:not(noscript p)').count(), 0)
  assert.equal(await guide.locator('dt:visible').count(), 19)
  assert.equal(await guide.locator('#keys-images + #keys-fullscreen').count(), 1)
  assert.deepEqual(await guide.locator('h3').allTextContents(), [
    shortcuts.edit,
    shortcuts.browse,
    shortcuts.extension,
    shortcuts.desktop,
  ])
  assert.deepEqual(
    await guide.locator('#desktop-keys + dl > div').evaluateAll((rows) => rows.map((row) => row.id)),
    ['keys-tabs', 'keys-tabNumber', 'keys-lastTab', 'keys-closeTab', 'keys-reopenTab', 'keys-view']
  )
  await checkBrowserKeys(guide.locator('#browser-keys'), shortcuts.browser, mac)
  const expected = {
    capture: [primary, shift, 'Space'],
    paste: [primary, 'V'],
    copy: [shift, 'M'],
    save: [primary, 'Enter'],
    search: [primary, 'K'],
    sidebar: [primary, 'B'],
    view: [alt, '1–4'],
    tabs: [primary, 'T'],
    tabNumber: [primary, '1–8'],
    lastTab: [primary, '9'],
    closeTab: [primary, 'W'],
    reopenTab: [primary, shift, 'T'],
    images: ['I'],
    fullscreen: ['Z'],
    reference: [alt, shift, 'R'],
  }
  for (const [id, keys] of Object.entries(expected)) {
    const row = guide.locator('#keys-' + id)
    assert.equal(await row.locator('dt').textContent(), shortcuts.commands[id])
    await checkChord(row.locator('dd'), keys)
  }
  assert.deepEqual(await page.locator('#reference code').allTextContents(), [
    alt + '+Shift+R',
    primary + '+K',
  ])
  assert.deepEqual(await page.locator('#quick code').allTextContents(), [
    primary + '+Shift+Space',
    primary + '+Enter',
  ])
  assert.deepEqual(
    await page.locator('#browser code').allTextContents(),
    ['H', 'K', 'L'].map((key) => alt + '+Shift+' + key)
  )
  const keys = await page.locator('#card code').allTextContents()
  for (const key of ['Enter', 'Esc', 'I', 'Z']) assert.ok(keys.includes(key))
  assert.doesNotMatch(await page.locator('.features-article').textContent(), /\bQ\b/)
}

async function checkShortViewport(page) {
  for (const width of [568, 667]) {
    await page.setViewportSize({ width, height: 320 })
    const last = page.locator('#shortcuts dd').last()
    await last.scrollIntoViewIfNeeded()
    const { y, height } = await last.boundingBox()
    assert.ok(y >= -1 && y + height <= 321)
    assert.ok(
      await page
        .locator('#shortcuts')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight + 1 &&
            [...el.querySelectorAll('dt')].every(
              (label) =>
                label.getBoundingClientRect().right <= label.nextElementSibling.getBoundingClientRect().left
            )
        )
    )
  }
}

async function checkArticles(page, lang, widths) {
  const name = lang.toLowerCase()
  await page.goto(url + pagePath(lang))
  await rememberLinks(page)
  assert.equal(await page.locator('.features-link').getAttribute('href'), 'features-' + pagePath(lang))
  assert.equal(await page.locator('.highlights .zoom').count(), 3)
  assert.equal(
    await page.locator('#server .server-help').getAttribute('href'),
    'server-' + name + '.html#server'
  )
  assert.equal(
    await page.locator('.sync-flow').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  )
  await page.locator('.key-more').press('Enter')
  for (const kind of ['features', 'server']) {
    const file = kind + '-' + name + '.html'
    if (kind === 'server') {
      await clickInView(page.locator('.resources-toggle'))
      await clickInView(page.locator('.resource-links a[href="' + file + '"]'))
    }
    await page.waitForURL(url + file + (kind === 'features' ? '#shortcuts' : ''))
    await page.evaluate(() => document.fonts.ready)
    await rememberLinks(page)
    await checkHeader(page, lang, kind)
    assert.equal(await page.locator('.article-intro .release-label a').getAttribute('href'), changelog)
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    assert.equal(await page.locator('.contents a').count(), kind === 'features' ? 10 : 6)
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), publicBase + file)
    assert.equal(await page.locator('.languages a[aria-current]').getAttribute('lang'), lang)
    assert.equal(await page.locator('main :is(form,input)').count(), 0)
    assert.doesNotMatch(await page.locator('main').textContent(), /undefined|[a-f0-9]{64}/)
    const errors = await page.evaluate(async () => {
      const broken = []
      await Promise.all(
        [...document.querySelectorAll('main img')].map(async (image) => {
          image.loading = 'eager'
          await image.decode()
          if (image.naturalWidth !== 1440 || image.naturalHeight !== 900) broken.push(image.src)
        })
      )
      return broken
    })
    assert.deepEqual(errors, [])
    if (kind === 'features') await checkKeyGuide(page, lang)
    for (const width of widths) {
      await page.setViewportSize({ width, height: 820 })
      const fits = await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          ![
            ...document.querySelectorAll(
              '.topic,.contents,.article-intro,.server-commands,.server-command code,.tour,.tour-buttons,.key-guide dt,.key-guide dd,.key-guide summary,.key-guide kbd'
            ),
          ].some((el) => el.scrollWidth > el.clientWidth + 1)
      )
      assert(fits, file + ' overflows at ' + width)
    }
    await page.setViewportSize({ width: 1280, height: 840 })
    if (kind === 'features') {
      assert.deepEqual(
        await hrefs(page, '.contents a'),
        [...featureTours, 'shortcuts'].map((id) => '#' + id)
      )
      assert.equal(await page.locator('.topic-example').count(), Object.keys(examples).length)
      for (const [id, topic] of Object.entries(examples)) {
        const example = page.locator('#' + topic + ' > #' + (id === 'preview' ? 'card' : id))
        assert.equal(await example.locator('.tour').getAttribute('data-video'), videoPath(lang, id))
      }
      for (const id of ['picker', 'settings'])
        await checkFeatureScreen(
          page,
          page.locator('#reference [data-screen][href$="/' + id + '.webp"]'),
          lang,
          id
        )
      await checkPosters(page, lang, '.features-article', allTours)
      // The three home page clips already played. Don't download them a second time on Pages.
      for (const id of allTours) if (!live || !galleryTours.includes(id)) await checkPlayback(page, lang, id)
    } else {
      await checkServer(page, lang)
    }
    const link = page.locator(
      kind === 'features' ? '#detail > .topic-content:not(.topic-example) .tour .zoom' : '#login .shot-login'
    )
    await checkZoomFocus(page, link)
    if (kind === 'server' && lang === 'ru') {
      await page.goto(url + 'server.html?lang=fr#login')
      await page.waitForURL(url + 'server-fr.html#login')
      await page.locator('.lang').click()
      await page.locator('.languages a[lang="es"]').click()
      await page.waitForURL(url + 'server-es.html#login')
    }
  }
}

try {
  if (preview) {
    for (const [width, height, lang] of [
      [1440, 940, 'ru'],
      [390, 844, 'ru'],
      [768, 900, 'ru'],
      [1200, 820, 'en'],
      ...locales.filter((l) => !['ru', 'en'].includes(l)).map((lang) => [1200, 820, lang]),
    ]) {
      const page = await tab(width, height, lang)
      await page.evaluate(async () => {
        await Promise.all([...document.images].filter((el) => el.offsetWidth).map((el) => el.decode()))
      })
      console.log(
        width,
        await page.evaluate(() => [
          document.body.scrollWidth,
          ...['h1', '.hero', '.chooser', '.stage'].map((s) => {
            const r = document.querySelector(s).getBoundingClientRect()
            return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
          }),
        ])
      )
      await page.screenshot({
        path: path.join(result, 'site-' + width + (!['ru', 'en'].includes(lang) ? '-' + lang : '') + '.png'),
      })
      if ([390, 1440].includes(width))
        await page.screenshot({ path: path.join(result, 'site-full-' + width + '.png'), fullPage: true })
      await page.close()
    }
  } else if (share) {
    assert(!live)
    for (const lang of locales) {
      const page = await tab(1200, 630, lang)
      await page.addStyleTag({
        content: `.header{height:100px}.header nav,.top-tools,.hero-actions,.meta,.version,main>section:not(.hero),.footer{display:none}.brand{margin-top:42px;font-size:33px}.brand img{width:48px;height:48px}.hero{padding:0;margin-top:-15px}.lead{margin-top:-55px}.lead p{font-size:21px}.object{width:110%;margin-left:-6%}h1{font-size:73px}`,
      })
      await page.evaluate(async () => {
        await document.fonts.ready
        const title = document.querySelector('h1')
        if (title.clientHeight > 2.15 * parseFloat(getComputedStyle(title).lineHeight))
          throw Error('Headline wraps on social preview · ' + document.documentElement.lang)
      })
      await page.screenshot({ path: path.join(root, 'media/share-' + lang.toLowerCase() + '.png') })
      await page.close()
    }
  } else {
    assert.deepEqual(locales, ['ru', 'en', 'es', 'pt-BR', 'de', 'fr', 'ja', 'zh-CN'])
    const widths = live
      ? [390, 1440]
      : [320, 360, 375, 381, 390, 430, 510, 640, 760, 761, 768, 900, 960, 961, 1024, 1131, 1280, 1440, 1920]
    for (const lang of locales) {
      const page = await tab(1440, 920, lang, { platform: 'Win32' })
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      assert.equal(await page.title(), copy[lang].title)
      assert.equal(
        await page.locator('meta[name=description]').getAttribute('content'),
        copy[lang].description
      )
      assert((await page.locator('.lang').getAttribute('aria-label')).includes(copy[lang].short))
      assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), publicBase + route(lang))
      const alternates = await page
        .locator('link[rel=alternate]')
        .evaluateAll((els) => Object.fromEntries(els.map((a) => [a.hreflang, a.href])))
      for (const locale of locales) assert.equal(alternates[locale], publicBase + route(locale))
      assert.equal(alternates['x-default'], publicBase)
      assert.equal(await page.locator('.languages a[aria-current]').getAttribute('lang'), lang)
      assert.equal(await page.locator('.languages a').count(), locales.length)
      assert.equal(await page.locator('meta[property="og:locale"]').getAttribute('content'), copy[lang].og)
      const social = 'media/share-' + lang.toLowerCase() + '.png'
      assert.equal(
        await page.locator('meta[property="og:image"]').getAttribute('content'),
        publicBase + social
      )
      const socialSize = await page.evaluate(async (src) => {
        const image = new Image()
        image.src = src
        await image.decode()
        return [image.naturalWidth, image.naturalHeight]
      }, social)
      assert.deepEqual(socialSize, [1200, 630])
      assert.equal(await page.locator('#get span').innerText(), copy[lang].hero.os.replace('{os}', 'Windows'))
      assert((await page.locator('#get').getAttribute('href')).endsWith('/Polka-Setup.exe'))
      assert.equal(await page.locator('.folder').isDisabled(), true)
      const broken = await page.evaluate(() =>
        [...document.querySelectorAll('a[href^="#"]')]
          .map((a) => a.hash.slice(1))
          .filter((id) => !document.getElementById(id))
      )
      assert.deepEqual(broken, [])
      const markdown = await page
        .locator('a')
        .evaluateAll((as) => as.filter((a) => /\.md$/i.test(new URL(a.href).pathname)).map((a) => a.href))
      assert.deepEqual(new Set(markdown), new Set([report, changelog]))
      assert.equal(
        await page
          .locator(
            '#development, #downloads details, #downloads .intro p, #speed details, #method :is(p, table)'
          )
          .count(),
        0
      )
      assert.deepEqual(await hrefs(page, '#downloads .sub-links a'), [
        repo + '/releases',
        changelog,
        repo + '/releases/latest/download/SHA256SUMS.txt',
      ])
      assert.equal(await page.locator('#method a:visible').count(), 3)
      const measurements = page.locator('#method a[download]')
      const href = await measurements.getAttribute('href')
      assert.match(href, /^measurements\.json\?v=[a-f0-9]{12}$/)
      const data = await page.evaluate(async (file) => (await fetch(file)).json(), href)
      assert.deepEqual(data, JSON.parse(await fs.readFile(path.join(root, 'measurements.json'), 'utf8')))
      assert.equal(await measurements.getAttribute('download'), `Polka-${data.polka}-measurements.json`)
      const lead = await page.locator('.speed-heading p').textContent()
      assert(lead.includes(data.polka) && lead.includes(data.cpu))
      assert.deepEqual(await hrefs(page, '#method a'), [
        report,
        repo + '/blob/v' + data.polka + '/tests/benchmark.mjs',
        href,
      ])
      assert.ok(data.os && data.chromium && data.memoryGiB > 0)
      assert.equal(data.runs.length, 15)
      assert.equal(data.command, 'npm run test:covers')
      assert.equal(data.archiveCommand, 'npm run test:load')
      assert.equal(
        data.serverArchive,
        `https://github.com/kuderr/polka/releases/download/v${data.polka}/Polka-Server.zip`
      )
      assert.match(data.commit, /^[a-f0-9]{40}$/)
      assert.match(data.serverArchiveSha256, /^[a-f0-9]{64}$/)
      assert.match(data.serverSha256, /^[a-f0-9]{64}$/)
      assert.equal(data.previews, true)
      assert.equal(data.reducedMotion, false)
      assert.equal(data.deviceScaleFactor, 1)
      const { scroll } = data
      assert.equal(scroll.runs.length, 5)
      assert.equal(scroll.items, 100000)
      assert.equal(scroll.durationMs, 4000)
      assert.equal(scroll.deviceScaleFactor, data.deviceScaleFactor)
      assert.equal(scroll.cssPixelsPerSecond, 3000)
      const positive = (n) => Number.isFinite(n) && n > 0
      for (const run of scroll.runs) {
        assert.ok(positive(run.mediaBytes))
        for (const key of ['serverMiB', 'rendererMiB', 'gpuMiB']) {
          assert.ok(positive(run.opened[key]) && positive(run.scrolled[key]), key)
        }
      }
      const added = data.runs[0].archiveItems - data.runs[0].items
      assert.ok(Number.isSafeInteger(added) && added > 0)
      for (const run of data.runs) {
        assert.ok(run.covers > 0 && run.mediaRequests >= run.covers && run.mediaBytes > 0)
        assert.ok(run.settledMs >= run.visibleCoversMs)
        assert.equal(run.archiveItems, run.items + added)
        for (const key of [
          'openToFirstCardMs',
          'visibleCoversMs',
          'settledMs',
          'firstQueryEndToEndMs',
          'repeatSearchEndToEndMs',
          'newNoteEndToEndMs',
          'backupMs',
          'restoreMs',
        ])
          assert.ok(positive(run[key]), key)
      }
      assert.equal(await page.locator('#connect li').count(), 2)
      assert.equal(await page.locator('#sync li').count(), 3)
      assert.equal(await page.locator('#install dt').count(), 3)
      assert.equal(
        await page.locator('#storage .route-description p:visible').textContent(),
        guide[lang].storage.cloud
      )
      assert.deepEqual(await page.locator('#connect li').allTextContents(), guide[lang].connect)
      assert.doesNotMatch(await page.locator('#connect').textContent(), /library_overview|POLKA_DATA/)
      assert.equal(await page.locator('details.explain').count(), 8)
      assert.deepEqual(
        await page.locator('.storage .switcher span').allTextContents(),
        guide[lang].storage.modes
      )
      for (const selector of ['#hosting a', '.server-caption a']) {
        assert.equal(
          await page.locator(selector).getAttribute('href'),
          'server-' + lang.toLowerCase() + '.html#server'
        )
      }
      await checkHeader(page, lang)
      await page.locator('.resources-toggle').click()
      await page.locator('.resource-links [href="#shortcuts"]').click()
      assert.equal(new URL(page.url()).hash, '#shortcuts')
      assert.equal(await page.locator('.resources[open]').count(), 0)
      await checkKeySummary(page, lang)
      await checkPosters(page, lang, '.stage', galleryTours)
      for (const id of ['sync', 'move', 'hosting', 'connect', 'install', 'begin', 'clipper', 'web']) {
        await page.locator('#' + id + ' summary').click()
        await page.locator('#' + id + '[open] > div').waitFor()
      }
      const instructions = await page.locator('#begin p').innerText()
      assert.equal(instructions, guide[lang].guide.begin)
      assert.ok(instructions.includes('⋯') && instructions.includes('+'))
      await page.locator('#where-2:checked').waitFor({ state: 'attached' })
      await page.locator('.storage .server-stack').waitFor()
      assert.equal(await page.locator('.storage .server-stack i').count(), 3)
      assert.equal(
        await page.locator('.storage .sync-point.hosted span').textContent(),
        guide[lang].storage.paths[3]
      )
      const screen = page.locator('#connect a[data-screen]')
      assert.equal(await screen.getAttribute('href'), picturePath(lang, 'preferences'))
      await screen.click()
      const shot = page.locator('dialog[open] img')
      await shot.waitFor()
      assert.equal(
        await shot.evaluate(async (img) => {
          await img.decode()
          return img.naturalWidth
        }),
        1440
      )
      if (lang === 'en') {
        await page.setViewportSize({ width: 667, height: 320 })
        const close = await page.locator('dialog .close').boundingBox()
        const frame = await page.locator('dialog .viewer').boundingBox()
        assert(close && close.y >= 0 && frame && frame.y + frame.height <= 320)
        await page.keyboard.press('Tab')
        await page.locator('dialog .viewer:focus').waitFor()
        await page.keyboard.press('PageDown')
        await page.waitForFunction(() => document.querySelector('dialog .viewer').scrollTop > 0)
      }
      await page.keyboard.press('Escape')
      assert(await screen.evaluate((link) => document.activeElement === link))
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 })
        await page.evaluate(() => document.fonts.ready)
        const layout = await page.evaluate(() => {
          const problems = []
          if (document.documentElement.scrollWidth > innerWidth) problems.push('page overflows')
          const nav = document.getElementById('nav').getBoundingClientRect()
          if (nav.width && nav.right > document.querySelector('.top-tools').getBoundingClientRect().left - 8)
            problems.push('navigation overlaps')
          const button = document.querySelector('.sample .copy').getBoundingClientRect()
          const range = document.createRange()
          for (const prompt of document.querySelectorAll('.prompt-text p')) {
            range.selectNodeContents(prompt)
            for (const rect of range.getClientRects()) {
              if (rect.top < button.bottom && rect.bottom > button.top && rect.right > button.left)
                problems.push('copy icon overlaps ' + prompt.id)
            }
          }
          for (const row of document.querySelectorAll('.bars,.sync-flow,.switcher')) {
            const labels = Array.from(row.querySelectorAll('span'), (node) =>
              node.getBoundingClientRect()
            ).filter((box) => box.width > 0)
            if (labels.some((r, i) => i && r.left < labels[i - 1].right - 1))
              problems.push('overlap ' + row.className)
          }
          const summary = document.querySelector('.key-summary')
          const [windows, web] = [...summary.children].map((section) => section.getBoundingClientRect())
          if (innerWidth >= 640 ? windows.right > web.left : windows.bottom > web.top)
            problems.push('shortcut columns overlap')
          const headline = document.querySelector('h1')
          if (headline.clientHeight / parseFloat(getComputedStyle(headline).lineHeight) > 2.15)
            problems.push('headline wraps')
          const serverLink = document.querySelector('#web .text-link').getBoundingClientRect()
          const webText = document.querySelector('#web p').getBoundingClientRect()
          if (serverLink.top - webText.bottom < 8) problems.push('server link too close to text')
          for (const el of document.querySelectorAll(
            'h1,h2,.primary,.platforms,.files a,.platform,.prompts button,.chooser button,.demo-toolbar,.tour,.tour-buttons,.sample,.keys kbd,.key-guide dd,.agents,.agent-text,.header a,.resources-toggle,.hero p,.language summary,.meta,.prompt-text code,.copy,.explain,.explain summary,.highlights,.key-guide dt,.key-summary h3,.key-source span,.key-more,.features-link,.switcher,.switcher label span,.storage-demo,.reading,.timing h3,.bars,.bars span,.test-links a,.sub-links a,#web .text-link,.route-description p,.sync-point span'
          )) {
            // Closed details can retain stale link geometry from a prior viewport.
            // checkHeader measures the resource picker while it is open.
            if (!el.offsetWidth || el.matches('details:not([open]) a')) continue
            const r = el.getBoundingClientRect()
            if (
              r.left < -1 ||
              r.right > innerWidth + 1 ||
              el.scrollWidth > (el.clientWidth || el.offsetWidth) + 3
            )
              problems.push(el.tagName + '.' + el.className)
          }
          return problems
        })
        assert.deepEqual(layout, [], lang + ' at ' + width + 'px · ' + layout.join(', '))
      }
      await checkShortViewport(page)
      await page.setViewportSize({ width: 320, height: 656 })
      assert.equal(
        await page.locator('#mcp,.install-command,[href="install.sh"],[href="install.ps1"]').count(),
        0
      )
      await page.locator('.storage .switcher label').first().click()
      await page.locator('.storage .sync-point.remote').waitFor({ state: 'hidden' })
      assert.equal(
        await page.locator('.route-description p:visible').textContent(),
        guide[lang].storage.local
      )
      await page.locator('#where-0').focus()
      await page.keyboard.press('ArrowRight')
      await page.locator('.storage .sync-point.remote').waitFor()
      assert.equal(
        await page.locator('.route-description p:visible').textContent(),
        guide[lang].storage.cloud
      )
      await page.keyboard.press('ArrowRight')
      await page.locator('.storage .server-stack').waitFor()
      assert.equal(
        await page.locator('.route-description p:visible').textContent(),
        guide[lang].storage.remote
      )
      assert.equal(await page.locator('.storage .archive').isVisible(), false)
      assert.equal(await page.locator('.storage .display:visible').count(), 2)
      const cardCount = new Intl.NumberFormat(lang, { useGrouping: 'always' })
      const duration = new Intl.NumberFormat(lang, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        useGrouping: 'always',
      })
      for (const [k, count] of [10000, 50000, 100000].entries()) {
        if (k === 1) {
          await page.locator('#size-0').focus()
          await page.keyboard.press('ArrowRight')
        } else if (k === 2) await page.locator('.bars label[for="size-2"]').first().click()
        else await page.locator('.speed .switcher label').first().click()
        assert.ok(await page.locator('#size-' + k).isChecked())
        const rows = data.runs.filter((run) => run.items === count)
        assert.equal(rows.length, 5)
        const number = (key) => {
          const median = rows.map((row) => row[key]).sort((a, b) => a - b)[2]
          return duration.format(median)
        }
        const time = (key) => number(key) + ' ' + guide[lang].speed.ms
        for (const [j, key] of ['visibleCoversMs', 'firstQueryEndToEndMs', 'newNoteEndToEndMs'].entries()) {
          const chart = page.locator('.timing').nth(j)
          assert.equal(await chart.locator('.reading span:visible').textContent(), time(key))
          assert.equal(
            await chart.locator('.bars label').nth(k).getAttribute('title'),
            cardCount.format(count) + ' · ' + time(key)
          )
        }
      }
      await page.locator('.explain[open]').evaluateAll((ds) =>
        ds.forEach((d) => {
          d.open = false
        })
      )
      await page.locator('.notice a[href="#install"]').click()
      await page.locator('#install[open] dd').first().waitFor()
      assert.equal(new URL(page.url()).hash, '#install')
      await page.locator('.lang').focus()
      await page.keyboard.press('ArrowDown')
      await page.waitForSelector('.languages .system-lang:focus')
      const picker = await page.locator('.languages').boundingBox()
      assert(picker?.x >= 0 && picker.x + picker.width <= 320)
      await page.keyboard.press('End')
      assert.equal(await page.locator('.languages a:focus').getAttribute('lang'), locales.at(-1))
      await page.keyboard.press('Escape')
      assert(await page.locator('.lang').evaluate((button) => button === document.activeElement))
      assert(!(await page.locator('.language').evaluate((menu) => menu.open)))
      await checkHeader(page, lang)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.locator('.menu').click()
      await page.locator('#nav a').first().waitFor({ state: 'visible' })
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('.menu').getAttribute('aria-expanded'), 'false')
      await page.locator('.menu').click()
      await page.locator('#nav a[href="#demo"]').click()
      assert.equal(new URL(page.url()).hash, '#demo')
      await page.locator('#tab-cards').focus()
      for (const [key, slug] of [
        ['ArrowRight', 'board'],
        ['End', 'study'],
        ['Home', 'cards'],
      ]) {
        await page.keyboard.press(key)
        const active = page.locator('#view-' + slug)
        await active.waitFor({ state: 'visible' })
        await page.waitForFunction((id) => {
          const image = document.querySelector('#view-' + id + ' img')
          return image.complete && image.naturalWidth === 1440 && image.naturalHeight === 900
        }, slug)
        assert.equal(await active.locator('img').getAttribute('src'), picturePath(lang, slug))
        await active.locator('img').evaluate((img) => img.decode())
        const zoom = active.locator('a.zoom')
        assert.equal(await zoom.getAttribute('href'), picturePath(lang, slug))
        await clickInView(zoom)
        await page.locator('dialog[open] img').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('dialog img').waitFor({ state: 'detached' })
        assert.equal(await page.locator('dialog').isVisible(), false)
        assert(await zoom.evaluate((link) => document.activeElement === link))
        await checkPlayback(page, lang, slug === 'cards' ? 'shelf' : slug)
        await page.locator('#tab-' + slug).focus()
      }
      await page.setViewportSize({ width: 1270, height: 840 })
      const example = await page.locator('#prompt-today').textContent()
      assert.equal(await page.locator('#prompt-setup').count(), 0)
      assert.equal(await page.locator('.folder .replay').count(), 0)
      const promptCopy = page.locator('.sample .copy')
      assert.equal(await promptCopy.innerText(), copy[lang].agents.copy)
      assert(!/--read-only|access\.key|capture\.key|bearer |https?:\/\//i.test(example))
      assert.equal(await page.locator('.agent-text p').first().textContent(), copy[lang].agents.lead)
      assert.equal(await page.locator('#server h3').textContent(), copy[lang].downloads.server)
      assert((await page.locator('#server .files a').getAttribute('href')).endsWith('/Polka-Server.zip'))
      for (const key of ['today', 'sources', 'study', 'board']) {
        await clickInView(page.locator('.prompts [aria-controls="prompt-' + key + '"]'))
        await clickInView(promptCopy)
        await page.locator('.sample .copy.done').waitFor()
        assert.equal(await page.evaluate(() => window.copiedText), copy[lang].agents[key][1])
        assert.equal(await promptCopy.innerText(), copy[lang].agents.copied)
      }
      // Browsers can deny the clipboard even on HTTPS. Keep the full prompt selected for manual copy.
      await page.evaluate(() => {
        window.denyClipboard = true
      })
      await clickInView(page.locator('.prompts [aria-controls="prompt-today"]'))
      await clickInView(promptCopy)
      await page.locator('.sample .copy.manual').waitFor()
      assert.equal(await promptCopy.innerText(), copy[lang].agents.selected)
      await checkSelection(page, example)
      assert.equal(await page.locator('.downloads a[href*="/download/"]').count(), 8)
      assert(
        (await page.locator('#source a:last-child').getAttribute('href')).endsWith(
          '/archive/refs/heads/main.zip'
        )
      )
      assert.equal(
        await page.evaluate(
          () => performance.getEntriesByType('resource').filter((r) => r.name.includes('/motion/')).length
        ),
        0
      )
      const next = locales[(locales.indexOf(lang) + 1) % locales.length]
      await clickInView(page.locator('.lang'))
      await clickInView(page.locator('.languages a[lang="' + next + '"]'))
      await page.waitForURL(url + pagePath(next) + '#demo')
      assert.equal(await page.locator('html').getAttribute('lang'), next)
      assert.equal(await page.evaluate(() => localStorage.getItem('polka.site.language')), next)
      await checkArticles(page, lang, widths)
      console.log(
        lang,
        widths.length,
        'widths · video tours, server commands, menu, keyboard, clipboard, links'
      )
      await page.close()
    }
    checkLinks()
    assert.equal(played.size, allTours.length * locales.length)
    const preference = await tab(1280, 800, 'ru', { locale: 'ru-RU' })
    await preference.locator('.lang').click()
    await preference.locator('.languages a[lang="es"]').click()
    await preference.waitForURL(url + 'es.html')
    await preference.goto(url + '#downloads', { waitUntil: 'commit' })
    await preference.waitForURL(url + 'es.html#downloads')
    await preference.goto(url + '?lang=pt#agents', { waitUntil: 'commit' })
    await preference.waitForURL(url + 'pt-br.html#agents')
    await preference.goto(url + 'en.html')
    assert.equal(await preference.locator('html').getAttribute('lang'), 'en')
    await preference.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new Error('Storage disabled')
        },
      })
    )
    await preference.goto(url, { waitUntil: 'commit' })
    await preference.waitForURL(url + 'ru.html')
    assert.equal(await preference.locator('html').getAttribute('lang'), 'ru')
    await preference.locator('.lang').click()
    await preference.locator('.languages a[lang="ja"]').click()
    await preference.waitForURL(url + 'ja.html')
    await preference.close()

    // A real language click takes priority over browser preferences on the
    // neutral entry page. Named pages stay shareable and never override it.
    const auto = await tab(960, 720, 'fr', { locale: 'pt-PT' })
    await auto.goto(url + '#sync', { waitUntil: 'commit' })
    await auto.waitForURL(url + 'pt-br.html#sync')
    await auto.locator('#sync[open]').waitFor()
    await auto.locator('.lang').click()
    await auto.locator('a[hreflang="de"]').click()
    await auto.waitForURL(url + 'de.html#sync')
    await auto.goto(url + 'en.html')
    assert.equal(await auto.locator('html').getAttribute('lang'), 'en')
    await auto.goto(url + 'index.html#speed', { waitUntil: 'commit' })
    await auto.waitForURL(url + 'de.html#speed')
    await auto.locator('.lang').click()
    await auto.locator('.system-lang').click()
    await auto.waitForURL(url + 'pt-br.html#speed')
    assert.equal(await auto.evaluate(() => localStorage.getItem('polka.site.language')), null)
    await auto.addInitScript(() => {
      Object.defineProperty(navigator, 'languages', { value: ['fi-FI', 'zh-Hans-CN', 'ja'] })
      Object.defineProperty(navigator, 'language', { value: 'fi-FI' })
      localStorage.setItem('polka.site.language', 'unknown')
    })
    await auto.goto(url + '#agents', { waitUntil: 'commit' })
    await auto.waitForURL(url + 'zh-cn.html#agents')
    assert.equal(await auto.locator('html').getAttribute('lang'), 'zh-CN')
    await auto.close()
    const fallback = await tab(920, 740, 'en', { locale: 'nl-NL' })
    await fallback.goto(url)
    assert.equal(await fallback.locator('html').getAttribute('lang'), 'en')
    await fallback.close()

    const mac = await tab(1280, 800, 'ru', { platform: 'MacIntel', reducedMotion: 'no-preference' })
    assert((await mac.locator('#get').getAttribute('href')).endsWith('.dmg'))
    assert.equal(await mac.locator('.ctrl').first().innerText(), '⌘')
    await checkKeySummary(mac, 'ru', true)
    await mac.locator('.storage .switcher label').last().click()
    await mac.waitForFunction(
      () =>
        document.querySelectorAll('.server-stack i').length === 3 &&
        document
          .querySelector('.sync-flow')
          .getAnimations({ subtree: true })
          .filter((a) => a.animationName === 'server-traffic').length === 2
    )
    await mac.emulateMedia({ reducedMotion: 'reduce' })
    await mac.waitForFunction(
      () => document.querySelector('.sync-flow').getAnimations({ subtree: true }).length === 0
    )
    await mac.emulateMedia({ reducedMotion: 'no-preference' })
    await mac.locator('.folder').click()
    await mac
      .locator('.folder canvas:not([hidden])')
      .waitFor({ state: 'visible', timeout: live ? 30000 : 10000 })
    await mac.waitForFunction(
      () =>
        document.querySelector('.folder canvas').getContext('2d').getImageData(460, 575, 1, 1).data[3] > 230
    )
    await mac.locator('.folder.playing').waitFor({ state: 'detached' })
    await mac.emulateMedia({ reducedMotion: 'reduce' })
    await mac.locator('button.folder:disabled').waitFor()
    await mac.locator('.key-more').click()
    await mac.waitForURL(url + 'features-ru.html#shortcuts')
    await checkKeyGuide(mac, 'ru', true)
    await mac.close()
    await checkFallback()
    const linux = await tab(1100, 800, 'ru', { platform: 'Linux x86_64' })
    assert((await linux.locator('#get').getAttribute('href')).endsWith('.deb'))
    await linux.goto(url + 'ru.html#browser-keys')
    await linux.waitForURL(url + 'features-ru.html#browser-keys')
    await linux.locator('#browser-keys dd').last().waitFor()
    await linux.close()
    const mobile = await tab(375, 812, 'en', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X) AppleWebKit/605.1.15 Mobile',
      isMobile: engine !== firefox,
      hasTouch: true,
      reducedMotion: 'no-preference',
    })
    // A scroll gesture can begin on the illustration. It must not load the 3D sequence.
    const motionRequests = []
    mobile.on('request', (r) => {
      if (r.url().includes('/motion/')) motionRequests.push(new URL(r.url()).pathname)
    })
    const folder = mobile.locator('.folder')
    await folder.dispatchEvent('pointerdown', { pointerType: 'touch' })
    await folder.dispatchEvent('pointercancel', { pointerType: 'touch' })
    await mobile.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
    assert.deepEqual(motionRequests, [])
    await folder.tap()
    await mobile
      .locator('.folder canvas:not([hidden])')
      .waitFor({ state: 'visible', timeout: live ? 30000 : 10000 })
    assert(motionRequests.length > 0)
    await mobile.locator('.folder.playing').waitFor({ state: 'detached' })
    assert.equal(await mobile.locator('#get').getAttribute('href'), '#downloads')
    await mobile.tap('#get')
    assert.equal(new URL(mobile.url()).hash, '#downloads')
    await mobile.close()
    const noJS = await tab(360, 780, 'ru', { javaScriptEnabled: false })
    assert.equal(await noJS.locator('#get').getAttribute('href'), '#downloads')
    assert.equal(await noJS.locator('.files a').count(), 8)
    await checkPosters(noJS, 'ru', '.stage', galleryTours, false)
    await noJS.locator('#view-cards a.zoom').focus()
    await noJS.keyboard.press('Enter')
    await noJS.waitForURL(url + picturePath('ru', 'cards'))
    await noJS.goBack()
    await checkKeySummary(noJS, 'ru')
    await noJS.locator('#shortcuts noscript p').waitFor()
    await noJS.locator('.key-more').click()
    await noJS.waitForURL(url + 'features-ru.html#shortcuts')
    await checkKeyGuide(noJS, 'ru')
    await noJS.locator('#shortcuts noscript p').waitFor()
    await noJS.locator('.contents a[href="#gallery"]').click()
    await noJS.waitForURL(url + 'features-ru.html#gallery')
    await noJS.locator('#card .zoom').click()
    await noJS.waitForURL(url + 'media/preview/ru/preview.webp')
    await noJS.goBack()
    await noJS.locator('#reader .zoom').click()
    await noJS.waitForURL(url + 'media/preview/ru/reader.webp')
    await noJS.goto(url + 'ru.html')
    await noJS.locator('#connect summary').click()
    await noJS.locator('#connect li').last().waitFor()
    assert.equal(await noJS.locator('#mcp').count(), 0)
    await noJS.locator('.storage .switcher label').first().click()
    await noJS.locator('.route-description p').first().waitFor()
    await noJS.locator('.storage .switcher label').last().click()
    await noJS.locator('.storage .server-stack').waitFor()
    await noJS.locator('.server-caption a').waitFor()
    await noJS.locator('.speed .switcher label').first().click()
    assert.equal(await noJS.locator('.reading span[data-series="0"]:visible').count(), 3)
    await noJS.locator('.lang').click()
    await noJS.locator('.languages a[lang="zh-CN"]').click()
    await noJS.waitForURL(url + 'zh-cn.html')
    assert.equal(await noJS.locator('html').getAttribute('lang'), 'zh-CN')
    await noJS.goto(url + 'ru.html')
    await noJS.locator('.resources-toggle').click()
    await noJS.locator('.resource-links a[href="features-ru.html"]').click()
    await noJS.waitForURL(url + 'features-ru.html')
    await checkPosters(noJS, 'ru', '.features-article', allTours, false)
    await noJS.goto(url + 'server-ru.html')
    assert.equal(await noJS.locator('.server-command .copy:visible').count(), 0)
    assert.equal(await noJS.locator('.server-command code:visible').count(), 9)
    await noJS.goto(url)
    assert.equal(await noJS.locator('html').getAttribute('lang'), 'en')
    assert.ok(await noJS.locator('.system-lang').isHidden())
    await noJS.close()
    console.log('Windows, macOS, Linux and mobile suggestions · animation · static fallback')
  }
  assert.deepEqual(failures, [])
  console.log('Polka site passed', live ? 'GitHub Pages' : 'local')
} finally {
  await browser.close()
  media?.close()
}
