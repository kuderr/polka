import assert from 'node:assert/strict'
import { noteBody } from '../showcase-extras.mjs'

export default async function detail({ db, page, B, tr, code, library, hold, point, click, move, wait }) {
  const lesson = library.items.find((item) => item.title === tr('Освещение с Lumen'))
  const related = library.items.find((item) => item.title === tr('Туман в хвойном лесу'))
  const body = noteBody(library, lesson, code)
  await db.rpc('edit', { id: lesson.id, title: lesson.title, version: lesson.updated, body })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await B('Освещение с Lumen').click()

  const dialog = page.getByRole('dialog')
  const tasks = dialog.getByRole('checkbox')
  const progress = dialog.locator('.extra-total').first()
  async function showLesson() {
    await dialog.locator('.note-markdown blockquote').waitFor()
    await tasks.nth(2).waitFor()
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.detail-shell img')]
      return images.length === 4 && images.every((image) => image.naturalWidth > 0)
    })
    assert.equal(await dialog.locator('.detail-title').innerText(), lesson.title)
    await wait(250)
  }

  await showLesson()
  assert.equal(await progress.innerText(), '1/3')
  await hold(1)
  await click(tasks.nth(1), 0.6)
  await dialog.getByRole('checkbox', { checked: true }).nth(1).waitFor()
  assert.equal(await progress.innerText(), '2/3')
  const checked = await point(tasks.nth(1))
  await move({ x: checked.x - 26, y: checked.y + 38 }, 0.3)
  await hold(0.9)

  const link = dialog.locator('.resource-main').filter({ hasText: related.title })
  await click(link, 0.6)
  await B('Назад', dialog).waitFor()
  assert.equal(await dialog.locator('.detail-title').innerText(), related.title)
  await dialog.locator('.card-cover img[src]').evaluate((img) => img.decode())
  await wait(250)
  await hold(1.3)

  await click(B('Назад', dialog), 0.9)
  await showLesson()
  assert.ok(await tasks.nth(1).isChecked())
  const saved = (await db.rpc('state')).items.find((item) => item.id === lesson.id)
  assert.equal(saved.body, body.replace('- [ ] ', '- [x] '))
  await move({ x: 700, y: 43 }, 0.5)
  await hold(1.5)
}
