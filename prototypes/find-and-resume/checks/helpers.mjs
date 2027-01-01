import { chromium, firefox, webkit } from 'playwright-core'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import fs from 'node:fs/promises'
const here = fileURLToPath(new URL('../', import.meta.url))
export const root = resolve(here, '../..')
export const recording = resolve(root, 'build/find-and-resume/pin.mp4')
export const qa = resolve(process.env.POLKA_QA_OUT || resolve(root, 'tests/results/find-and-resume'))
export const dest = pathToFileURL(resolve(process.env.POLKA_DEMO_OUT || resolve(here, 'Polka-lab.html'))).href
export const delay = (ms) => new Promise((r) => setTimeout(r, ms))
export const launch = (engine = 'chromium') =>
  ({ chromium, firefox, webkit })[engine].launch({
    headless: true,
    ...(engine === 'chromium' && process.env.POLKA_CHROME ? { channel: process.env.POLKA_CHROME } : {}),
  })
export async function fresh(browser, w = 1280, h = 835, theme = 'light', more = {}) {
  await fs.mkdir(qa, { recursive: true })
  const ctx = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width: w, height: h },
    colorScheme: theme,
    reducedMotion: 'reduce',
    ...more,
  })
  const errors = []
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message + ' ' + (e.stack || '').slice(0, 320)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  await page.route(/^(https?|wss?):/, (r) => {
    errors.push(r.request().url())
    r.abort()
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => '', writeText: async () => {} },
    })
  })
  page.setDefaultTimeout(4500)
  const open = async (scene) => {
    if (page.url() !== 'about:blank') await page.goto('about:blank')
    await page.goto(dest + '#' + scene)
    await page.locator('.lab-' + scene).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await delay(60)
  }
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (n) => {
    await delay(170)
    await page.screenshot({ path: qa + '/' + n + '.png', animations: 'disabled' })
  }
  return { page, ctx, errors, open, btn, shot }
}
