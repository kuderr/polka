// Renders the real sample project in an isolated profile, including both themes and the settings drawer.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import { start, fresh, wait, result } from './fixture.mjs'

const db = await start(await fresh())
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
const B = (name, parent = page) => parent.getByRole('button', { name, exact: true })
const errors = []
page.on('pageerror', (err) => {
  errors.push(err.message)
  console.error(err.message)
})
page.setDefaultTimeout(7500)
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(820, 41)
  await wait(450)
  await page.screenshot({ path: path.join(result, 'polka-' + name + '.png') })
}
try {
  await db.rpc('previews', { done: false })
  await page.goto(db.url)
  await B('Попробовать на примере Unreal Engine').click()
  await B('Освещение с Lumen').waitFor()
  const library = await db.rpc('state')
  const id = (name) => library.items.find((i) => i.title === name).id
  const scope = library.folders.find((f) => f.name === 'Свет и атмосфера').id
  const card = (key, title, x, y) => ({ id: key, kind: 'card', item: id(title), x, y, w: 245, h: 202 })
  const note = (id, text, tone, x, y, w = 215, h = 155) => ({ id, kind: 'note', text, tone, x, y, w, h })
  const line = (id, from, to, text, tone, start = 'r', end = 'l', dashed = false) => ({
    id,
    from,
    to,
    text,
    start,
    end,
    tone,
    dashed,
  })
  const scene = {
    nodes: [
      {
        id: 'title',
        kind: 'text',
        x: -8,
        y: -14,
        w: 460,
        h: 56,
        tone: 'ink',
        text: 'Как передать глубину кадра?',
      },
      {
        id: 'underline',
        kind: 'ink',
        x: 161,
        y: 22,
        w: 159,
        h: 18,
        weight: 4,
        tone: 'green',
        points: [
          [3, 11],
          [11, 10],
          [28, 8],
          [42, 8],
          [61, 7],
          [79, 6],
          [91, 6],
          [115, 5],
          [136, 6],
          [151, 8],
        ],
      },
      card('cold', 'Холодный рассвет', 0, 80),
      card('warm', 'Туман в хвойном лесу', 0, 372),
      note(
        'planes',
        'Оставить ближние деревья тёмными. Дальний лес почти растворить в тумане.',
        'mint',
        367,
        108,
        214,
        144
      ),
      note(
        'light',
        'Сместить солнце к краю кадра. Проверить, читаются ли силуэты.',
        'yellow',
        367,
        401,
        214,
        144
      ),
      card('lumen', 'Освещение с Lumen', 707, 79),
      card('materials', 'Материалы в Unreal Engine', 707, 372),
      {
        id: 'sun',
        kind: 'ink',
        x: 532,
        y: 501,
        w: 45,
        h: 41,
        tone: 'orange',
        weight: 3,
        points: [
          [15, 20],
          [14, 15],
          [17, 12],
          [23, 11],
          [26, 15],
          [28, 18],
          [26, 23],
          [23, 26],
          [18, 26],
          [14, 23],
          [14, 19],
          [15, 17],
        ],
      },
      ...Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2
        return {
          id: 'ray' + i,
          kind: 'ink',
          x: 532,
          y: 501,
          w: 45,
          h: 41,
          tone: 'orange',
          weight: 2.7,
          points: [11, 14, 17].map((n) => [
            Math.round(21 + Math.cos(a) * n),
            Math.round(19 + Math.sin(a) * n),
          ]),
        }
      }),
    ],
    edges: [
      line('a', 'cold', 'planes', 'туман', 'green'),
      line('b', 'warm', 'light', 'контровой', 'orange'),
      line('c', 'planes', 'lumen', 'проверить', 'green'),
      line('d', 'light', 'materials', 'отражения', 'orange'),
      line('e', 'cold', 'warm', 'сравнить', 'ink', 'b', 't', true),
      line('f', 'lumen', 'materials', '', 'ink', 'b', 't', true),
    ],
  }
  const saved = await db.rpc('saveBoard', { scope, name: 'Разбор освещения', scene })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const entry = B('Разбор освещения', page.locator('.drawer'))
  await entry.waitFor({ timeout: 11000 })
  await entry.click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.node-card img')].filter((el) => el.naturalWidth > 0).length === 4
  )
  await B('Вместить доску').click()
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
  await wait(500)
  await shot('board-light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
  await shot('board')
  const blocks = await page
    .locator('.block-copy')
    .evaluateAll((nodes) => nodes.map((el) => el.scrollHeight - el.clientHeight))
  assert.ok(
    blocks.every((v) => v <= 2),
    'Clipped text: ' + blocks
  )
  await B('Настройки', page.locator('.drawer')).click()
  await B('Агенты · MCP', page.getByRole('dialog')).click()
  await shot('preferences')
  await page.keyboard.press('Escape')
  await B('Полка').click()
  await shot('cards')
  await B('На сегодня', page.locator('.drawer')).click()
  await page.locator('.study-main').waitFor()
  await shot('study')
  await entry.click()
  await page.locator('.wire-text').first().waitFor()
  assert.equal((await db.rpc('board', { id: saved.id })).scene.nodes.length, scene.nodes.length)
  assert.deepEqual(errors, [])
  console.log('SHOWCASE PASS · cards, labels, strokes, settings, tree, light & dark')
} finally {
  await browser.close()
  await db.stop()
}
