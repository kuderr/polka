// The desktop package check supplies a single-use login for a new, empty profile on stdin.
// No file from a user profile is needed. A local run starts an isolated test server.
import { strict as assert } from 'node:assert'
import { text } from 'node:stream/consumers'
import { launchBrowser, pasteText, dragTo } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const mounted = process.argv.includes('--mounted')
if (mounted)
  assert.ok(['darwin', 'win32'].includes(process.platform) && process.env.GITHUB_ACTIONS === 'true')
const server = mounted ? null : await start(await fresh())
const url =
  server?.url ??
  'http://127.0.0.1:' +
    Number(process.env.POLKA_TEST_PORT) +
    '/#pass=' +
    encodeURIComponent((await text(process.stdin)).trim())
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1240, height: 800 },
    reducedMotion: 'reduce',
  })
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
  const names = () => page.locator('.material .mat-title').allTextContents()
  assert.deepEqual(await names(), ['Камера', 'Свет'])
  const box = await card('Свет').boundingBox()
  assert.ok(box)
  // Inject a delay in this document only. On the next load the real API is available.
  async function holdSave() {
    await page.evaluate(() => {
      const send = window.fetch
      window.fetch = (input, options) => {
        if (typeof options?.body === 'string' && JSON.parse(options.body).op === 'arrange') {
          document.documentElement.dataset.held = 'true'
          return new Promise(() => {})
        }
        return send(input, options)
      }
    })
  }
  // First check the UI acknowledgement for a completed write.
  await dragTo(card('Камера'), card('Свет'), { targetPosition: { x: box.width * 0.75, y: 60 } })
  await page.locator('.material-body').first().and(card('Свет')).waitFor()
  await page.getByText('Порядок сохранён', { exact: true }).waitFor()
  await page.reload()
  await card('Камера').waitFor()
  assert.deepEqual(await names(), ['Свет', 'Камера'])

  // Interrupt a real move before the POST is sent. The next document must
  // recover it without relying on the departing page's network requests.
  await holdSave()
  await dragTo(card('Свет'), card('Камера'), { targetPosition: { x: box.width * 0.75, y: 60 } })
  await page.locator('html[data-held="true"]').waitFor()
  await page.locator('.material-body').first().and(card('Камера')).waitFor()
  assert.equal(
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('polka.order.')).length),
    1
  )
  await page.reload()
  await card('Камера').waitFor()
  assert.deepEqual(await names(), ['Камера', 'Свет'])
  assert.deepEqual(
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('polka.order.'))),
    []
  )
  // The pending order was persisted, not just displayed for a single render.
  await page.reload()
  await card('Камера').waitFor()
  assert.deepEqual(await names(), ['Камера', 'Свет'])
  if (server) {
    // When another browser saves first, recovery must respect its newer order,
    // including the version even when the visible order itself is unchanged.
    const [current] = (await server.rpc('state')).orders
    assert.deepEqual(current.ids, [2, 1])
    await holdSave()
    await dragTo(card('Камера'), card('Свет'), { targetPosition: { x: box.width * 0.75, y: 60 } })
    await page.locator('html[data-held="true"]').waitFor()
    const newer = await server.rpc('arrange', current)
    await page.reload()
    await card('Камера').waitFor()
    assert.deepEqual(await names(), ['Камера', 'Свет'])
    assert.equal((await server.rpc('state')).orders[0].version, newer.version)

    // The server received the POST, but the client never received its response.
    await page.evaluate(() => {
      const send = window.fetch
      window.fetch = async (input, options) => {
        const response = await send(input, options)
        if (typeof options?.body === 'string' && JSON.parse(options.body).op === 'arrange') {
          if (!response.ok) return response
          throw new TypeError('Simulated response loss')
        }
        return response
      }
    })
    await dragTo(card('Камера'), card('Свет'), { targetPosition: { x: box.width * 0.75, y: 60 } })
    await page.getByText('Порядок сохранён', { exact: true }).waitFor()
    await page.reload()
    await card('Камера').waitFor()
    assert.deepEqual(await names(), ['Свет', 'Камера'])
    assert.deepEqual((await server.rpc('state')).orders[0].ids, [1, 2])
  }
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
    '· login, notes, drag, interrupted save, saved order and board'
  )
} finally {
  await browser?.close()
  await server?.stop()
}
