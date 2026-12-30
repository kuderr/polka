// A real project subpath keeps absolute-URL mistakes visible before Pages deploys.
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright-core'
import fs from 'node:fs/promises'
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
  '.gif': 'image/gif',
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
const url = live ? publicBase : 'http://127.0.0.1:' + (await freePort()) + prefix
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
  // Fulfill the local run entirely from disk. No HTTP request may leave the test origin.
  if (!live) {
    await page.route('**/*', async (route) => {
      if (!route.request().url().startsWith(url)) return route.abort('blockedbyclient')
      const pathname = new URL(route.request().url()).pathname
      const name = pathname.slice(prefix.length) || 'index.html'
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
  page.on('pageerror', (e) => failures.push(e.message))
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

// Collect actual destinations while visiting all three pages so cross-page fragments are checked too.
const documents = new Map()
async function rememberLinks(page) {
  const { ids, links } = await page.evaluate(() => ({
    ids: [...document.querySelectorAll('[id]')].map((node) => node.id),
    links: [...document.querySelectorAll('a[href]')]
      .filter((a) => a.origin === location.origin && a.pathname.endsWith('.html'))
      .map((a) => a.href),
  }))
  const file = new URL(page.url()).pathname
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

const galleryTours = ['shelf', 'board', 'study']
const featureTours = ['capture', 'shelf', 'gallery', 'detail', 'board', 'focus', 'study', 'storage', 'agents']
const gifPath = (lang, id) => 'tours/' + id + '-' + lang.toLowerCase() + '.gif'
const poster = (lang, id) =>
  picturePath(lang, { capture: 'cards', shelf: 'cards', storage: 'library', agents: 'preferences' }[id] || id)

async function checkPosters(page, lang, parent, ids, scripted = true) {
  const tours = page.locator(parent + ' .tour')
  assert.equal(await tours.locator('canvas,.native-gif').count(), 0)
  assert.equal(
    await page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('.gif'))),
    false
  )
  const actual = await tours.evaluateAll((elements) =>
    elements.map((tour) => ({
      gif: tour.dataset.gif,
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
      gif: gifPath(lang, id),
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
      ids.map((id) => gifPath(lang, id))
    )
  }
}

async function checkSurface(container, file) {
  const surface = container.locator('canvas, img.native-gif')
  await surface.waitFor()
  const size = await surface.evaluate(async (element) => {
    if (element instanceof HTMLImageElement) {
      await element.decode()
      return [element.naturalWidth, element.naturalHeight, element.getAttribute('src')]
    }
    return [element.width, element.height]
  })
  assert.deepEqual(size, size.length === 2 ? [960, 600] : [960, 600, file])
}

async function checkPlayback(page, lang, id) {
  const file = gifPath(lang, id)
  const tour = page.locator('.tour[data-gif="' + file + '"]')
  const toggle = tour.locator('.tour-toggle')
  const playing = tour.locator('.tour-toggle[aria-pressed="true"]')
  const paused = tour.locator('.tour-toggle[aria-pressed="false"]')
  await tour.scrollIntoViewIfNeeded()
  await paused.waitFor()
  await toggle.press('Enter')
  await playing.waitFor()
  const zoom = tour.locator('.zoom')
  await checkSurface(zoom, file)
  assert.equal(await toggle.getAttribute('title'), copy[lang].tour.pause)
  assert.equal(await toggle.getAttribute('aria-label'), copy[lang].tour.pause)
  // Verify a real frame change on the first shelf tour and a stable frame on pause.
  const canvas = zoom.locator('canvas')
  const sampleFrames = id === 'shelf' && lang === 'ru' && (await canvas.isVisible())
  if (sampleFrames) {
    const first = await canvas.evaluate((el) => el.toDataURL('image/jpeg', 0.3))
    await page.waitForFunction(
      ({ file, first }) =>
        document.querySelector('.tour[data-gif="' + file + '"] canvas')?.toDataURL('image/jpeg', 0.3) !==
        first,
      { file, first },
      { polling: 120 }
    )
  }
  await toggle.press('Space')
  await paused.waitFor()
  assert.equal(await zoom.locator('.native-gif').count(), 0)
  assert.equal(await toggle.getAttribute('aria-label'), copy[lang].tour.play)
  if (sampleFrames) {
    assert.ok(
      await canvas.evaluate(async (el) => {
        const stopped = el.toDataURL('image/jpeg', 0.3)
        await new Promise((resolve) => setTimeout(resolve, 250))
        return el.toDataURL('image/jpeg', 0.3) === stopped
      })
    )
  }
  if (id === 'shelf' && lang === 'en') {
    await tour.locator('.tour-replay').click()
    await playing.waitFor()
    await checkSurface(zoom, file)
    await zoom.click()
    const dialog = page.locator('dialog[open]')
    await checkSurface(dialog.locator('.tour-view'), file)
    await dialog.locator(':scope > .tour-buttons .tour-toggle[aria-pressed="true"]').click()
    await dialog.locator('.tour-toggle[aria-pressed="false"]').waitFor()
    await page.keyboard.press('Escape')
    await paused.waitFor()
  }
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

async function checkArticles(page, lang, widths) {
  const name = lang.toLowerCase()
  await page.goto(url + pagePath(lang))
  await rememberLinks(page)
  assert.equal(await page.locator('#shortcuts dt:visible').count(), 10)
  assert.equal(await page.locator('.highlights .zoom').count(), 3)
  assert.equal(
    await page.locator('#server .server-help').getAttribute('href'),
    'server-' + name + '.html#server'
  )
  assert.equal(
    await page.locator('.sync-flow').evaluate((el) => el.getAnimations({ subtree: true }).length),
    0
  )
  await page.locator('.features-link').click()
  for (const kind of ['features', 'server']) {
    const file = kind + '-' + name + '.html'
    if (kind === 'server') await page.locator('#nav a[href="' + file + '"]').click()
    await page.waitForURL(url + file)
    await page.evaluate(() => document.fonts.ready)
    await rememberLinks(page)
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    assert.equal(await page.locator('.contents a').count(), kind === 'features' ? 9 : 6)
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), publicBase + file)
    assert.equal(await page.locator('.languages a[aria-current]').getAttribute('lang'), lang)
    assert.equal(await page.locator('main :is(form,input:not([type=checkbox]))').count(), 0)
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
    for (const width of widths) {
      await page.setViewportSize({ width, height: 820 })
      const fits = await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          ![
            ...document.querySelectorAll(
              '.topic,.contents,.article-intro,.server-commands,.server-command code,.task-demo,.tour,.tour-buttons'
            ),
          ].some((el) => el.scrollWidth > el.clientWidth + 1)
      )
      assert(fits, file + ' overflows at ' + width)
    }
    await page.setViewportSize({ width: 1280, height: 840 })
    if (kind === 'features') {
      await checkPosters(page, lang, '.features-article', featureTours)
      for (const id of featureTours) await checkPlayback(page, lang, id)
      const demo = page.locator('.task-demo')
      await demo.locator('input').nth(1).check()
      assert.equal(await demo.locator('output').textContent(), '2 / 3')
      assert.equal((await demo.locator('pre').textContent()).split('[x]').length - 1, 2)
      await demo.locator('input').first().uncheck()
      assert.equal(await demo.locator('progress').getAttribute('value'), '1')
    } else {
      await checkServer(page, lang)
    }
    const link = page.locator(kind === 'features' ? '#detail .zoom' : '#login .shot-login')
    await link.click()
    await page.locator('dialog[open] img:not(.native-gif)').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden' })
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
      assert.deepEqual(
        await page
          .locator('a')
          .evaluateAll((as) => as.filter((a) => /\.md$/i.test(new URL(a.href).pathname)).map((a) => a.href)),
        []
      )
      const data = await page.evaluate(async () => (await fetch('measurements.json')).json())
      assert.equal(data.runs.length, 15)
      assert.equal(await page.locator('#connect li').count(), 2)
      assert.equal(await page.locator('#sync li').count(), 3)
      assert.equal(await page.locator('#install dt').count(), 3)
      assert.equal(
        await page.locator('#storage .route-description p').last().textContent(),
        guide[lang].storage.cloud
      )
      assert.equal(await page.locator('#method a[download]').getAttribute('href'), 'measurements.json')
      assert.deepEqual(await page.locator('#connect li').allTextContents(), guide[lang].connect)
      assert.doesNotMatch(await page.locator('#connect').textContent(), /library_overview|POLKA_DATA/)
      assert.equal(await page.locator('details.explain').count(), 8)
      assert.deepEqual(
        await page.locator('#shortcuts dt').allTextContents(),
        copy[lang].shortcuts.commands.map((text, i) => text + (i >= 5 && i <= 7 ? '*' : ''))
      )
      await checkPosters(page, lang, '.stage', galleryTours)
      for (const id of ['sync', 'move', 'connect', 'method', 'install', 'begin', 'clipper', 'web']) {
        await page.locator('#' + id + ' summary').click()
        await page.locator('#' + id + '[open] > div').waitFor()
      }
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
            const labels = Array.from(row.querySelectorAll('span'), (node) => node.getBoundingClientRect())
            if (labels.some((r, i) => i && r.left < labels[i - 1].right - 1))
              problems.push('overlap ' + row.className)
          }
          const headline = document.querySelector('h1')
          if (headline.clientHeight / parseFloat(getComputedStyle(headline).lineHeight) > 2.15)
            problems.push('headline wraps')
          for (const el of document.querySelectorAll(
            'h1,h2,.primary,.platforms,.files a,.platform,.prompts button,.chooser button,.demo-toolbar,.tour,.tour-buttons,.sample,.keys kbd,.key-guide dd,.agents,.agent-text,.header a,.hero p,.language summary,.meta,.prompt-text code,.copy,.explain,.explain summary,.highlights,.key-guide dt,.features-link,.switcher,.switcher label span,.storage-demo,.reading,.timing h3,.bars,.bars span,.route-description p,.sync-point span'
          )) {
            if (!el.offsetWidth) continue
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
      for (const [k, count] of [10000, 50000, 100000].entries()) {
        if (k === 1) {
          await page.locator('#size-0').focus()
          await page.keyboard.press('ArrowRight')
        } else if (k === 2) await page.locator('.bars label[for="size-2"]').first().click()
        else await page.locator('.speed .switcher label').first().click()
        assert.ok(await page.locator('#size-' + k).isChecked())
        const rows = data.runs.filter((run) => run.items === count)
        assert.equal(rows.length, 5)
        for (const [j, key] of ['openToFirstCardMs', 'searchEndToEndMs', 'newNoteEndToEndMs'].entries()) {
          const value = rows.map((row) => row[key]).sort((a, b) => a - b)[2]
          const shown = page.locator('.timing').nth(j).locator('.reading span:visible')
          const format = new Intl.NumberFormat(lang, {
            minimumFractionDigits: j ? 1 : 2,
            maximumFractionDigits: j ? 1 : 2,
          })
          const expected =
            format.format(j ? value : value / 1000) +
            ' ' +
            (j ? guide[lang].speed.ms : guide[lang].speed.second)
          assert.equal(await shown.textContent(), expected)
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
        await zoom.click()
        await page.locator('dialog[open] img').waitFor()
        await page.keyboard.press('Escape')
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
        await page.locator('.prompts [aria-controls="prompt-' + key + '"]').click()
        await promptCopy.click()
        await page.locator('.sample .copy.done').waitFor()
        assert.equal(await page.evaluate(() => window.copiedText), copy[lang].agents[key][1])
        assert.equal(await promptCopy.innerText(), copy[lang].agents.copied)
      }
      // Browsers can deny the clipboard even on HTTPS. Keep the full prompt selected for manual copy.
      await page.evaluate(() => {
        window.denyClipboard = true
      })
      await page.locator('.prompts [aria-controls="prompt-today"]').click()
      await promptCopy.click()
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
      await page.locator('.lang').click()
      await page.locator('.languages a[lang="' + next + '"]').click()
      await page.waitForURL(url + pagePath(next) + '#demo')
      assert.equal(await page.locator('html').getAttribute('lang'), next)
      assert.equal(await page.evaluate(() => localStorage.getItem('polka.site.language')), next)
      await checkArticles(page, lang, widths)
      console.log(
        lang,
        widths.length,
        'widths · GIF tours, server commands, menu, keyboard, clipboard, links'
      )
      await page.close()
    }
    checkLinks()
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
    const shortcuts = mac.locator('#shortcuts dd')
    assert.deepEqual(await shortcuts.nth(7).locator('kbd').allTextContents(), ['⌥', 'Shift', 'V'])
    assert.deepEqual(await shortcuts.first().locator('kbd').allTextContents(), ['⌘', 'Shift', 'Space'])
    assert.deepEqual(await shortcuts.nth(4).locator('kbd').allTextContents(), ['⌘', '1–4'])
    assert.deepEqual(await shortcuts.nth(6).locator('kbd').allTextContents(), ['⌥', 'Shift', 'U'])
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
    await mac.close()
    // Exercise native playback even on browsers that provide ImageDecoder.
    const tour = await tab(1080, 713, 'en')
    await tour.addInitScript(() => Object.defineProperty(window, 'ImageDecoder', { value: undefined }))
    await tour.reload()
    const sample = tour.locator('#view-cards .tour')
    await sample.scrollIntoViewIfNeeded()
    await sample.locator('.tour-toggle[aria-pressed="false"]').waitFor()
    await tour.emulateMedia({ reducedMotion: 'no-preference' })
    await sample.locator('.zoom img.native-gif').waitFor()
    await checkSurface(sample.locator('.zoom'), gifPath('en', 'shelf'))
    await tour.emulateMedia({ reducedMotion: 'reduce' })
    await sample.locator('.tour-toggle[aria-pressed="false"]').waitFor()
    await sample.locator('.native-gif').waitFor({ state: 'detached' })
    await sample.locator('.zoom img').waitFor()
    await tour.close()
    const linux = await tab(1100, 800, 'ru', { platform: 'Linux x86_64' })
    assert((await linux.locator('#get').getAttribute('href')).endsWith('.deb'))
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
    assert.equal(await noJS.locator('#shortcuts dt:visible').count(), 10)
    await noJS.locator('#shortcuts dd').last().waitFor()
    await noJS.locator('#connect summary').click()
    await noJS.locator('#connect li').last().waitFor()
    assert.equal(await noJS.locator('#mcp').count(), 0)
    await noJS.locator('.storage .switcher label').first().click()
    await noJS.locator('.route-description p').first().waitFor()
    await noJS.locator('.speed .switcher label').first().click()
    assert.equal(await noJS.locator('.reading span[data-series="0"]:visible').count(), 3)
    await noJS.locator('.lang').click()
    await noJS.locator('.languages a[lang="zh-CN"]').click()
    await noJS.waitForURL(url + 'zh-cn.html')
    assert.equal(await noJS.locator('html').getAttribute('lang'), 'zh-CN')
    await noJS.goto(url + 'features-ru.html')
    await checkPosters(noJS, 'ru', '.features-article', featureTours, false)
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
}
