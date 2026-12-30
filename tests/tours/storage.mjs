import assert from 'node:assert/strict'

export default async function storage({ db, page, B, tr, hold, click, move, point, wait }) {
  const root = 'C:\\Users\\Demo\\AppData\\Local\\Polka\\Library'
  const files = root + '\\files'
  const demo = await page.evaluate(async () => {
    const { root, files } = await window.__TAURI_INTERNALS__.invoke('bootstrap')
    return { root, files }
  })
  assert.deepEqual(demo, { root, files })
  const settings = page.getByRole('dialog')
  const library = B('Библиотека', settings)
  const backup = B('Резервная копия', settings)
  const save = B('Сохранить ZIP', settings)

  await hold(1)
  await click(B('Настройки', page.locator('.drawer')), 0.6)
  await library.waitFor()
  await wait(250)
  await hold(0.6)
  await click(library, 0.6)
  await settings.getByText(files, { exact: true }).waitFor()
  await B('Выбрать папку', settings).waitFor()
  assert.equal(await library.getAttribute('aria-current'), 'page')
  const text = await settings.innerText()
  for (const secret of [db.key, db.clip, db.root]) assert.ok(!text.includes(secret))
  await wait(250)
  await hold(0.8)
  await move(B('Открыть папку с файлами', settings))
  await page.getByRole('tooltip', { name: tr('Открыть папку с файлами') }).waitFor()
  await wait(180)
  await hold(1.4)

  await click(backup)
  await save.waitFor()
  assert.equal(await backup.getAttribute('aria-current'), 'page')
  assert.ok(await save.isEnabled())
  assert.ok(await B('Восстановить', settings).isDisabled())
  await wait(250)
  // Point out the command without opening a native save dialog.
  await move(await point(save, 0.91, 0.72))
  await hold(1.5)
}
