// A real project subpath keeps absolute-URL mistakes visible before Pages deploys.
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
import { dir, result } from './fixture.mjs'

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
const url = live ? publicBase : 'https://polka.example' + prefix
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
  if (!live) {
    await page.route(url + '**', async (route) => {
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
        content: `.header{height:100px}.header nav,.top-tools,.hero-actions,.meta,.replay,.version,main>section:not(.hero),.footer{display:none}.brand{margin-top:42px;font-size:33px}.brand img{width:48px;height:48px}.hero{padding:0;margin-top:-15px}.lead{margin-top:-55px}.lead p{font-size:21px}.object{width:110%;margin-left:-6%}h1{font-size:73px}`,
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
      assert.equal(await page.locator('#connect code').first().textContent(), 'library_overview')
      assert.equal(await page.locator('details.explain').count(), 8)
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
            'h1,h2,.primary,.platforms,.files a,.platform,.prompts button,.chooser button,.sample,.keys kbd,.agents,.agent-text,.header a,.hero p,.language summary,.meta,.prompt-text code,.copy,.explain,.explain summary,.switcher,.switcher label span,.storage-demo,.reading,.timing h3,.bars,.bars span,.route-description p,.sync-point span'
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
        await active.locator('button').click()
        await page.locator('dialog[open] img').waitFor()
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('dialog').isVisible(), false)
        assert(await active.locator('button').evaluate((btn) => document.activeElement === btn))
        await page.locator('#tab-' + slug).focus()
      }
      await page.setViewportSize({ width: 1270, height: 840 })
      const setup = await page.locator('#prompt-setup').textContent()
      assert(setup.includes('--mcp') && setup.includes('stdio') && setup.includes('POLKA_DATA'))
      assert(setup.includes('library_overview'))
      assert.equal(await page.locator('.copy span').innerText(), copy[lang].agents.copy)
      assert(!/--read-only|access\.key|capture\.key|bearer |https?:\/\//i.test(setup))
      assert.equal(await page.locator('.agent-text p').first().textContent(), copy[lang].agents.lead)
      assert.equal(await page.locator('#server h3').textContent(), copy[lang].downloads.server)
      assert((await page.locator('#server .files a').getAttribute('href')).endsWith('/Polka-Server.zip'))
      for (const key of ['setup', 'today', 'sources', 'study', 'board']) {
        await page.locator('.prompts [aria-controls="prompt-' + key + '"]').click()
        await page.locator('.copy').click()
        await page.locator('.copy.done').waitFor()
        assert.equal(await page.evaluate(() => window.copiedText), copy[lang].agents[key][1])
        assert.equal(await page.locator('.copy span').innerText(), copy[lang].agents.copied)
      }
      // Browsers can deny the clipboard even on HTTPS. Keep the full prompt selected for manual copy.
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new Error('Permission denied')
        }
      })
      await page.locator('.prompts [aria-controls="prompt-setup"]').click()
      await page.locator('.copy').click()
      await page.locator('.copy.manual').waitFor()
      assert.equal(await page.locator('.copy span').innerText(), copy[lang].agents.selected)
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
    await mac.locator('.folder').click()
    await mac.locator('canvas:not([hidden])').waitFor({ state: 'visible', timeout: live ? 30000 : 10000 })
    await mac.waitForFunction(
      () => document.querySelector('canvas').getContext('2d').getImageData(460, 575, 1, 1).data[3] > 230
    )
    await mac.locator('.folder.playing').waitFor({ state: 'detached' })
    await mac.emulateMedia({ reducedMotion: 'reduce' })
    await mac.locator('button.folder:disabled').waitFor()
    await mac.close()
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
    await noJS.locator('#connect summary').click()
    await noJS.locator('#connect li').last().waitFor()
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
}
