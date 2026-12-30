// The DMG check supplies a single-use login for a new, empty profile on stdin.
// No file from a user profile is needed. A local run starts an isolated test server.
import { strict as assert } from 'node:assert'
import { text } from 'node:stream/consumers'
import { launchBrowser, pasteText, dragTo } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const mounted = process.argv.includes('--mounted')
if (mounted) assert.ok(process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true')
const server = mounted ? null : await start(await fresh())
const url =
  server?.url ?? 'http://127.0.0.1:37841/#pass=' + encodeURIComponent((await text(process.stdin)).trim())
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage({ viewport: { width: 1240, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(9500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const card = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(url)
  await card('Попробовать на примере Unreal Engine').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  await pasteText(page, 'Свет')
  await card('Свет').waitFor()
  await pasteText(page, 'Камера')
  await card('Камера').waitFor()
  const names = () =>
    page.locator('.material-body').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')))
  assert.deepEqual(await names(), ['Камера', 'Свет'])
  const box = await card('Свет').boundingBox()
  assert.ok(box)
  await dragTo(card('Камера'), card('Свет'), { targetPosition: { x: box.width * 0.75, y: 60 } })
  await page.locator('.material-body').first().and(card('Свет')).waitFor()
  await page.reload()
  await card('Камера').waitFor()
  assert.deepEqual(await names(), ['Свет', 'Камера'])
  await card('Доска').click()
  await card('Разложить 2 карточки').click()
  await page.locator('.node-card').nth(1).waitFor()
  await page.getByRole('status', { name: 'Все изменения сохранены' }).waitFor()
  await page.reload()
  await page.locator('.node-card').nth(1).waitFor()
  assert.equal(await page.locator('.node-card').count(), 2)
  assert.deepEqual(errors, [])
  console.log(
    'PACKAGED WEB PASS ·',
    browser.browserType().name(),
    '· login, notes, drag, saved order and board'
  )
} finally {
  await browser?.close()
  await server?.stop()
}
