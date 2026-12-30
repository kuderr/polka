import assert from 'node:assert/strict'

// The recording stays offline. Save the original demo artwork and translated
// titles through the same endpoints used when editing a card in Polka.
async function applyExample(db, item, source) {
  const headers = { Authorization: 'Bearer ' + db.key }
  const image = await fetch(db.base + '/api/media/' + source.originalCover, { headers, redirect: 'error' })
  assert.ok(image.ok)
  await db.rpc('edit', { id: item.id, version: item.updated, title: source.title, body: source.body })
  const upload = await fetch(db.base + '/api/file?name=example.jpg&folder=0&plan=0&cover=' + item.id, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    body: await image.arrayBuffer(),
    redirect: 'error',
  })
  assert.ok(upload.ok)
}

export default async function capture({
  db,
  page,
  B,
  tr,
  library,
  scope,
  hold,
  click,
  wait,
  move,
  point,
  drag,
}) {
  const examples = ['Материалы в Unreal Engine', 'Освещение с Lumen', 'Туман в хвойном лесу'].map((title) =>
    library.items.find((item) => item.title === tr(title))
  )
  const links = examples.map((item) => item.url)
  const batch = [...links, links[0]]
  const dialog = page.getByRole('dialog')
  const input = dialog.getByLabel(tr('Ссылки или заметка'))
  const save = dialog.getByRole('button', { name: `${tr('Добавить')} · ${batch.length}`, exact: true })
  assert.equal(library.previews, false)
  assert.ok(examples.every((item) => item.originalCover && item.cover && item.url))
  // Set aside the three existing samples in this disposable library so that
  // the user action creates three new cards and exactly one duplicate.
  await db.rpc('trash', { ids: examples.map((item) => item.id), trashed: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  for (const item of examples)
    await page.locator(`article[data-itemid="${item.id}"]`).waitFor({ state: 'hidden' })
  await wait(300)

  await hold(1)
  await click(B('Добавить'), 0.6)
  await input.waitFor()
  await wait(240)
  await hold(0.7)
  // Give the four documentation URLs enough room to wrap in the real input.
  const corner = await point(input, 0.99, 0.97)
  await drag(corner, { x: corner.x, y: corner.y + 170 }, 0.5)
  assert.ok(await input.evaluate((el) => el === document.activeElement))
  // Insert the complete list in one action without accessing the system clipboard.
  await page.keyboard.insertText(batch.join('\n'))
  await save.waitFor()
  assert.ok(await input.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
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
  await Promise.all(
    added.map((item) =>
      applyExample(
        db,
        item,
        examples.find((sample) => sample.url === item.url)
      )
    )
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const saved = await db.rpc('state')
  for (const item of added) {
    assert.equal(item.folder, scope)
    const sample = examples.find((original) => original.url === item.url)
    const card = saved.items.find((current) => current.id === item.id)
    assert.equal(card.title, sample.title)
    assert.equal(card.cover, sample.cover)
    assert.equal(card.originalCover, sample.originalCover)
    const article = page.locator(`article[data-itemid="${item.id}"]`)
    await article.getByText(sample.title, { exact: true }).waitFor()
    await page.waitForFunction((id) => {
      const image = document.querySelector(`article[data-itemid="${id}"] img`)
      return image?.complete && image.naturalWidth > 0 && image.getBoundingClientRect().bottom < innerHeight
    }, item.id)
  }
  await wait(350)
  await move(await point(toast, 0.12, 0.85), 0.6)
  await hold(1.5)
}
