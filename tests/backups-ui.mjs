// The server, client, ZIP export and ZIP restore are real. Native pickers and
// snapshot storage are a deterministic Tauri bridge over synthetic data.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chooseLanguage, languages, tr } from '../src/i18n.ts'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const browser = await launchBrowser()
const db = await start(await fresh())
const errors = []
let page
function bridge({ mode, language, key, base }) {
  localStorage.setItem('polka.language', language)
  window.calls = []
  if (mode === 'web') return
  window.isTauri = true
  const local = { key, base, root: 'D:\\Library' }
  if (mode === 'remote') localStorage.setItem('polka.remote', JSON.stringify({ key, base }))
  const now = Date.UTC(2027, 0, 1, 12, 31)
  const path = 'D:\\Archive\\' + 'LongFolder'.repeat(7) + '\\2027'
  const defaultPath = 'D:\\Polka'
  const original = {
    defaultAvailable: mode !== 'off',
    defaultPath: mode === 'off' ? null : defaultPath,
    isDefault: false,
    canDelete: false,
    state: 'off',
    path: null,
    frequency: 'daily',
    days: 1,
    copies: [],
    space: null,
    verifiedAt: null,
    changedAt: null,
    nextAt: null,
    upgrades: [
      {
        name: 'v1.zip',
        path: 'D:\\Archive\\v1.zip',
        bytes: 500_000,
        created: now - 86400000,
        version: '1.4.0',
      },
    ],
  }
  const copies = ['manual', 'scheduled', 'before_restore'].map((kind, index) => ({
    id: 'test-' + index,
    kind,
    protected: index === 2,
    bytes: 20_000_000,
    createdAt: now - index * 86400000,
    items: 51,
    boards: 1,
  }))
  const foreign = copies.slice(0, 2).map((item) => ({ ...item, id: 'foreign-' + item.id }))
  const existing = new Map()
  if (mode === 'local' || mode === 'geometry' || mode === 'entry') existing.set(defaultPath, copies)
  if (mode === 'many')
    existing.set(
      defaultPath,
      Array.from({ length: 68 }, (_, index) => ({
        ...copies[index % copies.length],
        id: 'list-' + index,
        createdAt: now - index * 3600000,
      }))
    )
  const estimate = ({ frequency, days }, where) => ({
    ...original,
    frequency,
    days,
    path: where,
    isDefault: where === defaultPath,
    copies: existing.get(where) ?? [],
    canDelete: !!existing.get(where)?.length,
    verifiedAt: existing.get(where)?.length ? now : null,
    changedAt: existing.get(where)?.length ? now - 3600000 : null,
    nextAt:
      frequency === 'manual'
        ? null
        : now + 86400000 * (frequency === 'weekly' ? 7 : frequency === '6h' ? 0.25 : 1),
    state: 'ready',
    space: {
      current: 65_000_000,
      free: 125_000_000,
      low: 70_000_000,
      high: 70_000_000 + 2_000_000 * days,
      shared: 48_000_000,
      protected: 16_000_000,
      peak: 5_000_000,
      shortfall: days === 90 ? 60_000_000 : 0,
      suggestedDays: days === 90 ? 30 : null,
      approximate: true,
    },
  })
  let saved = existing.has(defaultPath) ? estimate(original, defaultPath) : original
  let pending
  let deletion
  let booting = mode === 'local' && language === 'ru'
  let firstList = booting
  const rows = Array.from({ length: 52 }, (_, index) => ({
    kind: index === 0 ? 'board' : 'card',
    id: index + 1,
    title: index === 0 ? 'City Board' : 'Reference ' + index,
    detail: index === 1 ? '<img src=x onerror=alert(1)>' : 'Sample note ' + index,
    trashed: index === 2,
    status: index % 2 === 0 ? 'changed' : 'missing',
    asNote: index === 1,
    nodes: 3,
    edges: 2,
  }))
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (command, args) => {
      if (command === 'bootstrap') return local
      if (command === 'sync_folder') return { state: 'off' }
      if (command === 'reference_shortcut') return 'available'
      if (command === 'set_language' || command.startsWith('plugin:')) return 1
      if (command !== 'snapshots') throw Error(command)
      window.calls.push(JSON.parse(JSON.stringify(args)))
      const { action, options, id } = args
      if (mode === 'entry' && action === 'status') {
        await new Promise((resolve, reject) => {
          window.finishStatus = (ok) => {
            delete window.finishStatus
            if (ok) resolve()
            else reject('io')
          }
        })
      }
      if (action === 'status' && booting) {
        booting = false
        throw 'busy'
      }
      if (action === 'list' && firstList) {
        firstList = false
        throw 'busy'
      }
      if (action === 'status' || action === 'list')
        return window.offline ? { ...saved, state: 'offline', space: null } : saved
      if (action === 'choose' || action === 'default') {
        if (window.cancel) return null
        if (action === 'choose' && window.choice === 'too-many') throw 'too_large'
        pending = action === 'default' ? defaultPath : window.choice ? 'E:\\Found' : path
        if (window.choice === 'multi') existing.set(pending, copies)
        const sources = []
        const parent = pending + '\\Polka Backups\\'
        if (existing.get(pending)?.length)
          sources.push({ id: 'own', own: true, path: parent + 'local-2027', copies: existing.get(pending) })
        if (action === 'choose' && window.choice)
          sources.push({
            id: 'foreign',
            own: false,
            path: parent + '7d0cf34832d14163a90bacd287fd939a',
            copies: foreign,
          })
        return { ...estimate(options, pending), pending: 'picker-grant', canDelete: false, sources }
      }
      if (action === 'estimate') {
        if (window.holdEstimate) await new Promise((resolve) => (window.releaseEstimate = resolve))
        if (window.busyOnce) {
          window.busyOnce = false
          throw 'busy'
        }
        if (options.days === 7 && window.delay) await new Promise((resolve) => (window.release = resolve))
        if (window.offline) return { ...saved, ...options, state: 'offline', space: null }
        return estimate(options, options.pending ? pending : saved.path)
      }
      if (action === 'configure') {
        if (window.holdSave) await new Promise((resolve) => (window.releaseSave = resolve))
        saved = estimate(options, options.pending ? pending : saved.path)
        return saved
      }
      if (action === 'create') {
        if (window.failOnce) {
          window.failOnce = false
          throw 'busy'
        }
        if (window.offline) throw 'offline'
        existing.set(saved.path, copies)
        return (saved = estimate(saved, saved.path))
      }
      if (action === 'planDelete') {
        const chosen = saved.copies.filter((item) => options.ids.includes(item.id))
        if (!chosen.length || chosen.length !== options.ids.length) throw 'stale'
        deletion = {
          ids: options.ids.slice().sort(),
          token: 'plan-' + window.calls.length,
          protected: chosen.filter((item) => item.protected).length,
          bytes: chosen.length * 2_000_000,
          last: chosen.length === saved.copies.length,
        }
        return window.badPlan ? { ...deletion, ids: ['unknown'] } : deletion
      }
      if (action === 'delete') {
        if (
          window.staleDelete ||
          options.token !== deletion.token ||
          options.ids.join() !== deletion.ids.join()
        )
          throw 'stale'
        if (
          !options.confirm ||
          (deletion.last && !options.confirmLast) ||
          (deletion.protected && !options.confirmProtected)
        )
          throw 'invalid'
        existing.set(
          saved.path,
          saved.copies.filter((item) => !deletion.ids.includes(item.id))
        )
        return (saved = estimate(saved, saved.path))
      }
      if (![...copies, ...foreign].some((copy) => copy.id === id)) throw 'invalid'
      if (action === 'preview') {
        if (options.focus) {
          const row = rows.find((row) => row.id === options.focus.id && row.kind === options.focus.kind)
          if (!row) throw 'invalid'
          return {
            revision: window.detailChanged ? 'v2' : 'v1',
            detail: {
              title: row.title,
              body: row.detail + '\n' + 'Long text '.repeat(60) + 'Full content',
              url: row.kind === 'card' ? 'https://example.test/never-fetch' : '',
            },
          }
        }
        const { query, kind, offset } = options
        if (query === 'old') await new Promise((resolve) => (window.releaseOld = resolve))
        const hits = rows.filter((row) => (!kind || row.kind === kind) && row.title.includes(query))
        return {
          revision: 'v1',
          items: 51,
          boards: 1,
          syncActive: !!window.synced,
          structureChanged: true,
          added: 3,
          removed: 2,
          changed: 5,
          boardAdded: 1,
          boardRemoved: 0,
          boardChanged: 0,
          total: hits.length,
          rows: hits.slice(offset, offset + 50),
        }
      }
      if (action === 'restore') {
        if (window.conflict) throw 'stale'
        return { kind: options.kind, id: options.id ?? 0, checkpoint: 'verified' }
      }
      throw Error(action)
    },
  }
}

const root = () => page.locator('.backups')
const automatic = () => root().getByRole('switch', { name: tr('Автоматические копии') })
const popup = () => page.locator('.backup-dialog:not(.backup-confirm)')
const confirm = () => page.locator('.backup-confirm')
const button = (key, target = root()) => target.getByRole('button', { name: tr(key), exact: true })
// Playwright WebKit can emit pointer events with NaN coordinates as a
// dialog opens. Exercise keyboard activation there and pointer clicks elsewhere.
const activate = (target) =>
  browser.browserType().name() === 'webkit'
    ? target.and(page.locator(':enabled')).press('Enter')
    : target.click()
const entry = (title) =>
  popup()
    .locator('.backup-entry')
    .filter({ has: page.getByText(title, { exact: true }) })
const calls = (action) =>
  page.evaluate((action) => window.calls.filter((call) => call.action === action), action)
async function screen(language = 'ru', width = 1280, mode = 'local', server = db) {
  await chooseLanguage(language, false)
  page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width, height: mode === 'geometry' ? 770 : 800 },
    reducedMotion: mode === 'entry' ? 'no-preference' : 'reduce',
    colorScheme: width === 360 || mode === 'geometry' ? 'dark' : 'light',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push({ language, width, mode, message: e.message, stack: e.stack }))
  await page.route(/^https?:\/\//, (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== server.base) {
      errors.push('Unexpected request outside the test profile')
      return route.abort()
    }
    if ((mode === 'web' || mode === 'remote') && url.pathname.includes('/BackupSettings-'))
      errors.push('Desktop backup module fetched by ' + mode)
    return route.continue()
  })
  await page.addInitScript(bridge, { mode, language, key: server.key, base: server.base })
  await page.goto(mode === 'web' ? await server.link() : server.base)
  await page.locator('.add-btn').waitFor()
  await page.keyboard.press('ControlOrMeta+,')
  if (mode === 'entry') return
  await button('Резервная копия', page.locator('.preferences')).press('Enter')
  await button('Сохранить ZIP', page.locator('.preferences')).waitFor()
}
async function fit(label) {
  await page.evaluate(() => document.fonts.ready)
  const issues = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '.settings, .backups, .backups button, .backup-dialog, .backup-entry, .backup-confirm table, .backup-space, .backup-check, .backup-location, .backup-proposal, .backup-review, .backup-date'
      )
    )
      .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 2)
      .map((node) => [node.className, node.scrollWidth - node.clientWidth])
  )
  assert.deepEqual(issues, [], label)
  if (process.env.POLKA_BACKUP_SHOTS) await page.screenshot({ path: 'tests/results/' + label + '.png' })
}
const pick = async (key, value, target = root()) => {
  const trigger = target.getByRole('combobox', { name: tr(key) })
  await trigger.press('Enter')
  await page.locator('[data-slot=select-item][data-value="' + value + '"]').click()
  await target.locator('[role=combobox][data-value="' + value + '"]').waitFor()
}
async function list() {
  await root()
    .getByRole('button', { name: new RegExp(tr('Все копии')) })
    .press('Enter')
  await popup().locator('.backup-date').first().waitFor()
}
const choose = async (choice) => {
  await page.evaluate((choice) => (window.choice = choice), choice)
  await button('Выбрать папку').press('Enter')
}
const dates = () => popup().locator('.backup-date')
const chooseFirst = async () => dates().first().getByRole('checkbox').press('Space')
const deleteSelected = async () => {
  await activate(button('Удалить выбранное', popup()))
  await confirm()
    .locator('button:focus')
    .filter({ hasText: tr('Отмена') })
    .waitFor()
}
const hide = (target) => target.waitFor({ state: 'hidden' })
const open = async () => {
  await button('Открыть').press('Enter')
  await popup().locator('.backup-entry').first().waitFor()
}
async function dimensions() {
  return page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const viewport = document.querySelector('.settings')
    const bounds = (selector, index = 0) => {
      const node = document.querySelectorAll('.backups ' + selector)[index]
      if (!node) throw Error('Missing backup control ' + selector)
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x, y, width, height]
    }
    return {
      scroll: [viewport.scrollTop, viewport.clientWidth, viewport.scrollHeight],
      status: bounds('.backup-state'),
      date: bounds('.backup-state strong'),
      open: bounds('.backup-state button'),
      create: bounds('.backup-state + .backup-actions button'),
      list: bounds('.backup-state + .backup-actions button', 1),
      automatic: bounds('[role=switch]'),
      frequency: bounds('[data-slot=select-trigger]'),
      days: bounds('[data-slot=select-trigger]', 1),
      next: bounds('.backup-next'),
      folder: bounds('.backup-location button'),
      forecast: bounds('.backup-space'),
      save: bounds('.backup-save button'),
      cancel: bounds('.backup-save button', 1),
    }
  })
}

// Observe the first render, before the desktop status or even the lazy
// module has arrived. The ZIP controls used to appear a whole panel too high.
async function backupEntry(width) {
  await screen('en', width, 'entry')
  const panel = page.locator('.preferences[data-state=open]')
  const enter = () => button('Резервная копия', panel).press('Enter')
  const zip = button('Сохранить ZIP', panel)
  await panel.evaluate((node) => {
    window.earlyArchive = false
    const observer = new MutationObserver(() => {
      if (
        node.querySelector('input[type=file]') &&
        !node.querySelector('.backups [role=switch],.backups [role=alert]')
      )
        window.earlyArchive = true
    })
    observer.observe(node, { childList: true, subtree: true })
  })
  await enter()
  await page.waitForFunction(() => window.finishStatus)
  assert.equal(await zip.isVisible(), false, 'ZIP must not appear above the pending desktop controls')
  await page.evaluate(() => window.finishStatus(true))
  await automatic().waitFor()
  await zip.waitFor()
  assert.equal(await page.evaluate(() => window.earlyArchive), false)
  await page.keyboard.press('Escape')
  if (width <= 680) await panel.locator('.language-pref').waitFor()
  else {
    await panel.waitFor({ state: 'detached' })
    await page.keyboard.press('ControlOrMeta+,')
  }
  await enter()
  await page.waitForFunction(() => window.finishStatus)
  await page.evaluate(() => window.finishStatus(false))
  await root().getByRole('alert').waitFor()
  assert.ok(await zip.isEnabled(), 'ZIP export still works when desktop history is unavailable')
  await page.close()
}

async function stableSettings(width) {
  await screen('en', width, 'geometry')
  const schedule = root().getByRole('combobox', { name: 'Schedule' })
  const save = button('Сохранить')
  const cancel = button('Отмена')
  await schedule.waitFor()
  await page.evaluate(() => (window.originalForecast = document.querySelector('.backup-space')))
  let baseline = await dimensions()
  const check = async (label, capture = false) => {
    const next = await dimensions()
    const name = 'backups-layout-' + width + '-' + label
    if (capture) await fit(name)
    assert.deepEqual(next, baseline, name)
    assert.ok(await page.evaluate(() => window.originalForecast === document.querySelector('.backup-space')))
  }
  assert.ok(await save.isDisabled())
  assert.ok(await cancel.isDisabled())
  await check('daily', true)
  await page.evaluate(() => (window.holdEstimate = true))
  await schedule.press('Enter')
  const weekly = page.locator('[data-slot=select-item][data-value=weekly]')
  await weekly.waitFor()
  await check('open')
  await weekly.click()
  await page.waitForFunction(() => window.releaseEstimate)
  await root().getByText('Estimating space…').waitFor()
  assert.ok(await save.isDisabled())
  assert.ok(await cancel.isEnabled())
  assert.ok(await button('Открыть').isEnabled())
  assert.ok(await button('Создать сейчас').isEnabled())
  assert.ok(await button('Выбрать папку').isEnabled())
  await check('estimating', true)
  await page.evaluate(() => {
    window.holdEstimate = false
    window.releaseEstimate()
  })
  await save.and(page.locator(':enabled')).waitFor()
  await check('weekly', true)
  assert.ok(await button('Создать сейчас').isEnabled())
  await list()
  assert.equal(await popup().getByRole('checkbox').count(), 0)
  await page.keyboard.press('Escape')
  await hide(popup())
  await check('inspect')
  await activate(cancel)
  await check('cancel')
  assert.equal(await schedule.getAttribute('data-value'), 'daily')
  await pick('Расписание', 'weekly')
  await save.and(page.locator(':enabled')).waitFor()
  await page.evaluate(() => (window.holdSave = true))
  await activate(save)
  await page.waitForFunction(() => window.releaseSave)
  await check('saving')
  await page.evaluate(() => {
    window.holdSave = false
    window.releaseSave()
  })
  await cancel.and(page.locator(':disabled')).waitFor()
  await check('saved')
  assert.equal(await schedule.getAttribute('data-value'), 'weekly')
  await pick('Хранить', 7)
  await save.and(page.locator(':enabled')).waitFor()
  assert.ok(await button('Создать сейчас').isDisabled())
  await check('retention')
  await pick('Хранить', 30)
  await save.and(page.locator(':enabled')).waitFor()
  await check('retention-large')
  await pick('Хранить', 90)
  await save.and(page.locator(':enabled')).waitFor()
  await root().locator('.backup-space [role=alert]').waitFor()
  await check('retention-low', true)
  await activate(cancel)
  await check('retention-cancel')
  await automatic().press('Space')
  await save.and(page.locator(':enabled')).waitFor()
  assert.ok(await schedule.isDisabled())
  await check('manual', true)
  await activate(save)
  await cancel.and(page.locator(':disabled')).waitFor()
  await check('manual-saved')
  await automatic().press('Space')
  await save.and(page.locator(':enabled')).waitFor()
  await check('resumed')
  await activate(save)
  await cancel.and(page.locator(':disabled')).waitFor()
  await check('resumed-saved')

  // A backup during a frequency edit waits for the current read, runs once,
  // then updates the estimate without discarding the unsaved frequency.
  await page.evaluate(() => {
    window.releaseEstimate = null
    window.holdEstimate = true
  })
  await pick('Расписание', '6h')
  await page.waitForFunction(() => window.releaseEstimate)
  await activate(button('Создать сейчас'))
  await root().locator('button[aria-busy=true]').waitFor()
  await check('creating')
  assert.equal((await calls('create')).length, 0)
  await page.evaluate(() => {
    window.holdEstimate = false
    window.releaseEstimate()
  })
  await save.and(page.locator(':enabled')).waitFor()
  assert.equal((await calls('create')).length, 1)
  assert.equal(await schedule.getAttribute('data-value'), '6h')
  await activate(cancel)
  await check('after-creation')

  // Keep the heading off screen. Focusing the top action would scroll the
  // form back up, hiding the user's edit in a short desktop window.
  await page.setViewportSize({ width, height: 565 })
  await page.evaluate(() => (document.querySelector('.settings').scrollTop = 188))
  baseline = await dimensions()
  assert.ok(baseline.scroll[0] >= 175)
  assert.ok(baseline.date[1] < 60)
  for (const action of [cancel, save]) {
    await pick('Расписание', 'daily')
    await save.and(page.locator(':enabled')).waitFor()
    await check('scrolled-edit')
    await activate(action)
    await cancel.and(page.locator(':disabled')).waitFor()
    await check('scrolled-done')
  }
  await page.close()
}

try {
  await db.rpc('previews', { done: false })
  await db.rpc('add', { items: [{ title: 'Synthetic note', body: 'Only in the test profile' }] })
  await backupEntry(1160)
  await backupEntry(360)
  await stableSettings(1160)
  await stableSettings(360)
  await screen()
  await button('Создать сейчас').waitFor()
  assert.ok((await calls('status')).length >= 2)
  assert.equal(await automatic().isChecked(), true)
  assert.equal(await root().getByRole('combobox', { name: 'Расписание' }).getAttribute('data-value'), 'daily')
  assert.equal(await root().getByRole('combobox', { name: 'Хранить' }).getAttribute('data-value'), '1')
  await root().getByText('D:\\Polka\\Polka Backups').waitFor()
  assert.equal(await button('Выбрать папку').count(), 1)
  await fit('backups-default')
  await page.evaluate(() => (window.cancel = true))
  await button('Выбрать папку').press('Enter')
  assert.equal((await calls('choose')).length, 1)
  assert.equal((await calls('configure')).length, 0)
  await page.evaluate(() => (window.cancel = false))
  await button('Выбрать папку').press('Enter')
  await button('Сохранить').waitFor()
  await root().locator('.backup-space').waitFor()
  assert.deepEqual((await calls('choose')).at(-1).options, { frequency: 'daily', days: 1 })
  assert.equal((await calls('configure')).length, 0)
  await root().locator('summary').first().press('Enter')
  await root().getByText('Для записи до очистки').waitFor()
  await fit('backups-forecast')
  await page.evaluate(() => (window.delay = true))
  await pick('Хранить', 7)
  await page.waitForFunction(() => window.release !== undefined)
  assert.ok(await button('Сохранить').isDisabled())
  await pick('Хранить', 90)
  const shorter = root().getByRole('button', { name: /Хранить 30/ })
  await shorter.waitFor()
  await page.evaluate(() => window.release())
  await fit('backups-low')
  await shorter.press('Enter')
  await root()
    .getByText(/Копии через 30/)
    .waitFor()
  await automatic().press('Space')
  await root().getByText('После следующей копии').waitFor()
  assert.ok(await root().getByRole('combobox', { name: 'Расписание' }).isDisabled())
  await automatic().press('Space')
  await root().locator('.backup-space[aria-busy=false]').waitFor()
  await page.evaluate(() => (window.busyOnce = true))
  await pick('Расписание', 'weekly')
  await root().locator('.backup-space[aria-busy=false]').waitFor()
  await root()
    .getByText(/Копии через 30/)
    .waitFor()
  assert.equal((await calls('estimate')).filter((call) => call.options.frequency === 'weekly').length, 2)
  await pick('Расписание', '6h')
  await activate(button('Сохранить'))
  assert.deepEqual((await calls('configure')).at(-1).options, {
    days: 30,
    frequency: '6h',
    pending: 'picker-grant',
  })
  await button('Вернуть папку по умолчанию').press('Enter')
  await activate(button('Использовать для новых копий', popup()))
  await root().getByText('D:\\Polka\\Polka Backups').waitFor()
  await activate(button('Отмена'))
  assert.equal((await calls('configure')).length, 1)
  await page.evaluate(() => (window.failOnce = true))
  await button('Создать сейчас').press('Enter')
  await root()
    .getByText(/другая операция/)
    .waitFor()
  assert.equal((await calls('create')).length, 1)
  await button('Создать сейчас').press('Enter')
  await root().getByText('Последняя успешная проверка').waitFor()
  await fit('backups-desktop')
  const lastCheck = await root().locator('.backup-state strong').innerText()
  await page.evaluate(() => (window.offline = true))
  await button('Создать сейчас').press('Enter')
  await root()
    .getByText(/Папка недоступна/)
    .waitFor()
  assert.equal(await root().locator('.backup-state strong').innerText(), lastCheck)
  await page.evaluate(() => (window.offline = false))
  await button('Повторить').press('Enter')
  await root()
    .getByRole('button', { name: /Все копии/ })
    .press('Enter')
  await popup()
    .getByText(/Перед восстановлением/)
    .waitFor()
  assert.equal((await calls('list')).length, 2)
  await popup().locator('.backup-entry').last().press('Enter')
  await popup().locator('.backup-entry').first().waitFor()
  await activate(button('Показать ещё', popup()))
  await popup().getByText('Reference 51', { exact: true }).waitFor()
  assert.equal((await calls('preview')).at(-1).options.offset, 50)
  await page.keyboard.press('Escape')
  await popup().locator('.backup-entry:focus').filter({ hasText: 'Перед восстановлением' }).waitFor()
  await page.keyboard.press('Escape')
  await hide(popup())
  await root().locator('button:focus').filter({ hasText: 'Все копии' }).waitFor()
  await open()
  const search = popup().getByRole('searchbox')
  await search.fill('old')
  await page.waitForFunction(() => window.releaseOld !== undefined)
  await search.fill('Nonexistent')
  await popup().getByText('Ничего не найдено').waitFor()
  await search.fill('Reference 1')
  await popup().getByText('Reference 1', { exact: true }).waitFor()
  await page.evaluate(() => window.releaseOld())
  await activate(entry('Reference 1'))
  await confirm()
    .getByText(/Ссылка уже есть/)
    .waitFor()
  await confirm()
    .getByText(/Full content/)
    .waitFor()
  await confirm().getByText('https://example.test/never-fetch').waitFor()
  assert.equal(await confirm().locator('img,a').count(), 0)
  await page.keyboard.press('Escape')
  await hide(confirm())
  assert.equal((await calls('restore')).length, 0)
  await page.evaluate(() => (window.detailChanged = true))
  await activate(entry('Reference 1'))
  await confirm()
    .getByText(/Данные изменились/)
    .waitFor()
  assert.ok(await button('Восстановить как копию', confirm()).isDisabled())
  await activate(button('Отмена', confirm()))
  await page.evaluate(() => (window.detailChanged = false))
  await activate(entry('Reference 1'))
  await activate(button('Восстановить как копию', confirm()))
  await hide(popup())
  assert.deepEqual((await calls('restore')).at(-1).options, {
    kind: 'card',
    id: 2,
    revision: 'v1',
    confirm: true,
  })
  await open()
  await pick('Все типы', 'board', popup())
  await activate(entry('City Board'))
  await confirm()
    .getByText(/Повторные ссылки/)
    .waitFor()
  await activate(button('Восстановить как копию', confirm()))
  await hide(popup())
  assert.deepEqual((await calls('restore')).at(-1).options, {
    kind: 'board',
    id: 1,
    revision: 'v1',
    confirm: true,
  })
  await page.evaluate(() => (window.synced = true))
  await open()
  await popup()
    .getByText(/отключи папку синхронизации/)
    .waitFor()
  assert.ok(await button('Восстановить всю библиотеку…', popup()).isDisabled())
  await page.keyboard.press('Escape')
  await hide(popup())
  await page.evaluate(() => {
    window.synced = false
    window.conflict = true
  })
  await open()
  await button('Восстановить всю библиотеку…', popup()).press('Enter')
  await confirm()
    .getByText(/Есть и другие изменения/)
    .waitFor()
  await confirm().getByText('Локальная история досок очистится.').waitFor()
  await confirm().locator('button:focus').filter({ hasText: 'Отмена' }).waitFor()
  assert.equal((await calls('restore')).length, 2)
  await button('Сохранить и восстановить', confirm()).press('Enter')
  await confirm()
    .getByText(/Данные изменились/)
    .waitFor()
  assert.ok(await button('Сохранить и восстановить', confirm()).isDisabled())
  await page.evaluate(() => (window.conflict = false))
  await activate(button('Отмена', confirm()))
  await activate(button('Восстановить всю библиотеку…', popup()))
  await button('Сохранить и восстановить', confirm()).press('Enter')
  await hide(popup())
  assert.deepEqual((await calls('restore')).at(-1).options, {
    kind: 'library',
    revision: 'v1',
    confirm: true,
  })
  // A disconnected disk must not prevent pausing the schedule.
  await page.evaluate(() => (window.offline = true))
  await automatic().press('Space')
  await root()
    .getByText(/Папка недоступна/)
    .waitFor()
  await activate(button('Сохранить'))
  await button('Открыть').waitFor()
  await button('Отмена').and(page.locator(':disabled')).waitFor()
  assert.deepEqual((await calls('configure')).at(-1).options, { frequency: 'manual', days: 30 })
  assert.equal(await automatic().isChecked(), false)
  await button('Повторить').waitFor()
  await page.evaluate(() => (window.offline = false))
  await button('Повторить').press('Enter')
  await hide(button('Повторить'))
  await fit('backups-paused')
  await automatic().press('Space')
  await activate(button('Сохранить'))
  await button('Открыть').waitFor()
  await button('Отмена').and(page.locator(':disabled')).waitFor()
  assert.deepEqual((await calls('configure')).at(-1).options, { frequency: '6h', days: 30 })
  await root().locator('.backup-upgrades summary').press('Enter')
  await root().getByText('Открывается в Polka 1.4.0').waitFor()
  await root().locator('.backup-upgrades summary').press('Enter')

  // One picker discovers older libraries. Inspection and recovery do not
  // rebind the current library. Only the user's own active list can delete.
  await choose('foreign')
  await popup()
    .getByText(/Другая библиотека/)
    .waitFor()
  assert.equal(await popup().getByRole('checkbox').count(), 0)
  assert.equal(await button('Удалить выбранное', popup()).count(), 0)
  await fit('backups-imported')
  await dates().first().getByRole('button').press('Enter')
  await activate(entry('City Board'))
  await activate(button('Восстановить как копию', confirm()))
  await hide(popup())
  assert.equal((await calls('restore')).at(-1).id, 'foreign-test-0')
  assert.equal((await calls('configure')).length, 3)
  await choose('foreign')
  await activate(button('Использовать для новых копий', popup()))
  await root().getByText('E:\\Found\\Polka Backups', { exact: true }).waitFor()
  await root().locator('.backup-space').waitFor()
  assert.equal((await calls('configure')).length, 3)
  await fit('backups-proposed')
  await activate(button('Отмена'))
  await choose('multi')
  await popup()
    .getByText(/Другая библиотека/)
    .waitFor()
  assert.equal(await popup().locator('.backup-group').count(), 2)
  assert.equal(await popup().getByRole('checkbox').count(), 0)
  await fit('backups-multiple')
  await activate(button('Использовать для новых копий', popup()))
  await button('Сохранить').waitFor()
  assert.equal((await calls('configure')).length, 3)
  await activate(button('Отмена'))
  await activate(button('Вернуть папку по умолчанию'))
  await activate(button('Использовать для новых копий', popup()))
  await activate(button('Сохранить'))
  await root().getByText('D:\\Polka\\Polka Backups').waitFor()
  assert.equal((await calls('configure')).length, 4)

  await list()
  await chooseFirst()
  await deleteSelected()
  await confirm()
    .getByText(/Освободится 2/)
    .waitFor()
  assert.equal((await calls('delete')).length, 0)
  await page.keyboard.press('Escape')
  await hide(confirm())
  assert.equal((await calls('delete')).length, 0)
  await page.evaluate(() => (window.staleDelete = true))
  await deleteSelected()
  await activate(button('Удалить навсегда', confirm()))
  await confirm()
    .getByText(/Список версий/)
    .waitFor()
  assert.equal(await button('Удалить навсегда', confirm()).count(), 0)
  await activate(button('Отмена', confirm()))
  await hide(popup())
  await page.evaluate(() => {
    window.staleDelete = false
    window.badPlan = true
  })
  await list()
  await chooseFirst()
  await deleteSelected()
  await confirm()
    .getByText(/Список версий/)
    .waitFor()
  assert.equal((await calls('delete')).length, 1)
  await activate(button('Отмена', confirm()))
  await hide(popup())
  await page.evaluate(() => (window.badPlan = false))
  await list()
  await chooseFirst()
  await fit('backups-selection')
  await deleteSelected()
  await fit('backups-delete-one')
  await activate(button('Удалить навсегда', confirm()))
  await hide(confirm())
  assert.equal(await dates().count(), 2)
  await dates().first().locator('.backup-entry:focus').waitFor()
  const one = (await calls('delete')).at(-1).options
  assert.deepEqual(one, { ids: ['test-0'], token: one.token, confirm: true })
  await popup().getByRole('checkbox', { name: 'Выбрать все' }).press('Space')
  await deleteSelected()
  await confirm()
    .getByText(/Освободится 4/)
    .waitFor()
  assert.equal(await confirm().getByRole('checkbox').count(), 2)
  await fit('backups-delete-batch')
  const remove = button('Удалить навсегда', confirm())
  assert.ok(await remove.isDisabled())
  await confirm().getByRole('checkbox').first().press('Space')
  assert.ok(await remove.isDisabled())
  await confirm().getByRole('checkbox').last().press('Space')
  await activate(remove)
  await hide(popup())
  const both = (await calls('delete')).at(-1).options
  assert.deepEqual(both, {
    ids: ['test-1', 'test-2'],
    token: both.token,
    confirm: true,
    confirmProtected: true,
    confirmLast: true,
  })
  await root().getByText('Проверенных копий пока нет').waitFor()
  assert.equal((await calls('browse')).length, 0)
  assert.equal((await calls('disconnect')).length, 0)
  await page.close()
  await screen('ru', 1280, 'off')
  await choose(false)
  await button('Сохранить').waitFor()
  await choose('too-many')
  await root()
    .getByText(/Выбери папку Polka Backups/)
    .waitFor()
  assert.equal(await button('Сохранить').count(), 0)
  await choose('foreign')
  await dates().first().getByRole('button').press('Enter')
  await popup()
    .getByText(/сначала настрой папку/)
    .waitFor()
  assert.ok(await button('Восстановить всю библиотеку…', popup()).isDisabled())
  assert.equal((await calls('configure')).length, 0)
  await page.close()
  await screen('ru', 1280, 'off-default')
  await automatic().press('Space')
  await button('Сохранить').waitFor()
  assert.equal((await calls('configure')).length, 0)
  await activate(button('Сохранить'))
  await button('Создать сейчас').waitFor()
  assert.equal((await calls('configure')).length, 1)
  await page.close()
  await screen('en', 360, 'many')
  await list()
  assert.equal(await dates().count(), 50)
  await chooseFirst()
  await popup()
    .getByRole('checkbox', { name: tr('Выбрать все') })
    .press('Space')
  await button('Показать ещё', popup()).press('Enter')
  await dates().nth(50).locator('.backup-entry:focus').waitFor()
  assert.equal(await dates().count(), 68)
  assert.equal(await popup().getByRole('status').innerText(), tr('Выбрано {count}', { count: 68 }))
  await deleteSelected()
  await confirm().getByRole('checkbox').first().waitFor()
  assert.equal((await calls('planDelete')).at(-1).options.ids.length, 68)
  assert.equal(await confirm().locator('.backup-review li').count(), 68)
  await page.setViewportSize({ width: 360, height: 520 })
  await fit('backups-en-many')
  assert.equal((await calls('delete')).length, 0)
  await page.close()
  for (const language of Object.keys(languages)) {
    await screen(language, 360)
    await button('Создать сейчас').waitFor()
    await fit('backups-' + language + '-default')
    const forecast = root().locator('.backup-space')
    const height = await forecast.evaluate((el) => el.offsetHeight)
    await activate(button('Выбрать папку'))
    await button('Сохранить').waitFor()
    await pick('Хранить', 90)
    await root().locator('.backup-space [role=alert]').waitFor()
    await fit('backups-' + language + '-low')
    assert.equal(await forecast.evaluate((el) => el.offsetHeight), height, language)
    await root().locator('.backup-space button').press('Enter')
    await activate(button('Сохранить'))
    await activate(button('Создать сейчас'))
    await button('Открыть').waitFor()
    await fit('backups-' + language)
    await open()
    await fit('backups-' + language + '-preview')
    await activate(button('Восстановить всю библиотеку…', popup()))
    await confirm().locator('table').waitFor()
    await fit('backups-' + language + '-confirm')
    await page.keyboard.press('Escape')
    await hide(confirm())
    await page.keyboard.press('Escape')
    await hide(popup())
    await list()
    await popup()
      .getByRole('checkbox', { name: tr('Выбрать все') })
      .press('Space')
    await fit('backups-' + language + '-selection')
    await deleteSelected()
    await confirm().getByRole('checkbox').first().waitFor()
    await fit('backups-' + language + '-delete')
    await page.close()
  }
  if (process.env.POLKA_BACKUP_SHOTS) {
    await screen('en')
    await button('Создать сейчас').waitFor()
    await fit('backups-en-desktop')
    await page.close()
  }
  await screen('ru', 1280, 'remote')
  assert.equal(await root().count(), 0)
  assert.deepEqual(await page.evaluate(() => window.calls), [])
  await page.close()
  await screen('ru', 360, 'web')
  assert.equal(await root().count(), 0)
  const preferences = page.locator('.preferences')
  assert.ok(await button('Восстановить', preferences).isDisabled())
  const download = page.waitForEvent('download')
  await activate(button('Сохранить ZIP', preferences))
  const archive = await readFile(await (await download).path())
  assert.equal(archive.subarray(0, 2).toString(), 'PK')
  await page.close()
  const empty = await start(await fresh())
  try {
    await screen('ru', 1280, 'web', empty)
    assert.ok(await button('Восстановить', page.locator('.preferences')).isEnabled())
    await page
      .locator('.preferences input[type=file]')
      .setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer: archive })
    await hide(page.locator('.preferences'))
    assert.equal((await empty.rpc('state')).items[0].title, 'Synthetic note')
  } finally {
    await empty.stop()
  }
  assert.deepEqual(errors, [])
  console.log(
    'BACKUP UI PASS · 8 languages, native bridge, forecast races, read-only previews, single picker, protected deletion, sync and stale guards, web ZIP round trip'
  )
} finally {
  await browser.close()
  await db.stop()
}
