import assert from 'node:assert/strict'
import { wait, result } from './fixture.mjs'
import path from 'node:path'
export async function uploadFile(db, name, body, folder = 0) {
  const query = new URLSearchParams({ name, folder })
  const response = await fetch(db.base + '/api/file?' + query, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
    body,
  })
  assert.ok(response.ok)
  return (await response.json()).ids[0]
}

export async function assertPageControls(page) {
  const layout = await page.locator('.card-media:has(.pdf-toolbar)').evaluate((dialog) => {
    const rect = (selector) => dialog.querySelector(selector).getBoundingClientRect()
    const back = rect('.reader-actions > button:first-child')
    const save = rect('.reader-actions > button:last-child')
    const navigation = rect('.reader-navigation > .pdf-toolbar')
    const view = rect('.pdf-view')
    return {
      fits: dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1,
      header: ['.pdf-toggle', '.card-screen-toggle', '.office-text-toggle'].every(
        (selector) => !dialog.querySelector(selector) || rect(selector).bottom <= view.top
      ),
      readingArea: view.height > dialog.getBoundingClientRect().height / 2,
      footer: navigation.top >= view.bottom && back.top >= view.bottom && save.top >= view.bottom,
      centered: Math.abs(navigation.left + navigation.right - view.left - view.right) <= 2,
      separate:
        window.innerWidth < 440
          ? navigation.bottom <= back.top && back.right <= save.left
          : back.right <= navigation.left &&
            navigation.right <= save.left &&
            Math.abs(navigation.top + navigation.bottom - back.top - back.bottom) <= 2,
    }
  })
  assert.deepEqual(layout, {
    fits: true,
    header: true,
    readingArea: true,
    footer: true,
    centered: true,
    separate: true,
  })
}

export function twoPages() {
  return pdfPages(2)
}

export function pdfPages(count, size = () => '400 300') {
  const pages = Array.from({ length: count }, (_, i) => i + 1)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + pages.map((n) => n + 2 + ' 0 R').join(' ') + '] /Count ' + count + ' >>',
    ...pages.map(
      (n) =>
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        size(n) +
        '] /Resources << >> /Contents ' +
        (3 + count + (n % 2)) +
        ' 0 R >>'
    ),
    ...['0.9 0.4 0.2 rg 50 50 300 200 re f', '0.12 0.6 0.4 rg 50 50 300 200 re f'].map(
      (v) => '<< /Length ' + v.length + ' >>\nstream\n' + v + '\nendstream'
    ),
  ]
  let text = '%PDF-1.6\n'
  const offsets = []
  for (let i = 0; i < objects.length; i++) {
    offsets.push(text.length)
    text += i + 1 + ' 0 obj\n' + objects[i] + '\nendobj\n'
  }
  const cursor = text.length
  text += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const n of offsets) text += String(n).padStart(10, '0') + ' 00000 n \n'
  text += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + cursor + '\n%%EOF\n'
  return Buffer.from(text)
}
export async function inspectFiles(page, name) {
  const b = (s) => page.getByRole('button', { name: s, exact: true })
  const diag = page.getByRole('dialog')
  await b('Добавить').click()
  const note = 'Кириллица — работает\n<script>throw Error("never")</script>'
  await diag.locator('input[type=file]').setInputFiles([
    { name: 'Полка.pdf', mimeType: 'application/pdf', buffer: twoPages() },
    { name: 'Задача.txt', mimeType: 'text/plain', buffer: Buffer.from(note) },
  ])
  await diag.getByRole('button', { name: 'Добавить · 2' }).click()
  await b('Полка.pdf').click()
  await b('Открыть PDF').click()
  const color = () =>
    page
      .locator('.pdf-page canvas[data-current]')
      .evaluate((c) =>
        Array.from(c.getContext('2d').getImageData((c.width / 2) | 0, (c.height / 2) | 0, 1, 1).data)
      )
  const painted = async () => page.locator('.pdf-page[aria-busy=false]').waitFor({ timeout: 11000 })
  await painted()
  let [r, g] = await color()
  assert.ok(g > r)
  await b('Следующая страница').click()
  await diag.getByText('2 / 2', { exact: true }).waitFor()
  await painted()
  await wait(150)
  ;[r, g] = await color()
  assert.ok(r > g)
  await b('Увеличить').click()
  await diag.getByText('125%').waitFor()
  await painted()
  await page.screenshot({ path: path.join(result, name + '-pdf.png') })
  await b('К карточке').click()
  await diag.getByText('Стр. 2 из 2 · 125%', { exact: true }).waitFor()
  assert.ok(await b('Открыть PDF').evaluate((el) => el === document.activeElement))
  await page.keyboard.press('Escape')
  await b('Полка.pdf').press('Enter')
  await b('Открыть PDF').press('Enter')
  await painted()
  await diag.getByText('2 / 2', { exact: true }).waitFor()
  await diag.getByText('125%').waitFor()
  ;[r, g] = await color()
  assert.ok(r > g)
  await page.keyboard.press('Escape')
  await b('Открыть PDF').waitFor()
  await page.keyboard.press('Escape')
  await b('Задача.txt').click()
  await b('Читать').click()
  await diag.locator('pre').waitFor()
  assert.equal(await diag.locator('pre').textContent(), note)
  assert.equal(await diag.locator('script').count(), 0)
  await page.keyboard.press('Escape')
  await b('Читать').waitFor()
  await page.keyboard.press('Escape')
  await diag.waitFor({ state: 'hidden' })
  console.log('READER PASS', name, '· two PDF pages, restored page, zoom, focus and inert Cyrillic text')
}
