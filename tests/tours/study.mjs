import assert from 'node:assert/strict'

export default async function study({ db, page, B, tr, hold, click, point, move, wait }) {
  const main = page.locator('.study-main')
  const queue = page.locator('.study-side')
  const remaining = (count) => queue.getByText(tr('Осталось {count}', { count }), { exact: true })
  async function checkStep(title, left) {
    await main.getByRole('heading', { name: tr(title), exact: true }).waitFor()
    await remaining(left).waitFor()
    assert.equal(await queue.locator('.study-row.active .mat-title').innerText(), tr(title))
    assert.equal(await queue.getByRole('checkbox', { checked: true }).count(), 3 - left)
    await main.locator('.study-cover img').evaluate((image) => image.decode())
  }

  await B('На сегодня', page.locator('.drawer')).click()
  await checkStep('Освещение с Lumen', 3)
  // Restore the recorder's starting point after the unrecorded navigation click.
  await page.mouse.move(700, 43)
  await wait(250)
  await hold(1)
  await click(B('Изучено', main), 1)
  await checkStep('Туман в хвойном лесу', 2)
  await hold(0.9)
  await move(await point(remaining(2), 0.3, 1.2), 0.9)
  await hold(1.5)

  const { steps, items } = await db.rpc('state')
  const completed = steps.filter((step) => step.done)
  assert.equal(completed.length, 1)
  assert.equal(items.find((item) => item.id === completed[0].item).title, tr('Освещение с Lumen'))
}
