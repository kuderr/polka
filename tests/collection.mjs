// Optional visual and integrity check in a disposable profile. No archive is shipped with source.
import { chromium } from 'playwright-core'
import { start, fresh, wait, result } from './fixture.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const archive = await fs.readFile(process.argv[2])
const server = await start(await fresh())
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1160, height: 800 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(5000)
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  await wait(450)
  await page.screenshot({ path: path.join(result, 'collection-' + name + '.png') })
}
try {
  const r = await fetch(server.base + '/api/restore', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + server.key },
    body: archive,
  })
  assert.equal(r.status, 200)
  const B = (name) => page.getByRole('button', { name, exact: true })
  const state = await server.rpc('state')
  assert.equal(state.items.length, (await r.json()).count)
  await page.goto(server.url)
  await page.locator('.material').first().waitFor()
  await shot('home')
  const projects = state.folders.filter((f) => !f.parent)
  const folder = (name) => page.locator('.drawer').getByRole('button', { name, exact: true })
  await folder(projects[0].name).click()
  await wait(250)
  await shot('first')
  await B('Библиотека и проекты').click()
  await shot('menu')
  await wait(25)
  await page.keyboard.press('Escape')
  await B('На сегодня').first().click()
  await page.locator('.study-main').waitFor()
  await shot('study')
  for (const w of [360, 425, 760, 1160]) {
    await page.setViewportSize({ width: w, height: 820 })
    await wait(125)
    if (w === 360) await shot('mobile-study')
    const over = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((el) => el.getBoundingClientRect().right > innerWidth + 2)
        .slice(0, 6)
        .map((el) => el.className.toString().slice(0, 50))
    )
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'plan overflow ' + w + JSON.stringify(over)
    )
  }
  await B('Назад').click()
  const item = state.items.find((i) => i.cover && i.originalCover && i.url)
  if (item) {
    await B(item.title).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Увеличить изображение' }).waitFor()
    await shot('detail')
    await B('Увеличить изображение').click()
    await page.locator('.image-viewer img').waitFor()
    await page.waitForFunction(() => document.querySelector('.image-viewer img').naturalWidth > 0)
    await shot('full')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }
  await B('Поиск').click()
  await page.locator('.quick-search input').fill('blueprints')
  await page.locator('.material').first().waitFor()
  await shot('search')
  await page.keyboard.press('Escape')
  for (const w of [360, 390, 690, 1024, 1410]) {
    await page.setViewportSize({ width: w, height: 800 })
    await wait(100)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'grid overflow ' + w
    )
    if (w === 390) await shot('mobile')
  }
  console.log(
    'Collection PASS ·',
    state.items.length,
    'items,',
    state.steps.length,
    'steps, archive, navigation, plans, overlays, resizing and search'
  )
} finally {
  await browser.close()
  await server.stop()
}
