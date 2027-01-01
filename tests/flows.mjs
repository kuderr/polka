import { dragTo, launchBrowser, pasteText } from './browser.mjs'
import { start, fresh, wait, result, dir } from './fixture.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const profile = await fresh()
let app = await start(profile)
const browser = await launchBrowser()
const page = await browser.newPage({
  locale: 'ru-RU',
  viewport: { width: 1090, height: 770 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(5800)
const B = (name) => page.getByRole('button', { name, exact: true })
const menu = (name) => page.getByRole('menuitem', { name, exact: true })
const dialog = page.getByRole('dialog')
const K = (key) => page.keyboard.press(key)
const state = () => app.rpc('state')
const seen = async (fn) => {
  for (let i = 0; i < 80; i++) {
    if (await fn(await state())) return
    await wait(80)
  }
  throw Error('Missing expected state: ' + fn)
}
const setText = async (t) => {
  const input = dialog.getByLabel('Ссылки или заметка')
  await input.fill(t)
}
const save = async () => {
  await dialog.getByRole('button', { name: 'Добавить', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
}
const paste = (text) => pasteText(page, text)
const err = []
page.on('pageerror', (e) => err.push(e.message))
try {
  await app.rpc('previews', { done: false })
  const project = (await app.rpc('folder', { name: 'Референсы' })).id
  const other = (await app.rpc('folder', { name: 'Вторая папка' })).id
  await app.rpc('add', { items: [{ body: 'Заметка раз' }, { body: 'Заметка два' }] })
  await page.goto(app.url)
  await B('Заметка раз').waitFor()
  const data = await page.evaluateHandle(() => {
    const t = new DataTransfer()
    t.setData('text/uri-list', '#comment\r\nhttps://example.net/page?x=3\r\n')
    return t
  })
  await B('Референсы').dispatchEvent('dragover', { dataTransfer: data })
  await B('Референсы').dispatchEvent('drop', { dataTransfer: data })
  await seen((v) => v.items[0]?.folder === project)
  await B('Референсы').click()
  await B('example.net').click()
  await B('Добавить заметку').click()
  await dialog.getByLabel('Название').fill('Сцена и свет')
  await dialog.getByLabel('Ссылка').fill('javascript:alert(1)')
  assert.ok(await B('Сохранить').isDisabled())
  await dialog.getByLabel('Ссылка').fill('https://example.net/fixed?utm_source=material')
  await dialog.locator('textarea').fill('Читать [оригинал](https://example.net/detail)')
  await B('Сохранить').click()
  await dialog.getByRole('button', { name: 'оригинал', exact: true }).waitFor()
  await K('Escape')
  assert.equal((await state()).items[0].url, 'https://example.net/fixed?utm_source=material')
  await B('Назад').click()
  await paste('https://example.net/fixed')
  await page.getByText('Уже на полке', { exact: true }).waitFor()
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Открыть', exact: true }).click()
  await dialog.getByRole('heading', { name: 'Сцена и свет' }).waitFor()
  await dialog.locator('input[aria-label="Обложка"]').setInputFiles(path.join(dir, 'assets/polka.png'))
  await dialog.locator('.zoomable img').waitFor()
  await seen((v) => v.items[0].originalCover?.length === 64)
  await K('Escape')
  await K('ControlOrMeta+k')
  await page.locator('.quick-search input').fill('сЦЕна свет')
  await K('Enter')
  await dialog.getByRole('heading', { name: 'Сцена и свет' }).waitFor()
  await K('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await K('Escape')
  await B('Заметка раз').click({ modifiers: ['ControlOrMeta'] })
  await B('Заметка два').click()
  await page.locator('.selection').getByRole('button', { name: 'Переместить' }).click()
  await dialog.getByRole('button', { name: 'Вторая папка' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await seen((v) => v.items.filter((i) => i.folder === other).length === 2)
  await B('Вторая папка').click()
  await B('Действия с папкой').click()
  await menu('Переименовать или перенести').click()
  await dialog.getByLabel('Название').fill('Тексты')
  await B('Сохранить').click()
  await page.getByRole('heading', { name: 'Тексты' }).waitFor()
  await B('Действия с папкой').click()
  await menu('Удалить папку').click()
  await dialog.getByRole('button', { name: 'Удалить', exact: true }).click()
  await seen((v) => v.folders.length === 1 && v.items.filter((i) => i.folder === 0).length === 2)
  await dialog.waitFor({ state: 'hidden' })
  await paste('Быстрая первая заметка')
  await B('Быстрая первая заметка').waitFor()
  await K('ControlOrMeta+n')
  await setText('Текст сохранится после восстановления связи')
  await page.route('**/api/rpc', (r) => r.abort('failed'))
  await dialog.getByRole('button', { name: 'Добавить', exact: true }).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await dialog.locator('textarea').inputValue(), 'Текст сохранится после восстановления связи')
  await page.unroute('**/api/rpc')
  await save()
  await B('Текст сохранится после восстановления связи').waitFor()
  await page
    .locator('[data-sonner-toast][data-front=true]')
    .getByRole('button', { name: 'В папку', exact: true })
    .click()
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('[data-sonner-toast]:not([data-removed=true]) button')].some(
        (b) => b.textContent === 'В папку'
      )
  )
  await dialog.getByRole('button', { name: 'Референсы', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await seen((v) => v.items[0].folder === project)
  assert.equal((await state()).items.find((i) => i.body === 'Быстрая первая заметка').folder, 0)
  await B('Главное меню').click()
  await menu('Новый список').click()
  await dialog.getByLabel('Название').fill('Первый план')
  await B('Создать').click()
  await B('Выбрать с полки').click()
  await dialog.getByRole('button', { name: 'Сцена и свет' }).click()
  await dialog.getByRole('button', { name: 'Заметка раз' }).click()
  await dialog.getByRole('button', { name: 'Добавить · 2' }).click()
  await page.locator('.study-main h2').getByText('Сцена и свет').waitFor()
  const step = (title) => page.locator('.study-row').filter({ hasText: title })
  const order = (await state()).steps.map((s) => s.item)
  await dragTo(step('Заметка раз'), step('Сцена и свет'))
  await seen((s) => s.steps[0]?.item === order[1])
  await page.locator('.study-main h2').getByText('Заметка раз').waitFor()
  await dragTo(step('Сцена и свет'), step('Заметка раз'))
  await seen((s) => s.steps[0]?.item === order[0])
  await page.locator('.study-main h2').getByText('Сцена и свет').waitFor()
  assert.deepEqual(
    (await state()).steps.map((s) => s.item),
    order
  )
  await B('Изучено').click()
  await page.locator('.study-main h2').getByText('Заметка раз').waitFor()
  const port = app.port
  await app.stop()
  app = await start(profile, port)
  await page.reload()
  await page.locator('.study-main h2').getByText('Заметка раз').waitFor()
  assert.equal((await state()).steps[0].done, 1)
  assert.deepEqual(err, [])
  console.log(
    'FLOWS PASS · URL drop, corrected link, duplicate reveal, cover, keyboard selection, batch move, folder removal, failed write and retry, drag steps, custom plan resumes after restart'
  )
} catch (e) {
  await page.screenshot({ path: path.join(result, 'flow-error.png') })
  console.log((await page.locator('body').innerText()).slice(0, 480))
  throw e
} finally {
  await browser.close()
  await app.stop()
}
