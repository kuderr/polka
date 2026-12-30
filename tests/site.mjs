// A real project subpath keeps absolute-URL mistakes visible before Pages deploys.
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright-core'
import fs from 'node:fs/promises'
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
// WebKit can load media outside Playwright's request interception. Use real
// byte ranges on a loopback-only origin under the same prefix as Pages.
const local = live
  ? null
  : createServer(async (req, res) => {
      const pathname = (req.url || '').split('?')[0]
      if (![prefix + 'media/guide.mp4', prefix + 'media/guide.webm'].includes(pathname))
        return res.writeHead(404).end()
      const name = pathname.slice(prefix.length)
      const body = await fs.readFile(path.join(root, name)).catch(() => null)
      if (!body) return res.writeHead(404).end()
      res.setHeader('content-type', types[path.extname(name)])
      res.setHeader('accept-ranges', 'bytes')
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
      if (range) {
        const first = Number(range[1])
        const last = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1
        if (first > last) return res.writeHead(416, { 'content-range': 'bytes */' + body.length }).end()
        res.statusCode = 206
        res.setHeader('content-range', `bytes ${first}-${last}/${body.length}`)
        res.setHeader('content-length', last - first + 1)
        return res.end(body.subarray(first, last + 1))
      }
      res.setHeader('content-length', body.length)
      res.end(body)
    })
if (local) {
  const port = await freePort()
  await new Promise((resolve, reject) => local.once('error', reject).listen(port, '127.0.0.1', resolve))
}
const url = live ? publicBase : 'http://127.0.0.1:' + local.address().port + prefix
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
  // Fulfill static documents from the checkout. The native video decoders
  // request byte ranges from the local server, just as on GitHub Pages.
  if (!live) {
    await page.route(url + '**', async (route) => {
      const pathname = new URL(route.request().url()).pathname
      const name = pathname.slice(prefix.length) || 'index.html'
      const type = types[path.extname(name)]
      if (!type || !pathname.startsWith(prefix) || !/^[a-z0-9._/-]+$/i.test(name) || name.includes('..')) {
        await route.fulfill({ status: 404 })
        return
      }
      if (type.startsWith('video/')) return route.continue()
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

const windowsCommand = String.raw`& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }`
const unixCommand =
  "curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh"
async function checkMcp(page, lang) {
  const section = page.locator('#mcp')
  const checkbox = section.getByRole('checkbox', { name: guide[lang].mcp.codex })
  const commands = section.locator('.install-command')
  const scripts = ['install.ps1', 'install.sh']
  assert.equal(await section.locator('summary').textContent(), guide[lang].mcp.title)
  assert.equal(await commands.count(), 2)
  assert.equal(await checkbox.isChecked(), false)
  for (const [i, file] of scripts.entries()) {
    assert.equal(await commands.nth(i).locator('a').getAttribute('href'), file)
    await fs.access(path.join(root, file))
  }
  for (const register of [false, true]) {
    if (register) await checkbox.press('Space')
    assert.equal(await checkbox.isChecked(), register)
    const expected = register
      ? [windowsCommand.replace('& $p }', '& $p -Client codex }'), unixCommand + ' -s -- --client codex']
      : [windowsCommand, unixCommand]
    for (const [i, text] of expected.entries()) {
      const command = commands.nth(i)
      const button = command.getByRole('button')
      assert.equal(await command.locator('code:visible').innerText(), text)
      assert((await button.textContent()).startsWith(guide[lang].mcp.copy))
      await button.press('Enter')
      await command.locator('.copy.done').waitFor()
      assert.equal(await page.evaluate(() => window.copiedText), text)
      assert.equal(await button.textContent(), copy[lang].agents.copied)
    }
  }
  await checkbox.uncheck()
  await page.evaluate(() => {
    window.denyClipboard = true
  })
  for (const [i, text] of [windowsCommand, unixCommand].entries()) {
    const command = commands.nth(i)
    await command.locator('.copy').click()
    await command.locator('.copy.manual').waitFor()
    assert.equal(await command.locator('.copy').textContent(), copy[lang].agents.selected)
    assert.equal(await page.evaluate(() => window.getSelection().toString()), text)
  }
  await page.evaluate(() => {
    window.denyClipboard = false
  })
}

async function checkVideoFallback(page) {
  // Simulate a Baseline-only H.264 decoder without depending on installed codecs.
  await page.evaluate(() => {
    const video = HTMLVideoElement.prototype
    video.canPlayType = (type) => (type.includes('avc1.640028') ? '' : 'probably')
    Object.defineProperty(video, 'src', { writable: true, value: '' })
    video.play = () => Promise.reject(new DOMException('Use native controls', 'NotAllowedError'))
  })
  const watch = page.locator('.watch')
  const video = page.locator('dialog[open] video')
  await watch.focus()
  await page.keyboard.press('Enter')
  assert.match(await video.evaluate((v) => v.src), /guide\.webm$/)
  await page.keyboard.press('Escape')
  await video.waitFor({ state: 'detached' })

  // A positive capability check does not guarantee successful decoding.
  await page.evaluate(() => {
    HTMLVideoElement.prototype.canPlayType = () => 'probably'
  })
  await watch.click()
  assert.match(await video.evaluate((v) => v.src), /guide\.mp4$/)
  await video.dispatchEvent('error')
  assert.match(await video.evaluate((v) => v.src), /guide\.webm$/)
  await video.dispatchEvent('error')
  const files = page.locator('dialog[open] a[download]')
  await files.first().waitFor()
  assert.deepEqual(await files.evaluateAll((links) => links.map((a) => a.getAttribute('href'))), [
    'media/guide.mp4',
    'media/guide.webm',
  ])
  assert(await files.first().evaluate((a) => document.activeElement === a))
  await page.keyboard.press('Escape')
  assert(await watch.evaluate((a) => document.activeElement === a))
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
      assert((await page.locator('#get').getAttribute('href')).endsWith('/Polka.exe'))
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
      assert.equal(await page.locator('details.explain').count(), 10)
      assert.deepEqual(await page.locator('#shortcuts dt').allTextContents(), copy[lang].shortcuts.commands)
      assert.equal(await page.locator('.watch').getAttribute('href'), 'media/guide.mp4')
      assert.equal(await page.locator('.watch').getAttribute('data-webm'), 'media/guide.webm')
      assert.equal(await page.locator('.watch').getAttribute('data-caption'), copy[lang].tour.caption)
      assert.equal(await page.locator('video').count(), 0)
      for (const id of [
        'shortcuts',
        'sync',
        'move',
        'connect',
        'mcp',
        'method',
        'install',
        'begin',
        'clipper',
        'web',
      ]) {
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
            'h1,h2,.primary,.platforms,.files a,.platform,.prompts button,.chooser button,.demo-toolbar,.watch,.sample,.keys kbd,.key-guide dd,.agents,.agent-text,.header a,.hero p,.language summary,.meta,.prompt-text code,.copy,.explain,.explain summary,.install-command,.install-command code,#mcp label,.switcher,.switcher label span,.storage-demo,.reading,.timing h3,.bars,.bars span,.route-description p,.sync-point span'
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
      await checkMcp(page, lang)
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
        await page.locator('#tab-' + slug).focus()
      }
      await page.setViewportSize({ width: 1270, height: 840 })
      const setup = await page.locator('#prompt-setup').textContent()
      assert(setup.includes('--mcp'))
      assert.doesNotMatch(setup, /POLKA_DATA|\benv\b|\bstdio\b|library_overview/)
      assert.equal(await page.locator('.folder .replay').count(), 0)
      const promptCopy = page.locator('.sample .copy')
      assert.equal(await promptCopy.innerText(), copy[lang].agents.copy)
      assert(!/--read-only|access\.key|capture\.key|bearer |https?:\/\//i.test(setup))
      assert.equal(await page.locator('.agent-text p').first().textContent(), copy[lang].agents.lead)
      assert.equal(await page.locator('#server h3').textContent(), copy[lang].downloads.server)
      assert((await page.locator('#server .files a').getAttribute('href')).endsWith('/Polka-Server.zip'))
      for (const key of ['setup', 'today', 'sources', 'study', 'board']) {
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
      await page.locator('.prompts [aria-controls="prompt-setup"]').click()
      await promptCopy.click()
      await page.locator('.sample .copy.manual').waitFor()
      assert.equal(await promptCopy.innerText(), copy[lang].agents.selected)
      assert.equal(await page.evaluate(() => window.getSelection().toString()), setup)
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
      console.log(lang, widths.length, 'widths · screenshots, menu, keyboard, clipboard, links')
      await page.close()
    }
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
    assert.deepEqual(await mac.locator('.shortcut').last().locator('kbd').allTextContents(), [
      '⌥',
      'Shift',
      'V',
    ])
    assert.deepEqual(await mac.locator('#shortcuts dd').first().locator('kbd').allTextContents(), ['⌘', 'K'])
    assert.deepEqual(await mac.locator('#shortcuts dd').last().locator('kbd').allTextContents(), [
      '⌥',
      'Shift',
      'U',
    ])
    await mac.locator('.folder').click()
    await mac.locator('canvas:not([hidden])').waitFor({ state: 'visible', timeout: live ? 30000 : 10000 })
    await mac.waitForFunction(
      () => document.querySelector('canvas').getContext('2d').getImageData(460, 575, 1, 1).data[3] > 230
    )
    await mac.locator('.folder.playing').waitFor({ state: 'detached' })
    await mac.emulateMedia({ reducedMotion: 'reduce' })
    await mac.locator('button.folder:disabled').waitFor()
    await mac.close()
    const tour = await tab(1080, 713, 'en')
    assert.equal(
      await tour.evaluate(() =>
        performance.getEntriesByType('resource').some((r) => /guide\.(mp4|webm)/.test(r.name))
      ),
      false
    )
    const playable = await tour.evaluate(() => {
      const probe = document.createElement('video')
      return Boolean(
        probe.canPlayType('video/mp4; codecs="avc1.640028"') || probe.canPlayType('video/webm; codecs="vp9"')
      )
    })
    if (playable) {
      await tour.locator('.watch').click()
      await tour.locator('dialog[open] video').waitFor()
      assert.equal(await tour.locator('#tour-caption').textContent(), copy.en.tour.caption)
      await tour.waitForFunction(() => {
        const video = document.querySelector('video')
        // Windows WebKit can expose the rendered width here.
        return (
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          video.duration > 22 &&
          video.duration < 23 &&
          video.currentTime > 0 &&
          !video.paused
        )
      })
      for (const size of [
        { width: 320, height: 656 },
        { width: 812, height: 375 },
        { width: 1440, height: 840 },
      ]) {
        await tour.setViewportSize(size)
        const box = await tour.locator('video').boundingBox()
        assert(
          box && box.x >= -1 && box.width + box.x <= size.width + 1 && box.y + box.height <= size.height + 1
        )
        const close = await tour.locator('dialog .close').boundingBox()
        assert(close && close.y >= -1)
      }
      await tour.keyboard.press('Escape')
      await tour.locator('video').waitFor({ state: 'detached' })
      assert(await tour.locator('.watch').evaluate((button) => button === document.activeElement))
      console.log('On-demand video played and closed')
    }
    await checkVideoFallback(tour)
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
    await mobile.locator('canvas:not([hidden])').waitFor({ state: 'visible', timeout: live ? 30000 : 10000 })
    assert(motionRequests.length > 0)
    await mobile.locator('.folder.playing').waitFor({ state: 'detached' })
    assert.equal(await mobile.locator('#get').getAttribute('href'), '#downloads')
    await mobile.tap('#get')
    assert.equal(new URL(mobile.url()).hash, '#downloads')
    await mobile.close()
    const noJS = await tab(360, 780, 'ru', { javaScriptEnabled: false })
    assert.equal(await noJS.locator('#get').getAttribute('href'), '#downloads')
    assert.equal(await noJS.locator('.files a').count(), 8)
    assert.equal(await noJS.locator('.watch').getAttribute('href'), 'media/guide.mp4')
    await noJS.locator('#view-cards a.zoom').focus()
    await noJS.keyboard.press('Enter')
    await noJS.waitForURL(url + picturePath('ru', 'cards'))
    await noJS.goBack()
    await noJS.locator('#shortcuts summary').click()
    await noJS.locator('#shortcuts dd').last().waitFor()
    await noJS.locator('#connect summary').click()
    await noJS.locator('#connect li').last().waitFor()
    await noJS.locator('#mcp summary').click()
    assert.deepEqual(await noJS.locator('.install-command code:visible').allInnerTexts(), [
      windowsCommand,
      unixCommand,
    ])
    assert.equal(await noJS.locator('#mcp input:visible, #mcp button:visible').count(), 0)
    await noJS.locator('.storage .switcher label').first().click()
    await noJS.locator('.route-description p').first().waitFor()
    await noJS.locator('.speed .switcher label').first().click()
    assert.equal(await noJS.locator('.reading span[data-series="0"]:visible').count(), 3)
    await noJS.locator('.lang').click()
    await noJS.locator('.languages a[lang="zh-CN"]').click()
    await noJS.waitForURL(url + 'zh-cn.html')
    assert.equal(await noJS.locator('html').getAttribute('lang'), 'zh-CN')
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
  local?.close()
}
