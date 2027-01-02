// Run only with Polka closed, on Windows with WebView2 installed.
import { chromium } from 'playwright-core'
import { inspectFiles } from './reader.mjs'
import { selectLanguage } from './select-helpers.mjs'
import { connectionFor } from '../src/mcp.ts'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dir, fresh, wait, exe, freePort, result, start } from './fixture.mjs'
import path from 'node:path'
import { release } from 'node:os'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
if (process.platform !== 'win32') throw Error('Run the WebView2 test on Windows.')
// Elevated WebView2 ignores the requested user-data folder. Never run this
// test against an existing application profile.
const powershell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
const { stdout: role } = await promisify(execFile)(
  powershell,
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
  ],
  { windowsHide: true }
)
if (role.trim() !== 'False') throw Error('Use an ordinary, non-elevated terminal for the WebView2 test.')
const root = await fresh(),
  debug = await freePort(),
  cdp = 'http://127.0.0.1:' + debug
const proc = spawn(process.env.POLKA_TEST_EXE || exe('polka'), [], {
  cwd: dir,
  windowsHide: true,
  env: {
    ...process.env,
    POLKA_DATA: path.join(root, 'store'),
    POLKA_PORT: String(await freePort()),
    WEBVIEW2_USER_DATA_FOLDER: path.join(root, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + debug,
  },
  stdio: 'ignore',
})
let browser, main, quick
const errors = []
async function shot(page, name) {
  await wait(260)
  await page.screenshot({ path: path.join(result, 'native-' + name + '.png'), timeout: 4000 })
}
function watch(page) {
  page.setDefaultTimeout(process.env.GITHUB_ACTIONS ? 15000 : 6500)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('Page error', e.message.slice(0, 200))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 250))
  })
}
async function waitFor(f, ms = 12000) {
  const end = Date.now() + ms
  do {
    if (proc.exitCode !== null) throw Error('Polka closed. Close other running instances before testing.')
    const r = await f()
    if (r) return r
    await wait(150)
  } while (Date.now() < end)
  throw Error('Waiting for ' + f + ' timed out')
}
const invoke = (page, cmd) => page.evaluate((name) => window.__TAURI_INTERNALS__.invoke(name), cmd)
try {
  await waitFor(
    async () => {
      try {
        return (await fetch(cdp + '/json/version')).ok
      } catch {
        return false
      }
    },
    process.env.GITHUB_ACTIONS ? 45000 : 12000
  )
  browser = await chromium.connectOverCDP(cdp)
  const ctx = browser.contexts()[0]
  main = await waitFor(() =>
    ctx.pages().find((p) => p.url().includes('tauri.localhost') && !p.url().includes('capture='))
  )
  watch(main)
  // Hosted Windows workers can have a narrower screen than the default app
  // window. Exercise the wide sidebar layout even on those virtual displays.
  if ((await main.evaluate(() => innerWidth)) < 1120) await main.setViewportSize({ width: 1160, height: 800 })
  await main.locator('.app-shell').waitFor()
  if ((await main.locator('html').getAttribute('lang')) !== 'ru') {
    await main.evaluate(() => localStorage.setItem('polka.language', 'ru'))
    await main.reload()
  }
  const b = (name, page = main) => page.getByRole('button', { name, exact: true })
  const demo = b('Попробовать на примере Unreal Engine')
  await demo.waitFor()
  const init = await main.evaluate(async () => {
    const c = await window.__TAURI_INTERNALS__.invoke('bootstrap')
    const r = await fetch(c.base + '/api/rpc', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'previews', done: false }),
    })
    return { ok: r.ok, dir: c.root, launcher: c.launcher }
  })
  assert.equal(path.resolve(init.dir), path.resolve(root, 'store'))
  assert.equal(init.ok, true)
  const expectedExecutable = await fs.realpath(process.env.POLKA_TEST_EXE || exe('polka'))
  assert.equal((await fs.realpath(init.launcher)).toLowerCase(), expectedExecutable.toLowerCase())
  const archive = process.env.POLKA_TEST_LIBRARY
  if (archive) {
    const prefs = async () => {
      await b('Главное меню').click()
      await main.getByRole('menuitem', { name: 'Настройки', exact: true }).click()
      await b('Резервная копия').click()
    }
    await prefs()
    const field = main.getByRole('dialog').locator('input[type=file]')
    const time = performance.now()
    await field.waitFor({ state: 'attached' })
    const session = await main.context().newCDPSession(main)
    try {
      const { root: doc } = await session.send('DOM.getDocument')
      const { nodeId } = await session.send('DOM.querySelector', {
        nodeId: doc.nodeId,
        selector: '[role="dialog"] input[type=file]',
      })
      assert.ok(nodeId)
      await session.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(archive)] })
    } finally {
      await session.detach()
    }
    await main.getByRole('dialog').waitFor({ state: 'hidden', timeout: 45000 })
    await main.locator('.material').first().waitFor()
    const elapsed = Math.round(performance.now() - time)
    const summary = await main.evaluate(async () => {
      const c = await window.__TAURI_INTERNALS__.invoke('bootstrap')
      const { items, folders, steps, plans } = await (
        await fetch(c.base + '/api/rpc', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'state' }),
        })
      ).json()
      return { items: items.length, folders: folders.length, steps: steps.length, plans: plans.length }
    })
    assert.ok(summary.items > 0)
    if (process.env.POLKA_EXPECT_COUNT) assert.equal(summary.items, Number(process.env.POLKA_EXPECT_COUNT))
    await prefs()
    assert.ok(await b('Восстановить').isDisabled())
    await main.keyboard.press('Escape')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    await main.reload()
    await main.locator('.material').first().waitFor()
    const first = main.locator('.material-body').first()
    await first.click()
    await main.getByRole('dialog').waitFor()
    await main.keyboard.press('Escape')
    if (summary.steps > 0) {
      await b('На сегодня').first().click()
      await main.locator('.study-main, .empty').first().waitFor()
    }
    assert.deepEqual(errors, [])
    console.log(
      'NATIVE RESTORE PASS',
      JSON.stringify(summary),
      'restore to first card',
      elapsed,
      'ms, overwrite blocked, reopen and read'
    )
  } else {
    await demo.click()
    // The sample makes 17 sequential writes before publishing the shelf. Check
    // that the click took effect, then allow time only while the import is busy.
    await demo.and(main.locator(':enabled')).waitFor({ state: 'hidden' })
    await demo.and(main.locator(':disabled')).waitFor({ state: 'hidden', timeout: 45000 })
    await b('Освещение с Lumen').waitFor()
    await main.waitForFunction(
      () => [...document.querySelectorAll('.preview img')].filter((i) => i.naturalWidth > 0).length === 5
    )
    await shot(main, 'main')
    const nativeMenu = main.locator('[data-slot=context-menu-content][data-state=open]')
    await main.locator('.app-header').click({ button: 'right', position: { x: 6, y: 21 } })
    await nativeMenu.getByRole('menuitem', { name: 'Поиск', exact: true }).click()
    await main.waitForFunction(() => document.activeElement?.matches('.quick-search input'))
    await main.keyboard.type('Lumen')
    await main.keyboard.press('ArrowDown')
    await main.waitForFunction(() => document.activeElement?.matches('.material-body'))
    await main.keyboard.press('Control+k')
    await main.waitForFunction(() => {
      const field = document.activeElement
      return (
        field?.matches('.quick-search input') &&
        field.value === 'Lumen' &&
        field.selectionEnd === 5 &&
        field.selectionStart === 0
      )
    })
    await main.keyboard.press('Escape')
    await main.locator('.quick-search').waitFor({ state: 'hidden' })
    const nativeCard = b('Туман в хвойном лесу')
    await nativeCard.click({ button: 'right' })
    const more = nativeMenu.getByRole('menuitem', { name: 'Ещё действия', exact: true })
    await more.waitFor()
    await shot(main, 'context')
    await more.press('ArrowRight')
    await main.getByRole('menuitem', { name: 'Где используется', exact: true }).waitFor()
    await main.keyboard.press('Escape')
    await more.waitFor()
    await main.keyboard.press('Escape')
    await nativeMenu.waitFor({ state: 'hidden' })
    const nextCard = b('Освещение с Lumen')
    await nextCard.focus()
    await main.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    assert.ok(await nextCard.evaluate((el) => document.activeElement === el))
    await main.keyboard.press('Shift+F10')
    await nativeMenu.getByRole('menuitem', { name: 'Открыть карточку', exact: true }).click()
    await main.getByRole('dialog', { name: 'Освещение с Lumen', exact: true }).waitFor()
    await main.keyboard.press('Escape')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    console.log('NATIVE CONTEXT PASS · header, search, pointer, Shift+F10 and detail')
    const picker = main.getByRole('dialog', { name: 'Новая вкладка' })
    const tabs = main.getByRole('tablist', { name: 'Вкладки' })
    await main.keyboard.press('Control+t')
    await picker.waitFor()
    await main.keyboard.press('Control+w')
    await picker.waitFor({ state: 'hidden' })
    await main.keyboard.press('Control+t')
    await picker.getByRole('option', { name: 'Входящие', exact: true }).click()
    await tabs.waitFor()
    const activeTab = (n) =>
      tabs
        .getByRole('tab')
        .nth(n - 1)
        .and(main.locator('[aria-selected=true]'))
        .waitFor()
    await main.keyboard.press('Control+1')
    await activeTab(1)
    await main.keyboard.press('Control+9')
    await activeTab(2)
    await main.keyboard.press('Control+w')
    await tabs.waitFor({ state: 'hidden' })
    await main.keyboard.press('Control+Shift+t')
    await tabs.waitFor()
    await main.keyboard.press('Control+w')
    await tabs.waitFor({ state: 'hidden' })
    await b('Освещение с Lumen').waitFor()
    console.log('NATIVE TABS PASS · picker, Ctrl+1, Ctrl+9, modal precedence, close and restore')
    await main.keyboard.press('Alt+3')
    await b('Разложить 6 карточек').click()
    await main.waitForFunction(() => document.querySelectorAll('.node-card').length === 6)
    await main.waitForFunction(() => {
      const pictures = [...document.querySelectorAll('.node-card .preview img')]
      return pictures.length === 5 && pictures.every((im) => im.naturalWidth > 0)
    })
    const drawer = main.locator('.drawer-toggle')
    if ((await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click()
    await main.locator('.tree-board .tree-target').first().waitFor()
    await shot(main, 'board')
    // Native WebView2 lifecycle. Keep a single HWND across pins and close,
    // with an editor selection in the ordinary library WebView on reveal.
    const referenceWindows = () => ctx.pages().filter((p) => p.url().includes('reference=1'))
    const inPanel = (command) =>
      main.evaluate(
        (command) => window.__TAURI_INTERNALS__.invoke('plugin:window|' + command, { label: 'reference' }),
        command
      )
    await invoke(main, 'reference')
    const reference = await waitFor(() => referenceWindows()[0])
    watch(reference)
    await reference.getByRole('combobox').waitFor()
    await waitFor(() => inPanel('is_visible'))
    assert.equal(await inPanel('is_always_on_top'), true)
    await reference.keyboard.press('Escape')
    await waitFor(async () => !(await inPanel('is_visible')))
    await b('Действия с доской').click()
    await main.getByRole('menuitem', { name: 'Закрепить поверх окон', exact: true }).click()
    await reference.locator('.reference-scene canvas').waitFor()
    await waitFor(() => inPanel('is_visible'))
    const size = await inPanel('inner_size')
    const position = await inPanel('outer_position')
    const opacity = reference.getByRole('slider')
    await opacity.focus()
    await reference.keyboard.press('ArrowLeft')
    assert.equal(await opacity.inputValue(), '99')
    await b('Листать · 6', reference).click()
    await b('Назад к доске', reference).waitFor()
    await reference.keyboard.press('Escape')
    await reference.locator('.reference-scene canvas').waitFor()
    await inPanel('close')
    await waitFor(async () => !(await inPanel('is_visible')))
    assert.equal(reference.isClosed(), false)
    await main.keyboard.press('Control+k')
    const editor = main.locator('.quick-search input')
    await editor.fill('Lumen')
    await editor.evaluate((input) => input.setSelectionRange(1, 4))
    await invoke(main, 'reference')
    await reference.locator('.reference-scene canvas').waitFor()
    await waitFor(() => inPanel('is_visible'))
    assert.equal(await inPanel('is_focused'), false)
    assert.deepEqual(
      await editor.evaluate((input) => [
        document.activeElement === input,
        input.selectionStart,
        input.selectionEnd,
      ]),
      [true, 1, 4]
    )
    await invoke(main, 'reference')
    await waitFor(async () => !(await inPanel('is_visible')))
    await main.keyboard.press('Escape')
    await editor.waitFor({ state: 'hidden' })
    await main.keyboard.press('Alt+1')
    await b('Освещение с Lumen').waitFor()
    await b('Туман в хвойном лесу').click({ button: 'right' })
    await nativeMenu.getByRole('menuitem', { name: 'Закрепить поверх окон', exact: true }).click()
    await reference.locator('.reference-photo img').waitFor()
    await waitFor(() => inPanel('is_visible'))
    assert.equal(await opacity.inputValue(), '99')
    assert.deepEqual(await inPanel('inner_size'), size)
    assert.deepEqual(await inPanel('outer_position'), position)
    assert.equal(referenceWindows().length, 1)
    assert.equal(referenceWindows()[0], reference)
    await invoke(main, 'reference')
    await waitFor(async () => !(await inPanel('is_visible')))
    console.log(
      'NATIVE REFERENCE PASS · picker, board, member, native close, reveal without focus, replacement, size and position'
    )
    await main.keyboard.press('Control+b')
    await b('Показать панель').waitFor()
    await main.keyboard.press('Control+b')
    await b('Скрыть панель').waitFor()
    await main.keyboard.press('Control+,')
    await b('Агенты · MCP').click()
    const snippet = main.getByRole('dialog').locator('.connection-code')
    const launch = {
      windows: true,
      command: path.resolve(process.env.POLKA_TEST_EXE || exe('polka')),
      profile: path.resolve(root, 'store'),
      readOnly: false,
    }
    assert.equal(
      (await snippet.textContent()).toLowerCase(),
      connectionFor('codex', launch).text.toLowerCase()
    )
    const chooseAgent = async (name) => {
      await main.getByRole('dialog').locator('.agent-picker').click()
      await main.getByRole('option', { name, exact: true }).click()
    }
    await chooseAgent('Claude Code')
    assert.equal(
      (await snippet.textContent()).toLowerCase(),
      connectionFor('claude', launch).text.toLowerCase()
    )
    await shot(main, 'agents')
    await chooseAgent('Cursor')
    const { polka } = JSON.parse(await snippet.textContent()).mcpServers
    assert.deepEqual(polka.args, ['--mcp'])
    assert.equal(path.resolve(polka.env.POLKA_DATA), launch.profile)
    assert.equal(polka.command.toLowerCase(), launch.command.toLowerCase())
    console.log(
      'BOARD PASS · Windows WebView2, Alt+3, six live cards, Alt+1, Ctrl+B, Ctrl+, and MCP configuration'
    )
    await main.getByRole('dialog').getByRole('button', { name: 'Библиотека', exact: true }).click()
    await b('Открыть сайт').waitFor()
    const filesPath = path.join(launch.profile, 'files')
    const library = main.getByRole('dialog')
    await library.getByText(filesPath, { exact: true }).waitFor()
    await b('Открыть папку с файлами', library).waitFor()
    await b('Скопировать путь', library).waitFor()
    assert.ok((await fs.stat(filesPath)).isDirectory())
    await shot(main, 'preferences')
    const nativeStatus = () =>
      main.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke('sync_folder', { action: 'status', allowPull: false })
      )
    assert.equal((await nativeStatus()).state, 'off')
    await b('Выбрать папку').waitFor()
    if (process.argv.includes('--folder-picker')) {
      const drive = path.join(root, 'sync-drive')
      await fs.mkdir(drive)
      await b('Выбрать папку').click()
      await promisify(execFile)(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          path.join(dir, 'tests', 'windows-save.ps1'),
          '-TestProcess',
          String(proc.pid),
          '-Destination',
          drive,
          '-FolderPicker',
        ],
        { windowsHide: true, timeout: 18000 }
      )
      await b('Отключить папку').waitFor({ timeout: 18000 })
      const status = await nativeStatus()
      assert.equal(status.state, 'ready')
      assert.equal(
        path.toNamespacedPath(status.path).toLowerCase(),
        path.toNamespacedPath(drive).toLowerCase()
      )
      const data = path.join(drive, 'Polka')
      const names = await fs.readdir(data)
      assert.ok(names.includes('heads') && names.includes('objects'))
      assert.ok(
        names.every(
          (name) => ['heads', 'objects'].includes(name) || /^collection-[a-f0-9]+\.polka$/.test(name)
        )
      )
      const heads = await fs.readdir(path.join(data, 'heads'))
      assert.equal(heads.length, 1)
      const snapshot = await fs.readFile(path.join(data, 'heads', heads[0]), 'utf8')
      assert.ok(snapshot.includes('Unreal Engine'))
      assert.ok((await fs.readdir(path.join(data, 'objects'))).length >= 5)
      await b('Отключить папку').click()
      await b('Отключить и оставить файлы').click()
      await b('Выбрать папку').waitFor()
      assert.equal((await nativeStatus()).state, 'off')
      assert.equal(await fs.readFile(path.join(data, 'heads', heads[0]), 'utf8'), snapshot)
      console.log('FOLDER PASS · native directory picker, first snapshot, attachments and disconnect')
    }
    const folder = await main.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke('extension_folder', { reveal: false })
    )
    assert.equal(path.dirname(folder), path.join(root, 'store'))
    const extension = path.join(dir, 'extension')
    const files = await fs.readdir(extension, { recursive: true, withFileTypes: true })
    for (const entry of files.filter((item) => item.isFile())) {
      const file = path.join(entry.parentPath, entry.name)
      assert.deepEqual(
        await fs.readFile(path.join(folder, path.relative(extension, file))),
        await fs.readFile(file)
      )
    }
    assert.deepEqual(
      await fs.readFile(path.join(folder, 'LICENSE')),
      await fs.readFile(path.join(dir, 'LICENSE'))
    )
    const saveMode = process.env.POLKA_TEST_WINDOWS_SAVE
    if (saveMode === '1' || saveMode === 'manual') {
      const output = path.join(root, 'native-backup.zip')
      await b('Резервная копия').click()
      await b('Сохранить ZIP').click()
      if (saveMode === 'manual') console.log('Save the demo archive in the open dialog:', output)
      else
        await promisify(execFile)(
          powershell,
          [
            '-NoProfile',
            '-NonInteractive',
            '-File',
            path.join(dir, 'tests', 'windows-save.ps1'),
            '-TestProcess',
            String(proc.pid),
            '-Destination',
            output,
          ],
          { windowsHide: true, timeout: 18000 }
        )
      await waitFor(
        async () => !!(await fs.stat(output).catch(() => null))?.size,
        saveMode === 'manual' ? 180000 : 12000
      )
      const saved = await fs.readFile(output)
      const isolated = await start(await fresh())
      try {
        const reply = await fetch(isolated.base + '/api/restore', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + isolated.key },
          body: saved,
        })
        assert.equal(reply.status, 200)
        const view = await isolated.rpc('state')
        assert.equal(view.items.length, 6)
        assert.equal(view.steps.length, 3)
        assert.equal(view.boards.length, 1)
        assert.equal((await isolated.rpc('board', { id: view.boards[0].id })).scene.nodes.length, 6)
        assert.equal(view.items.filter((i) => i.cover).length, 5)
        console.log('SAVE PASS · native file picker, streamed ZIP, successful restore in a fresh server')
      } finally {
        await isolated.stop()
      }
    }
    await b('Горячие клавиши').click()
    await main.locator('[data-shortcut-group=shelf] summary').click()
    await main.getByText('Вставить на полку', { exact: true }).waitFor()
    const bind = async (id, key) => {
      const row = main.locator('[data-shortcut="' + id + '"]')
      await row.locator('.shortcut-record').click()
      await row.locator('[aria-pressed=true]').waitFor()
      await main.keyboard.press(key)
      await row.locator('.shortcut-record[aria-pressed=false]').waitFor()
    }
    await bind('reference', 'Control+Shift+F9')
    await main.waitForFunction(
      () => localStorage.getItem('polka.referenceKey') === 'CommandOrControl+Shift+F9'
    )
    await bind('reference', 'Backspace')
    await main.waitForFunction(() => localStorage.getItem('polka.referenceKey') === '')
    await bind('quick', 'Control+Shift+F8')
    await main.waitForFunction(() => localStorage.getItem('polka.shortcut') === 'CommandOrControl+Shift+F8')
    await main.locator('[data-shortcut="quick"] .shortcut-clear').click()
    await main.waitForFunction(() => localStorage.getItem('polka.shortcut') === '')
    await main.locator('[data-shortcut="quick"] .shortcut-reset').click()
    await main.waitForFunction(
      () => localStorage.getItem('polka.shortcut') === 'CommandOrControl+Shift+Space'
    )
    await main.locator('[data-shortcut-group=card] summary').click()
    await bind('save', 'Control+Shift+Enter')
    await main.waitForFunction(
      () => JSON.parse(localStorage.getItem('polka.shortcuts') || '{}').save === 'Mod+Shift+Enter'
    )
    await b('Основные').click()
    const expectScheme = async (page, mode) => {
      await page.waitForFunction(
        (expected) =>
          document.documentElement.classList.contains('dark') === (expected === 'dark') &&
          document.querySelector('meta[name="color-scheme"]').content === expected &&
          localStorage.getItem('polka.theme') === expected,
        mode
      )
      // Older Windows builds only support light native frames.
      if (Number(release().split('.')[2]) >= 17763) {
        const label = page === main ? 'main' : 'capture'
        await waitFor(
          async () =>
            (await page.evaluate(
              (label) => window.__TAURI_INTERNALS__.invoke('plugin:window|theme', { label }),
              label
            )) === mode
        )
      }
    }
    await b('Тёмная').click()
    await expectScheme(main, 'dark')
    await b('Светлая').click()
    await expectScheme(main, 'light')
    await shot(main, 'light')
    await selectLanguage(main, 'en')
    await b('Shortcuts').waitFor()
    await main.keyboard.press('Escape')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    await invoke(main, 'quick')
    quick = await waitFor(() => ctx.pages().find((p) => p.url().includes('capture=1')))
    watch(quick)
    const input = quick.getByLabel('Links or note')
    await input.waitFor()
    await expectScheme(quick, 'light')
    assert.equal(await invoke(main, 'can_switch'), false)
    await input.fill('Быстрый ввод из Tauri')
    // Repeat the reveal with another native editor in the foreground.
    // The global command always enters through main, even while typing here.
    await input.evaluate((node) => node.setSelectionRange(2, 7))
    await invoke(main, 'reference')
    await reference.locator('.reference-photo img').waitFor()
    await waitFor(() => inPanel('is_visible'))
    assert.equal(await inPanel('is_focused'), false)
    await invoke(main, 'reference')
    await waitFor(async () => !(await inPanel('is_visible')))
    assert.deepEqual(
      await input.evaluate((node) => [
        document.activeElement === node,
        node.selectionStart,
        node.selectionEnd,
        node.value,
      ]),
      [true, 2, 7, 'Быстрый ввод из Tauri']
    )
    await input.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length))
    await shot(quick, 'capture')
    await quick.keyboard.press('Control+Shift+Enter')
    await waitFor(() => quick.isClosed(), 6500)
    await main.keyboard.press('Control+,')
    await selectLanguage(main, 'ru')
    await b('Системная').click()
    await main.waitForFunction(
      () =>
        localStorage.getItem('polka.theme') === 'system' &&
        document.documentElement.classList.contains('dark') ===
          matchMedia('(prefers-color-scheme: dark)').matches
    )
    console.log('THEME PASS · light, dark, OS preference and quick capture in a second WebView')
    await b('Горячие клавиши').click()
    await main.locator('[data-shortcut-group=card] summary').click()
    await main.locator('[data-shortcut="save"] .shortcut-reset').click()
    await main.waitForFunction(() => !localStorage.getItem('polka.shortcuts'))
    await main.keyboard.press('Escape')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    console.log(
      'PREFERENCES PASS · change system shortcut, reset, change language and save from a second WebView with remapped keys'
    )
    await b('Главное меню').click()
    await main.getByRole('menuitem', { name: 'Входящие', exact: true }).click()
    await b('Быстрый ввод из Tauri').waitFor({ timeout: 8500 })
    const setup = process.env.GITHUB_ACTIONS === 'true' && process.env.POLKA_GUARD_TEST
    const unfinished = 'Черновик перед ручной установкой'
    const draft = main.getByLabel('Ссылки или заметка')
    if (setup) {
      // This executable was copied to an isolated profile by desktop-windows.ps1.
      // Neither a forged version nor a separate setup process may close it.
      await assert.rejects(
        main.evaluate(() => window.__TAURI_INTERNALS__.invoke('install_update', { version: '9.9.9' })),
        /no_download/
      )
      await main.keyboard.press('Control+n')
      await draft.fill(unfinished)
    }
    // The same close request as the title bar. Verify the tray keeps the process alive.
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' }))
    await waitFor(
      async () =>
        !(await main.evaluate(() =>
          window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })
        ))
    )
    // Showing a reference while main is in the tray must leave main hidden.
    await invoke(main, 'reference')
    await waitFor(() => inPanel('is_visible'))
    assert.equal(
      await main.evaluate(() =>
        window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' })
      ),
      false
    )
    await invoke(main, 'reference')
    await waitFor(async () => !(await inPanel('is_visible')))
    // A portable instance hidden in the tray must block setup at a different
    // path. The installer cannot stop the instance or replace any app files.
    if (setup) {
      await assert.rejects(promisify(execFile)(setup, ['/S'], { windowsHide: true, timeout: 30000 }), {
        code: 1618,
      })
      assert.equal(proc.exitCode, null)
      assert.equal(await invoke(main, 'can_switch'), true)
    }
    await invoke(main, 'show_library')
    await waitFor(async () =>
      main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'main' }))
    )
    if (setup) {
      assert.equal(await draft.inputValue(), unfinished)
      await draft.fill('')
      await main.keyboard.press('Escape')
      await draft.waitFor({ state: 'hidden' })
      console.log('INSTALLER GUARD PASS · portable instance and unsaved draft survived setup in the tray')
    }
    await b('Быстрый ввод из Tauri').click()
    await main.getByRole('dialog').getByText('Быстрый ввод из Tauri').first().waitFor()
    await main.keyboard.press('Escape')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    await inspectFiles(main, 'native')
    assert.equal(await invoke(main, 'can_switch'), true)
    const secondary = await start(await fresh())
    const connections = async (remote = false) => {
      await b('Главное меню').click()
      await main.getByRole('menuitem', { name: 'Настройки', exact: true }).click()
      const prefs = main.getByRole('dialog')
      await prefs.getByRole('button', { name: 'Библиотека', exact: true }).click()
      if (remote) {
        await prefs.getByText('Общий сервер', { exact: true }).waitFor()
        assert.equal(await b('Открыть папку с файлами', prefs).count(), 0)
        assert.equal(await prefs.getByText(filesPath, { exact: true }).count(), 0)
      }
      await b('Подключиться к другой библиотеке').click()
    }
    try {
      await secondary.rpc('add', { items: [{ body: 'Запись на общем сервере' }] })
      await connections()
      await main.getByLabel('Адрес сервера').fill(secondary.base)
      await main.getByPlaceholder('Ключ входа').fill(secondary.key)
      await b('Подключить').click()
      await b('Запись на общем сервере').waitFor()
      assert.equal(await b('Быстрый ввод из Tauri').count(), 0)
      await invoke(main, 'quick')
      quick = await waitFor(() => ctx.pages().find((p) => p.url().includes('capture=1')))
      watch(quick)
      await quick.getByLabel('Ссылки или заметка').fill('Новая общая заметка')
      await quick.keyboard.press('Control+Enter')
      await waitFor(() => quick.isClosed(), 4000)
      await b('Новая общая заметка').waitFor({ timeout: 8000 })
      assert.equal((await secondary.rpc('state')).items.length, 2)
      await connections(true)
      assert.equal(await main.locator('.folder-sync').count(), 0)
      await b('На этом компьютере').click()
      await b('Быстрый ввод из Tauri').waitFor()
      assert.equal(await b('Новая общая заметка').count(), 0)
      console.log('REMOTE PASS · local → shared → local, isolated IDs, quick input follows selected library')
    } finally {
      await secondary.stop()
    }
    assert.deepEqual(errors, [])
    console.log(
      'NATIVE PASS · Windows WebView2, isolated storage, bundled assets, settings, quick capture, cross-window refresh, close to tray and restore'
    )
  }
} catch (err) {
  if (!main) {
    const exists = (file) =>
      fs.stat(path.join(root, file)).then(
        () => true,
        () => false
      )
    console.error('Desktop startup', {
      profile: await exists('store/polka.sqlite'),
      session: await exists('store/polka-mcp.session'),
      webview: await exists('webview'),
      connected: !!browser,
    })
  }
  if (!process.env.POLKA_TEST_LIBRARY)
    for (const [name, p] of [
      ['quick', quick],
      ['main', main],
    ])
      if (p && !p.isClosed()) {
        console.log(
          name,
          (
            await p
              .locator('body')
              .innerText({ timeout: 3000 })
              .catch(() => '')
          ).slice(0, 630)
        )
        await shot(p, 'failure-' + name).catch(() => {})
      }
  throw err
} finally {
  if (main && !main.isClosed()) await invoke(main, 'quit').catch(() => {})
  if (browser) await browser.close().catch(() => {})
  for (let n = 0; n < 12 && proc.exitCode === null; n++) await wait(100)
  if (proc.exitCode === null) proc.kill()
  // WebView2 flushes its cache just after the parent process has exited.
  await wait(1400)
}
