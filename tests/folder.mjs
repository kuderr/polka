// Real browser and library. Stub only the native dialog and folder transport,
// which have separate end-to-end coverage in the Rust suite.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, result, start } from './fixture.mjs'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'

const db = await start(await fresh())
const browser = await launchBrowser()
const errors = []
let page
const dialog = () => page.getByRole('dialog')
const button = (label, root = dialog()) => root.getByRole('button', { name: tr(label), exact: true })
const shot = (label) => page.screenshot({ path: path.join(result, 'folder-' + label + '.png') })
async function settings() {
  await button('Попробовать на примере Unreal Engine', page).waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  await button('Библиотека').click()
}
async function fit() {
  const clipped = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.settings, .settings-page, .folder-sync, .folder-sync button, .sync-conflict, .sync-version'
      ),
    ]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      .map((el) => [el.className, el.scrollWidth - el.clientWidth])
  )
  assert.deepEqual(clipped, [])
}
async function desktop(language, width) {
  await chooseLanguage(language, false)
  page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce', viewport: { width, height: 820 } })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(
    ({ key, base, language }) => {
      localStorage.setItem('polka.language', language)
      window.isTauri = true
      window.calls = []
      window.step = 'cancel'
      let saved = { state: 'off' }
      const path = 'D:\\Cloud\\' + 'Long local folder '.repeat(3) + 'クラウド📚\\' + 'a'.repeat(65)
      const updated = Date.now()
      const conflict = {
        state: 'conflict',
        path,
        versions: [
          { id: 'ba84876b9', local: true, updated, items: 38 },
          { id: '328946dfa', local: false, updated: updated - 10000000, items: 46 },
        ],
      }
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        invoke: async (command, args) => {
          if (command === 'bootstrap') return { base, key, root: 'D:\\Local' }
          if (command === 'sync_folder') {
            window.calls.push(args)
            if (args.action === 'status') return saved
            if (args.action === 'disconnect') return (saved = { state: 'off' })
            if (args.action === 'connect' && window.step === 'cancel') return null
            if (window.step === 'missing') throw 'folder_missing'
            if (window.step === 'unsupported') throw 'unsupported'
            if (window.step === 'changed' && args.action === 'resolve') throw 'conflict_changed'
            if (window.step === 'resolve' && args.action === 'resolve') {
              if (args.id !== '328946dfa' || !args.allowPull) throw Error('unexpected branch')
              saved = { state: 'ready', updated, path, backups: 'D:\\Local\\sync-conflicts' }
              return { ...saved, state: 'changed' }
            }
            if (window.step === 'conflict') return (saved = conflict)
            if (window.step === 'waiting') return (saved = { state: 'waiting', path })
            return saved
          }
          if (command === 'can_switch') return true
          if (command === 'reference_shortcut') return 'available'
          if (command === 'set_language' || command.startsWith('plugin:')) return 1
          throw Error('Unexpected native call ' + command)
        },
      }
    },
    { base: db.base, key: db.key, language }
  )
  await page.goto(db.base)
  await settings()
  await button('Выбрать папку').waitFor()
}
const step = (value) =>
  page.evaluate((value) => {
    window.step = value
  }, value)
try {
  page = await browser.newPage({ locale: 'ru-RU', reducedMotion: 'reduce' })
  await page.goto(db.url)
  await settings()
  assert.equal(await dialog().locator('.folder-sync').count(), 0)
  await page.close()
  for (const language of Object.keys(languages)) {
    await desktop(language, language === 'ru' ? 1220 : 360)
    if (language === 'ru') {
      await shot('initial')
      await button('Выбрать папку').click()
      await page.waitForFunction(() => window.calls.some((c) => c.action === 'connect'))
      assert.equal(await button('Выбрать папку').isVisible(), true)
    }
    await step('conflict')
    await button('Выбрать папку').click()
    const selected = button('Применить выбранную версию')
    await selected.waitFor()
    assert.equal(await selected.isDisabled(), true)
    await dialog().locator('.sync-version').last().click()
    assert.equal(await selected.isEnabled(), true)
    await fit()
    if (language === 'ru') {
      await shot('conflict')
      await step('changed')
      await selected.click()
      await dialog().getByRole('alert').filter({ hasText: 'Список версий' }).waitFor()
      assert.equal(await selected.isDisabled(), true)
      await step('conflict')
      await button('Проверить сейчас').click()
      await dialog().locator('.sync-version').last().click()
    }
    await step('resolve')
    await selected.click()
    await dialog()
      .getByText(/sync-conflicts/)
      .waitFor()
    await step('unsupported')
    await button('Проверить сейчас').click()
    await dialog()
      .getByRole('alert')
      .filter({
        hasText: tr('Обнови Polka, чтобы прочитать эту папку. Данные на компьютере остались без изменений.'),
      })
      .waitFor()
    await fit()
    if (language === 'ru') {
      await step('missing')
      await button('Проверить сейчас').click()
      await dialog()
        .getByText(/Папка недоступна/)
        .waitFor()
      await step('waiting')
      await button('Проверить сейчас').click()
      await dialog()
        .getByText(/Жду загрузки/)
        .waitFor()
      // The pane is nested and does not erase the local folder settings.
      await button('Подключиться к другой библиотеке').click()
      await dialog().getByLabel('Адрес сервера').waitFor()
      await page.keyboard.press('Escape')
      await button('Отключить папку').waitFor()
      await page.setViewportSize({ width: 320, height: 680 })
      await fit()
    }
    await button('Отключить папку').click()
    await fit()
    await button('Отмена').click()
    await button('Отключить папку').click()
    await button('Отключить и оставить файлы').click()
    await button('Выбрать папку').waitFor()
    const calls = await page.evaluate(() => window.calls)
    assert.ok(calls.every((c) => !c.path))
    assert.ok(calls.some((c) => c.action === 'resolve' && c.allowPull && c.id === '328946dfa'))
    await page.close()
  }
  // An otherwise empty library may still own recoverable boards or tags.
  await chooseLanguage('ru', false)
  page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    viewport: { width: 360, height: 760 },
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  const backupPage = async () => {
    if (page.url() === 'about:blank') await page.goto(await db.link())
    else await page.reload()
    await button('Попробовать на примере Unreal Engine', page).waitFor()
    await page.keyboard.press('ControlOrMeta+,')
    await button('Резервная копия').click()
    await dialog()
      .getByText(/нужен формат 4/)
      .waitFor()
    await fit()
  }
  await backupPage()
  const restore = button('Восстановить')
  assert.ok(await restore.isEnabled())
  const state = await db.rpc('state', { incremental: true })
  const generation = state.generation ?? state.identity
  const board = await db.rpc('saveBoard', { generation, name: 'Проба', scene: { nodes: [], edges: [] } })
  await db.rpc('trashBoard', { generation, id: board.id, version: board.version })
  await backupPage()
  assert.ok(await restore.isDisabled())
  const [removed] = (await db.rpc('state')).trashedBoards
  await db.rpc('purgeBoard', { generation, id: removed.id, version: removed.version })
  await restore.and(page.locator(':enabled')).waitFor()
  const group = await db.rpc('folder', { name: 'Проект', generation })
  await db.rpc('deleteFolder', { id: group.id, generation })
  await backupPage()
  assert.ok(await restore.isDisabled())
  const [folder] = (await db.rpc('state')).entityTrash.folders
  await db.rpc('purgeGroup', { generation, mode: 'folder', id: folder.id, version: folder.version })
  await restore.and(page.locator(':enabled')).waitFor()
  await db.rpc('createTag', { generation, name: 'Практика' })
  await restore.and(page.locator(':disabled')).waitFor()
  assert.ok(await button('Сохранить ZIP').isEnabled())
  await page.close()
  assert.deepEqual(errors, [])
  console.log(
    'FOLDER UI PASS · 8 languages, native-only picker, cancel, conflict, stale choice, missing disk, incompatible version, disconnect and ZIP restore guard'
  )
} catch (error) {
  await shot('error')
  throw error
} finally {
  await browser.close()
  await db.stop()
}
