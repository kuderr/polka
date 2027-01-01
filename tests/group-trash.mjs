import assert from 'node:assert/strict'
import path from 'node:path'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const folder = 'Свет и атмосфера'
  const plan = 'План изучения света'
  const { id: project } = await db.rpc('folder', { name: folder })
  const { id: child } = await db.rpc('folder', { name: 'Практика', folder: project })
  const { id: list } = await db.rpc('plan', { name: plan })
  const {
    ids: [one, two, three],
  } = await db.rpc('add', {
    folder: project,
    items: [{ body: 'Вечерний свет' }, { body: 'Золотой час' }, { body: 'Запасной кадр' }],
  })
  await db.rpc('addSteps', { plan: list, ids: [two, one] })
  await db.rpc('done', { plan: list, id: two, done: true })
  const initial = await db.rpc('state')
  const board = await db.rpc('saveBoard', {
    scope: project,
    name: 'Лаборатория',
    scene: { nodes: [], edges: [] },
  })
  const spare = await db.rpc('saveBoard', { scope: 0, name: 'Черновик', scene: { nodes: [], edges: [] } })
  await db.rpc('trashBoard', { id: spare.id, version: spare.version, generation: initial.identity })
  await db.rpc('trash', { ids: [three], trashed: true })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    localStorage.setItem('polka.language', 'ru')
    // Retain focus attempts as well as successful focus events for intermittent
    // failures. This observes the native method without changing its timing.
    const trace = (window.trashFocusTrace = [])
    const describe = (el) => ({
      tag: el?.tagName,
      label: el?.getAttribute('aria-label'),
      kind: el?.closest('[data-kind]')?.dataset.kind,
      disabled: el?.disabled,
      connected: el?.isConnected,
    })
    const record = (action, el) => {
      trace.push({ action, target: describe(el), rows: document.querySelectorAll('.board-trash li').length })
      if (trace.length > 30) trace.shift()
    }
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (...args) {
      record('attempt', this)
      return focus.apply(this, args)
    }
    document.addEventListener('focusin', (event) => record('focusin', event.target), true)
  })
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const drawer = page.locator('.drawer')
  const modal = page.getByRole('dialog')
  const tabs = page.getByRole('group', { name: 'Корзина' })
  const groupTab = button('Папки и списки', tabs)
  const listView = page.getByRole('list', { name: 'Папки и списки' })
  const projectRow = listView.locator('li[data-kind=folder]')
  const planRow = listView.locator('li[data-kind=study_list]')
  async function remove(name, action, cancel = false) {
    await button(name, drawer).click({ button: 'right' })
    await page.getByRole('menuitem', { name: action, exact: true }).click()
    await modal.getByText('Восстановить можно из корзины.', { exact: false }).waitFor()
    await button(cancel ? 'Отмена' : 'Удалить', modal).click()
    await modal.waitFor({ state: 'hidden' })
    await button(name, drawer).waitFor({ state: cancel ? 'visible' : 'hidden' })
  }
  async function checkLayout(width) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(
      () =>
        !document
          .getAnimations()
          .some((a) => a.playState === 'running' && a.effect.getTiming().iterations === 1)
    )
    const invalid = await page
      .locator('.trash-switch, .trash-switch button, .board-trash li, .board-trash button')
      .evaluateAll((nodes) =>
        nodes
          .filter((el) => {
            const r = el.getBoundingClientRect()
            return r.left < 0 || r.right > innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1
          })
          .map((el) => el.textContent)
      )
    assert.deepEqual(invalid, [], String(width) + ' px')
    const shots = process.env.POLKA_QA_SHOTS
    if (shots)
      await page.screenshot({ path: path.join(shots, 'groups-' + width + '.png'), animations: 'disabled' })
  }
  await page.goto(db.url)
  await remove(folder, 'Удалить папку', true)
  await remove(folder, 'Удалить папку')
  await remove(plan, 'Удалить список')
  const removed = await db.rpc('state')
  assert.equal(removed.folders.find((f) => f.id === child).parent, 0)
  assert.equal(removed.boards.find((b) => b.id === board.id).scope, 0)
  assert.deepEqual(
    removed.items.map((i) => i.folder),
    [0, 0, 0]
  )
  assert.equal(removed.entityTrash.folders[0].id, project)
  assert.equal(removed.entityTrash.studyLists[0].id, list)
  await button('Корзина', drawer).click()
  await groupTab.click()
  await planRow.waitFor()
  await checkLayout(1280)
  await checkLayout(360)
  await checkLayout(320)
  await page.keyboard.press('ControlOrMeta+k')
  const input = page.locator('.quick-search input')
  await input.fill('атмосфера')
  await planRow.waitFor({ state: 'hidden' })
  assert.equal(await projectRow.count(), 1)
  await input.fill('')
  await page.keyboard.press('Escape')
  await button('Удалить навсегда', projectRow).click()
  await button('Отмена', modal).click()
  await modal.waitFor({ state: 'hidden' })
  await button('Удалить навсегда', projectRow).and(page.locator(':focus')).waitFor()
  await button('Восстановить', projectRow).click()
  await projectRow.waitFor({ state: 'detached' })
  async function restoredFocus(target) {
    try {
      await target.and(page.locator(':focus')).waitFor()
    } catch (error) {
      console.error(
        'TRASH FOCUS DIAGNOSTICS',
        await page.evaluate(() => ({
          active: document.activeElement?.outerHTML.slice(0, 240),
          buttons: [...document.querySelectorAll('.board-trash button')].map((button) => ({
            kind: button.closest('[data-kind]')?.dataset.kind,
            label: button.getAttribute('aria-label'),
            disabled: button.disabled,
          })),
          trace: JSON.stringify(window.trashFocusTrace),
        }))
      )
      throw error
    }
  }
  await restoredFocus(button('Восстановить', planRow))
  await button('Восстановить', planRow).click()
  await groupTab.waitFor({ state: 'detached' })
  await restoredFocus(tabs.locator('button[aria-pressed=true]'))
  const after = await db.rpc('state')
  assert.equal(after.folders.find((f) => f.id === child).parent, project)
  assert.equal(after.boards.find((b) => b.id === board.id).scope, project)
  assert.deepEqual(
    after.items.map((i) => i.folder),
    [project, project, project]
  )
  assert.deepEqual(after.steps, initial.steps)
  assert.equal(after.hasEntityTrash, false)
  await db.rpc('deletePlan', { id: list })
  await groupTab.click()
  await button('Удалить навсегда', planRow).click()
  await button('Удалить навсегда', modal).click()
  await groupTab.waitFor({ state: 'detached' })
  const purged = await db.rpc('state')
  assert.equal(purged.items.length, 3)
  assert.ok(!purged.plans.some((p) => p.id === list) && !purged.hasEntityTrash)
  await restoredFocus(tabs.locator('button[aria-pressed=true]'))
  // When the final non-material object goes away, the section switch itself
  // disappears. Return focus to the surviving shelf view control instead.
  await button('Доски', tabs).click()
  const boardRow = page.locator('.board-trash [data-kind=board]')
  await button('Удалить навсегда', boardRow).click()
  await button('Удалить навсегда', modal).click()
  await tabs.waitFor({ state: 'detached' })
  await page.locator('.view-options .view-toggle button[aria-pressed=true]:focus').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'GROUP TRASH PASS · folder, child, board and cards, ordered steps and progress, cancel, restore and permanent removal'
  )
} finally {
  await browser?.close()
  await db.stop()
}
