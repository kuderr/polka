import assert from 'node:assert/strict'

export default async function focus({ page, B, entry, hold, click, drag, press, move, wait }) {
  const cards = page.locator('.node-card')
  const edges = page.locator('.react-flow__edge')
  const note = page.locator('.node-note[data-id="planes"]')
  const toolbar = page.locator('.board-focus[role="toolbar"]')
  const ids = (nodes) => nodes.evaluateAll((els) => els.map((el) => el.dataset.id).sort())

  await entry.click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.node-card img')].filter((img) => img.naturalWidth).length === 4
  )
  await B('Вместить доску').click()
  await wait(350)
  await hold(1)
  await click(note, 0.4)
  await page.locator('.node-note.selected[data-id="planes"]').waitFor()
  await wait(230)
  await hold(0.6)
  await click(B('Фокус', page.locator('.board-options')))
  await toolbar.waitFor()
  await wait(300)
  assert.equal(await B('Соседи', toolbar).getAttribute('aria-pressed'), 'true')

  // Bring the dimmed row fully into view after the board centers the selection.
  const box = await page.locator('.work-area').boundingBox()
  const x = box.x + box.width * 0.7
  await drag({ x, y: box.y + 215 }, { x, y: box.y + 113 }, 0.5)
  assert.deepEqual(await ids(page.locator('.node-card.outside-focus')), ['materials', 'warm'])
  assert.deepEqual(await ids(page.locator('.node-note.outside-focus')), ['light'])
  assert.deepEqual(await ids(page.locator('.react-flow__edge:not(.outside-focus)')), ['a', 'c'])
  assert.ok(
    await cards.evaluateAll((els) => els.every((el) => el.getBoundingClientRect().bottom <= innerHeight))
  )
  await hold(1)

  await click(B('Скрыть остальные', toolbar), 0.4)
  await B('Приглушить остальные', toolbar).waitFor()
  assert.deepEqual(await ids(cards), ['cold', 'lumen'])
  assert.deepEqual(await ids(edges), ['a', 'c'])
  await wait(230)
  await hold(0.8)
  await click(B('Выйти из фокуса', toolbar), 0.2)
  await toolbar.waitFor({ state: 'hidden' })
  await press('Escape')
  await move({ x: 700, y: 43 }, 0.3)
  assert.equal(await cards.count(), 4)
  assert.equal(await edges.count(), 6)
  assert.equal(await page.locator('.outside-focus').count(), 0)
  await hold(1.5)
}
