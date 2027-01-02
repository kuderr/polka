import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { examples } from './office-fixture.mjs'
import { assertPageControls, uploadFile } from './reader.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('agentAccess', { id: 4 })
  const files = await examples()
  for (const [name, bytes] of Object.entries(files)) await uploadFile(db, name, bytes)
  const before = await db.rpc('state')
  const generation = before.generation ?? before.identity
  const deck = before.items.find((item) => item.filename === 'Урок.PPTX')
  const url = db.base + '/api/media/' + deck.attachment + '/office?id=' + deck.id + '&generation='
  const request = (key, gen = generation) => fetch(url + gen, { headers: { Authorization: 'Bearer ' + key } })
  assert.equal((await fetch(url + generation)).status, 401)
  const agent = JSON.parse(await readFile(path.join(db.root, 'polka-mcp.session'), 'utf8'))
  for (const key of [db.clip, agent.read, agent.token, agent.read_write, agent.full]) {
    assert.ok(key)
    assert.equal((await request(key)).status, 401)
  }
  assert.equal((await request(db.key, 'stale')).status, 422)
  const response = await request(db.key)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const data = await response.json()
  assert.equal(data.images.length, 1)
  assert.equal(data.slides.length, 24)
  assert.ok(!JSON.stringify(data).includes('outside.invalid'))

  browser = await launchBrowser()
  const wide = { width: 1280, height: 840 }
  const page = await browser.newPage({ locale: 'ru-RU', viewport: wide, reducedMotion: 'reduce' })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:\/\//, (route) => {
    if (new URL(route.request().url()).origin === db.base) return route.continue()
    errors.push('external request')
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const reader = page.locator('.office-reader')
  const viewport = reader.locator('.pdf-page')
  const rail = reader.getByRole('listbox', { name: 'Миниатюры слайдов' })
  const toggle = button('Миниатюры слайдов')
  const thumb = (index) => rail.getByRole('option', { name: 'Слайд ' + index + ' из 24' })
  const field = page.getByRole('textbox', { name: 'Номер слайда' })
  const at = async (index) => {
    await button(index + ' / 24').waitFor()
    await viewport.locator('[data-slide="' + index + '"]').waitFor()
    if (await rail.isVisible()) await thumb(index).and(rail.locator('[aria-current="page"]')).waitFor()
  }
  const jump = async (index) => {
    await page.locator('button.pdf-number').click()
    await field.fill(String(index))
    await field.press('Enter')
    await at(index)
  }
  const open = async (name) => {
    await button(name).click()
    await button('Читать').click()
  }
  const close = async () => {
    await button('К карточке').click()
    await button('Читать').waitFor()
    await press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  const fits = async () => {
    assert.ok(await page.locator('.card-media').evaluate((node) => node.scrollWidth <= node.clientWidth + 1))
  }

  await page.goto(await db.link())
  await open('Урок.PPTX')
  await at(1)
  await assertPageControls(page)
  await rail.waitFor()
  assert.ok((await rail.boundingBox()).x < (await viewport.boundingBox()).x)
  await page.waitForFunction(() => document.querySelector('.pdf-page .office-frame img')?.naturalWidth === 32)
  assert.equal(await viewport.locator('.office-frame').first().innerText(), 'Глава 1 & тема')
  // Browsing just the rail keeps the reading position.
  await rail.evaluate((node) => {
    node.scrollTop = node.scrollHeight
  })
  await thumb(24).waitFor()
  await at(1)
  await thumb(24).click()
  await at(24)
  assert.ok(await button('Следующий слайд').isDisabled())
  await press('ArrowUp')
  await at(23)
  await press('Home')
  await at(1)
  await press('ArrowRight')
  await at(2)
  await press('PageDown')
  await at(3)
  await button('Текст слайда').click()
  await reader.locator('.office-document').getByText('Глава 3 & тема', { exact: true }).waitFor()
  await button('Текст слайда').click()
  await button('3 / 24').click()
  await field.fill('25')
  await field.press('Enter')
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  await field.press('Escape')
  await at(3)
  await jump(16)
  await viewport.evaluate((el) => {
    const current = el.querySelector('[data-slide="16"]').closest('.pdf-paper')
    el.scrollTop = current.offsetTop + current.offsetHeight + 12
  })
  await at(17)
  await button('Увеличить').click()
  await page.getByText('125%', { exact: true }).waitFor()
  await at(17)
  await toggle.click()
  await rail.waitFor({ state: 'hidden' })
  await at(17)
  await toggle.click()
  await rail.waitFor()
  await at(17)
  await press('z')
  await page.locator('.card-media.card-full').waitFor()
  await at(17)
  await assertPageControls(page)
  await press('Escape')
  await page.locator('.card-media:not(.card-full)').waitFor()
  await at(17)
  await page.setViewportSize({ width: 320, height: 680 })
  await rail.waitFor({ state: 'hidden' })
  await reader.locator('.office-document').getByText('Глава 17 & тема', { exact: true }).waitFor()
  await at(17)
  await assertPageControls(page)
  const narrowWidth = (await viewport.boundingBox()).width
  await toggle.click()
  await rail.waitFor()
  assert.equal((await viewport.boundingBox()).width, narrowWidth)
  await thumb(18).click()
  await rail.waitFor({ state: 'hidden' })
  await at(18)
  await press('ArrowLeft')
  await at(17)
  await page.setViewportSize({ width: 480, height: 740 })
  await assertPageControls(page)
  await page.setViewportSize(wide)
  await rail.waitFor()
  await at(17)
  await page.waitForFunction(() => {
    const list = document.querySelector('.pdf-thumbnails')
    const current = list.querySelector('[aria-current]')
    return (
      current &&
      current.offsetTop >= list.scrollTop - 1 &&
      current.offsetTop + current.offsetHeight <= list.scrollTop + list.clientHeight + 1
    )
  })
  assert.ok((await reader.locator('.office-frame').count()) < 24)
  await close()
  await page.reload()
  await open('Урок.PPTX')
  await at(17)
  await page.getByText('125%', { exact: true }).waitFor()
  await close()

  await open('Задание.docx')
  await reader.getByRole('heading', { name: 'Лес & свет' }).waitFor()
  await reader.getByText('<img src="https://outside.invalid">', { exact: true }).waitFor()
  assert.equal(await reader.locator('img').count(), 1)
  await close()

  await open('Замеры.xlsx')
  const table = reader.locator('tbody')
  await table.getByText('Ель').waitFor()
  assert.deepEqual(await table.locator('tr').first().locator('td').allTextContents(), ['Дуб', '', '7'])
  const search = reader.getByRole('searchbox')
  await search.fill('ель')
  await table.getByText('Дуб').waitFor({ state: 'hidden' })
  await press('Escape')
  await table.getByText('Дуб').waitFor()
  await reader.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Расчёт' }).click()
  await table.getByText('42', { exact: true }).waitFor()
  assert.ok(!(await table.innerText()).includes('40+2'))
  await page.setViewportSize({ width: 320, height: 680 })
  await fits()
  await page.setViewportSize(wide)
  await close()

  await open('Ошибка.docx')
  await page.getByRole('alert').filter({ hasText: 'Не удалось показать содержимое' }).waitFor()
  assert.ok(await button('Сохранить файл').isEnabled())
  await close()
  const after = await db.rpc('state')
  assert.deepEqual(before.items, after.items)
  const original = await fetch(db.base + '/api/media/' + deck.attachment, {
    headers: { Authorization: 'Bearer ' + db.key },
  })
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), files['Урок.PPTX'])
  assert.deepEqual(errors, [])
  console.log(
    'Office reader: local PPTX, DOCX and XLSX, access, files, navigation, text, table and fallback passed.'
  )
} finally {
  await browser?.close()
  await db.stop()
}
