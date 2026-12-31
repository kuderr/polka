import assert from 'node:assert/strict'
import path from 'node:path'
import { languages, chooseLanguage, tr } from '../src/i18n.ts'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const { identity: generation } = await db.rpc('state')
  await db.rpc('folder', { name: 'Практика' })
  const { id: folder } = await db.rpc('folder', { name: 'Свет и атмосфера' })
  const { id: list } = await db.rpc('plan', { name: 'План изучения света' })
  const { ids } = await db.rpc('add', {
    items: [{ body: 'Туман над рекой' }, { body: 'Вечерний свет' }, { body: 'Силуэт маяка' }],
    folder,
  })
  await db.rpc('addSteps', { plan: list, ids: ids.slice(0, 2) })
  await db.rpc('deletePlan', { id: list })
  await db.rpc('deleteFolder', { id: folder, generation })
  await db.rpc('trash', { ids, trashed: true })
  for (const name of ['Исследования света', 'UE5' + '2026'.repeat(16)]) {
    const { id, version } = await db.rpc('saveBoard', { name, scope: 0, scene: { nodes: [], edges: [] } })
    await db.rpc('trashBoard', { id, version, generation })
  }
  browser = await launchBrowser()
  const shots = process.env.POLKA_QA_SHOTS
  const errors = []
  const problems = []
  let cases = 0
  for (const lang of Object.keys(languages)) {
    await chooseLanguage(lang, false)
    const page = await browser.newPage({
      locale: lang,
      colorScheme: 'light',
      reducedMotion: 'reduce',
      hasTouch: true,
      viewport: { width: 1280, height: 800 },
    })
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((language) => localStorage.setItem('polka.language', language), lang)
    // Each isolated context needs its own one-use sign-in pass.
    await page.goto(await db.link())
    await page.locator('html[lang="' + lang + '"]').waitFor()
    await page
      .locator('.drawer')
      .getByRole('button', { name: tr('Корзина'), exact: true })
      .click()
    const tabs = page.locator('.trash-switch button')
    await tabs.nth(2).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await tabs.first().focus()
    await pressTab(page)
    assert.ok(await tabs.nth(1).evaluate((b) => b === document.activeElement))
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme })
      for (const section of [0, 1, 2]) {
        await tabs.nth(section).click()
        await page
          .locator(
            ['.material[data-itemid]', '.board-trash [data-kind=board]', '.board-trash [data-kind=folder]'][
              section
            ]
          )
          .first()
          .waitFor()
        for (const width of [1280, 1120, 768, 390, 360, 320]) {
          await page.setViewportSize({ width, height: 800 })
          await page.locator('.desktop-drawer').waitFor({ state: width >= 1120 ? 'attached' : 'detached' })
          const issues = await page.evaluate(async () => {
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const result = []
            const controls = document.querySelectorAll(
              '.page-title, .page-title button, .trash-switch, .trash-switch span, .board-trash li, .trash-row-actions, .board-trash button'
            )
            for (const el of [document.documentElement, ...controls]) {
              const r = el.getBoundingClientRect()
              if (!r.width || !r.height) continue
              if (
                r.left < -1 ||
                r.right > innerWidth + 1 ||
                el.scrollWidth > el.clientWidth + 1 ||
                (el.tagName === 'BUTTON' && el.scrollHeight > el.clientHeight + 1)
              )
                result.push([
                  el.className || el.getAttribute('aria-label') || el.tagName,
                  r.x,
                  r.width,
                  el.scrollWidth - el.clientWidth,
                ])
            }
            const rects = Array.from(
              document.querySelectorAll('.page-title button, .board-trash button'),
              (e) => e.getBoundingClientRect()
            ).filter((r) => r.width > 0)
            for (const [i, r] of rects.entries())
              if (
                rects
                  .slice(i + 1)
                  .some(
                    (t) =>
                      Math.min(r.right, t.right) - Math.max(r.left, t.left) > 0.5 &&
                      Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top) > 0.5
                  )
              )
                result.push(['buttons overlap', r.x, r.y])
            for (const e of document.querySelectorAll('.trash-row-actions button, .trash-switch button')) {
              const { width: w, height: h } = e.getBoundingClientRect()
              if (Math.min(w, h) < 43) result.push(['touch', w, h])
            }
            return result
          })
          if (issues.length) problems.push({ lang, theme, section, width, issues })
          cases++
          if (
            shots &&
            ((lang === 'ru' && [360, 1280].includes(width)) ||
              (lang === 'de' && width === 320) ||
              (lang === 'pt-BR' && width === 390))
          )
            await page.screenshot({
              path: path.join(shots, ['trash', lang, theme, section, width].join('-') + '.png'),
              animations: 'disabled',
            })
        }
      }
    }
    const erase = page.locator('.board-trash-remove').first()
    await erase.focus()
    await page.keyboard.press('Enter')
    const modal = page.getByRole('dialog')
    await modal.waitFor()
    assert.ok(await modal.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), lang)
    const close = modal.locator('[data-slot=dialog-close]')
    await modal.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((anim) => anim.finished))
    })
    const { width, height } = await close.boundingBox()
    assert.ok(
      width >= 43 && height >= 43,
      lang + ' dialog close ' + JSON.stringify([width, height, await close.getAttribute('class')])
    )
    await close.click()
    await modal.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.classList.contains('board-trash-remove'))
    await page.close()
  }
  assert.deepEqual(errors, [])
  assert.equal(problems.length, 0, JSON.stringify(problems.slice(0, 6)))
  console.log('TRASH LAYOUT PASS · ' + cases + ' views, 8 languages, two themes, touch and keyboard')
} finally {
  await browser?.close()
  await db.stop()
}
