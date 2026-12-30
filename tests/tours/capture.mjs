import assert from 'node:assert/strict'

export default async function capture({ db, page, B, tr, library, scope, hold, click, wait, move, point }) {
  const links = [
    'https://dev.epicgames.com/community/learning',
    'https://polyhaven.com/hdris',
    'https://ambientcg.com/list?type=HDRI',
  ]
  const batch = [...links, links[1]]
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel(tr('Ссылки или заметка'))
  const save = dialog.getByRole('button', { name: `${tr('Добавить')} · ${batch.length}`, exact: true })
  assert.equal(library.previews, false)

  await hold(1)
  await click(B('Добавить'), 0.6)
  await input.waitFor()
  await wait(240)
  await hold(0.7)
  await move(await point(input, 0.8, 0.8))
  assert.ok(await input.evaluate((el) => el === document.activeElement))
  // Insert the complete list in one action without accessing the system clipboard.
  await page.keyboard.insertText(batch.join('\n'))
  await save.waitFor()
  await wait(200)
  await hold(1.4)
  await click(save, 0.55)
  await dialog.waitFor({ state: 'hidden' })

  const message = `${tr('Добавлено ·')} ${links.length} · ${tr('Повторов {count}', { count: 1 })}`
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: message })
  await toast.waitFor()
  const state = await db.rpc('state')
  const added = state.items.filter((item) => !library.items.some((old) => old.id === item.id))
  assert.deepEqual(added.map((item) => item.url).sort(), [...links].sort())
  for (const item of added) {
    assert.equal(item.folder, scope)
    await page.locator(`article[data-itemid="${item.id}"]`).waitFor()
  }
  await wait(350)
  await move(await point(toast, 0.12, 0.85), 0.6)
  await hold(1.5)
}
