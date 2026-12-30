import assert from 'node:assert/strict'
import { noteBody } from '../showcase-extras.mjs'

export default async function shelf({
  db,
  page,
  B,
  tr,
  code,
  library,
  hold,
  click,
  point,
  drag,
  move,
  wait,
}) {
  const tree = page.locator('.drawer')
  const destination = B('Референсы', tree)
  const folder = library.folders.find((f) => f.name === tr('Референсы')).id
  const grid = page.locator('.mat-grid')
  const titles = ['Освещение с Lumen', 'Туман в хвойном лесу', 'Материалы в Unreal Engine']
  const ids = titles.map((title) => library.items.find((i) => i.title === tr(title)).id)
  const expected = library.items
    .filter((i) => i.folder === folder || ids.includes(i.id))
    .map((i) => i.id)
    .sort()
  const visible = (selector) =>
    grid.locator(selector).evaluateAll((cards) => cards.map((card) => Number(card.dataset.itemid)).sort())

  // Two full rows make the three visual references easy to follow as a group.
  await page.locator('.sort-btn').click()
  await page.getByRole('menuitem', { name: tr('Крупные карточки'), exact: true }).click()
  await page.locator('.density-large .mat-grid').waitFor()
  await destination.waitFor()
  await page.waitForFunction(() => {
    const covers = [...document.querySelectorAll('.mat-grid img')]
    return covers.length === 5 && covers.every((img) => img.naturalWidth > 0)
  })
  assert.equal(await grid.locator('article').count(), 6)
  await page.mouse.move(700, 43)
  await wait(300)
  await hold(1)

  const [hall, forest, materials] = titles.map((title) => B(title, grid))
  await page.keyboard.down('Control')
  try {
    await click(hall, 0.4)
  } finally {
    await page.keyboard.up('Control')
  }
  await hold(0.3)
  await click(forest, 0.4)
  await hold(0.3)
  await click(materials, 0.4)
  assert.deepEqual(await visible('article.selected'), [...ids].sort())
  await hold(0.7)
  await drag(await point(materials, 0.32, 0.35), destination, 1)
  await page.locator('.shelf-selection').waitFor({ state: 'hidden' })
  const message = tr('Перемещено в «{name}»', { name: tr('Референсы') })
  await page.getByText(message, { exact: true }).waitFor()
  const saved = await db.rpc('state')
  assert.deepEqual(
    saved.items
      .filter((i) => i.folder === folder)
      .map((i) => i.id)
      .sort(),
    expected
  )
  await move(destination, 0.1)
  await wait(250)
  await hold(0.7)

  await click(destination, 0.2)
  await page.getByRole('heading', { name: tr('Референсы'), exact: true }).waitFor()
  assert.equal(await destination.getAttribute('aria-current'), 'page')
  assert.deepEqual(await visible('article'), expected)
  await hold(0.75)

  // Use only the localized question, camera instructions and checklist from the sample lesson.
  const lesson = library.items.find((item) => item.title === tr('Освещение с Lumen'))
  const lines = noteBody(library, lesson, code).split('\n')
  const title = lines.find((line) => line.startsWith('> ')).slice(2)
  const tasks = lines.filter((line) => /^- \[[ x]\] /.test(line))
  const intro = title + '\n' + lines[1]
  const body = [intro, ...tasks].join('\n')
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel(tr('Ссылки или заметка'))
  await click(B('Добавить'), 0.75)
  await input.waitFor()
  await hold(0.4)
  await move(await point(input, 0.86, 0.77), 0.4)
  assert.ok(await input.evaluate((el) => document.activeElement === el))
  await page.keyboard.insertText(intro)
  await hold(0.4)
  await page.keyboard.insertText('\n' + tasks.join('\n'))
  assert.equal(await input.inputValue(), body)
  await hold(0.85)
  await click(B('Добавить', dialog), 0.45)
  await dialog.waitFor({ state: 'hidden' })

  const state = await db.rpc('state')
  const added = state.items.filter((item) => !saved.items.some((old) => old.id === item.id))
  assert.equal(added.length, 1)
  assert.equal(added[0].folder, folder)
  assert.equal(added[0].body, body)
  const card = grid.getByRole('button', { name: title, exact: true })
  await card.waitFor()
  await hold(0.8)
  await click(card, 0.55)
  await dialog.locator('.detail-title').waitFor()
  assert.equal(await dialog.locator('.detail-title').innerText(), title)
  assert.deepEqual(
    await dialog.locator('.task-text').allInnerTexts(),
    tasks.map((line) => line.slice(6))
  )
  await move(await point(dialog, 0.55, 0.8), 0.35)
  await hold(1.7)
}
