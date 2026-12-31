import { launchBrowser, pasteText } from './browser.mjs'
import { inspectFiles } from './reader.mjs'
import { start, fresh, wait, result, dir } from './fixture.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const server = await start(await fresh())
const browser = await launchBrowser()
let page
const errors = []
async function shot(name) {
  await page.evaluate(() => document.fonts.ready)
  await wait(300)
  await page.screenshot({ path: path.join(result, name + '.png') })
}
try {
  await server.rpc('previews', { done: false })
  const ctx = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width: 1250, height: 840 },
    reducedMotion: 'reduce',
  })
  page = await ctx.newPage()
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  page.setDefaultTimeout(4500)
  await page.goto(server.url)
  const B = (name) => page.getByRole('button', { name, exact: true })
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const key = (k) => page.keyboard.press(k)
  const submit = async (name) => {
    await dialog.getByRole('button', { name, exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
  }
  const paste = (text) => pasteText(page, text)
  const state = () => server.rpc('state')
  await B('Создать проект').first().waitFor()
  await shot('welcome')
  // Hold the fifth cover to expose an intermediate revision. Focus and live
  // updates must not replace the welcome screen with a half-built example.
  const gate = Promise.withResolvers()
  await page.route(
    '**/examples/hall.jpg',
    async (route) => {
      await gate.promise
      await route.continue()
    },
    { times: 1 }
  )
  const held = page.waitForRequest('**/examples/hall.jpg')
  await B('Попробовать на примере Unreal Engine').click()
  await held
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await wait(180)
    assert.equal((await state()).items.length, 5)
    assert.equal(await page.locator('.material').count(), 0, 'Partial example appeared on the shelf')
  } finally {
    gate.resolve()
  }
  await B('Освещение с Lumen').waitFor()
  assert.equal((await state()).steps.length, 3)
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('.preview img')].length >= 5 &&
      [...document.querySelectorAll('.preview img')].every((i) => i.naturalWidth > 0)
  )
  await shot('shelf')
  assert.equal((await state()).items.length, 6)
  await B('Список').click()
  await shot('list')
  await B('Полка').click()
  await B('Освещение с Lumen').click()
  await B('Увеличить изображение').click()
  await B('100%').click()
  await page.locator('.image-viewer .actual').waitFor()
  const art = page.waitForEvent('download')
  await B('Сохранить изображение').click()
  const cover = await art
  assert.equal(cover.suggestedFilename(), 'Освещение с Lumen.jpg')
  assert.deepEqual(
    await fs.readFile(await cover.path()),
    await fs.readFile(path.join(dir, 'public/examples/hall.jpg'))
  )
  await B('Вписать').click()
  await key('Escape')
  await dialog.getByRole('button', { name: 'Добавить заметку' }).click()
  await dialog.locator('textarea').fill('Сравнить отражения на мокром асфальте')
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await dialog.locator('.detail-text').getByText('Сравнить отражения на мокром асфальте').waitFor()
  await key('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await B('На сегодня').first().click()
  await page.locator('.study-main').waitFor()
  await shot('study')
  await B('Изучено').click()
  await page.locator('.study-main h2').getByText('Туман в хвойном лесу').waitFor()
  assert.equal((await state()).steps.filter((s) => s.done).length, 1)
  await B('Изменить шаг · Туман в хвойном лесу').click()
  await menu('Ниже').click()
  await wait(300)
  assert.equal((await state()).steps.at(-1).item, 6)
  await B('Выбрать с полки').click()
  await dialog.getByLabel('Поиск материалов').fill('рассвет')
  await dialog.getByRole('button', { name: /^Холодный рассвет\s+Заметка/ }).click()
  await dialog.getByLabel('Поиск материалов').fill('blueprints')
  await dialog.getByRole('button', { name: /^Графы и события в Blueprints\s+dev\.epicgames\.com/ }).click()
  await submit('Добавить · 2')
  assert.deepEqual(
    (await state()).steps.slice(-2).map((s) => s.item),
    [2, 1]
  )
  await B('Polka · Библиотека и проекты').click()
  await page.locator('.nav-row').filter({ hasText: 'Все материалы' }).click()
  if (await B('Скрыть панель').count()) await B('Скрыть панель').click()
  await page.locator('.folder-bar').getByRole('button', { name: 'Новый проект', exact: true }).click()
  await dialog.getByLabel('Название').fill('Мой проект')
  await submit('Создать')
  await B('Новая подпапка').click()
  await dialog.getByLabel('Название').fill('Уроки')
  await submit('Создать')
  await paste(Array.from({ length: 12 }, (_, i) => 'https://example.org/ref' + (i % 10)).join('\n'))
  await page.locator('[data-itemid="16"]').waitFor()
  assert.equal((await state()).items.length, 16)
  await paste('Моя запись\nhttps://example.org/notes\nдлинное название')
  await B('Моя запись').waitFor()
  await B('Добавить').click()
  await dialog.locator('input[type=file]').setInputFiles([
    {
      name: 'polka.png',
      mimeType: 'image/png',
      buffer: await fs.readFile(path.join(dir, 'assets/polka.png')),
    },
    { name: 'Пример.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.6\n%%EOF') },
  ])
  await page.waitForFunction(() => document.querySelector('[role=dialog] img')?.naturalWidth > 0)
  assert.equal((await state()).items.length, 17)
  await submit('Добавить · 2')
  await B('Пример.pdf').waitFor()
  assert.equal((await state()).items.length, 19)
  await B('Пример.pdf').click()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Сохранить файл' }).click()
  const saved = await download
  assert.equal(saved.suggestedFilename(), 'Пример.pdf')
  await key('Escape')
  await B('Действия · Пример.pdf').click()
  await menu('В корзину').click()
  await page.locator('.material').filter({ hasText: 'Пример.pdf' }).waitFor({ state: 'detached' })
  assert.equal((await state()).items.filter((i) => i.trashed).length, 1)
  await B('Главное меню').click()
  await menu('Корзина').click()
  await B('Пример.pdf').click()
  await submit('Восстановить')
  await B('Назад').click()
  await key('ControlOrMeta+k')
  await page.locator('.quick-search input').fill('МОКРОМ АСФАЛЬТЕ')
  await wait(200)
  assert.equal(await page.locator('.material').count(), 1)
  await key('Escape')
  await B('Главное меню').click()
  await menu('Настройки').click()
  await dialog.getByRole('button', { name: 'Тёмная', exact: true }).click()
  await shot('settings')
  await B('Резервная копия').click()
  const backup = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Сохранить ZIP' }).click()
  await (await backup).saveAs(path.join(server.root, 'export.zip'))
  assert.ok((await fs.stat(path.join(server.root, 'export.zip'))).size > 50000)
  await key('Escape')
  await page.reload()
  await B('Unreal Engine').click()
  await B('Свет и атмосфера').click()
  await shot('dark')
  for (const w of [360, 390, 768, 1024]) {
    await page.setViewportSize({ width: w, height: 820 })
    await wait(100)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      'overflow ' + w
    )
    if (w === 390) await shot('mobile')
  }
  await B('Главное меню').click()
  await menu('Пакетный ввод').click()
  await dialog.locator('textarea').fill('https://example.org/1\nhttps://example.org/2\nhttps://example.org/3')
  await dialog.getByRole('checkbox').nth(1).click()
  await dialog.getByRole('button', { name: 'Сохранить · 2' }).waitFor()
  await key('ControlOrMeta+Enter')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await state()).items.length, 21)
  const p2 = await ctx.newPage()
  await p2.goto(server.base)
  await p2.locator('.material').first().waitFor()
  await server.rpc('add', { items: [{ body: 'Проверка двух окон' }], folder: (await state()).folders[1].id })
  await p2.getByRole('button', { name: 'Проверка двух окон', exact: true }).waitFor({ timeout: 7500 })
  await p2.close()
  await page.setViewportSize({ width: 1150, height: 820 })
  await inspectFiles(page, 'web')
  assert.deepEqual(errors, [])
  console.log(
    'UI PASS · desktop/mobile, both themes, folders, 10 + 2 links, pasted note, png/pdf, plans, order, edit, search, trash, restore, ZIP, shared client'
  )
} catch (err) {
  if (page) {
    await shot('problem')
    console.log((await page.locator('body').innerText()).slice(0, 1000))
  }
  throw err
} finally {
  await browser.close()
  await server.stop()
}
