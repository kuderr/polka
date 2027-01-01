// Trusted keyboard input and retained native callbacks on a synthetic library.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const name = 'Проверка отмены'
  const { id } = await db.rpc('folder', { name })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    localStorage.setItem('polka.language', 'ru')
    localStorage.setItem('polka.sidebar', '1')
    let text = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        readText: async () => text,
        writeText: async (value) => {
          text = value
        },
      },
    })
  })
  const errors = [],
    writes = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (request.url() !== db.base + '/api/rpc') return
    const args = request.postDataJSON()
    if (['folder', 'deleteFolder'].includes(args?.op)) writes.push(args)
  })
  await page.goto(await db.link())
  const dialog = page.getByRole('dialog')
  const content = page.locator('[data-slot="dialog-content"]')
  const remove = dialog.getByRole('button', { name: 'Удалить', exact: true })
  async function open(command) {
    // An intentional Enter after cancellation may reopen this harmless modal menu.
    // Use a real outside pointer: locator.click waits for its pointer-disabled target.
    // No extra Escape masks a stale layer; dismissal must release the body lock.
    const title = page.locator('.page-title')
    await title.waitFor({ state: 'visible' })
    // Radix attaches its outside-pointer listener in a later task. Let a
    // reopened menu finish entering before the single cleanup click.
    await page.getByRole('menu').evaluateAll(async (menus) => {
      await Promise.allSettled(menus.flatMap((menu) => menu.getAnimations().map((a) => a.finished)))
    })
    const bounds = await title.boundingBox()
    assert.ok(bounds, 'The outside-pointer target has no visible bounds')
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await page.getByRole('menu').waitFor({ state: 'hidden' })
    await page.waitForFunction(
      () =>
        document.body.style.pointerEvents !== 'none' &&
        getComputedStyle(document.body).pointerEvents !== 'none'
    )
    await page.getByRole('button', { name: 'Действия · ' + name, exact: true }).press('Enter')
    await page.getByRole('menuitem', { name: command, exact: true }).press('Enter')
    await dialog.waitFor()
  }
  async function unchanged() {
    assert.deepEqual(writes, [], 'A cancelled operation reached the API')
    assert.equal((await db.rpc('state')).folders.find((folder) => folder.id === id)?.name, name)
  }

  await open('Удалить папку')
  await remove.focus()
  await remove.evaluate((node) => {
    window.retainedDelete = node
  })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  assert.equal(await content.count(), 0, 'Escape retained an interactive delete surface')
  await page.evaluate(() => {
    window.retainedDelete.click()
    window.retainedDelete.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  await unchanged()

  await open('Удалить папку')
  await remove.focus()
  await page.keyboard.down('Space')
  await page.keyboard.press('Escape')
  await page.keyboard.up('Space')
  assert.equal(await content.count(), 0)
  await unchanged()

  await open('Переименовать или перенести')
  await dialog.getByRole('textbox', { name: 'Название', exact: true }).fill('Не сохранять')
  await content.evaluate((node) => {
    window.retainedForm = node.querySelector('form')
    window.retainedSubmit = node.querySelector('button[type="submit"]')
  })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.evaluate(() => {
    window.retainedSubmit.click()
    window.retainedForm.requestSubmit()
    window.retainedForm.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  })
  await unchanged()

  // Normally nothing stays mounted. An injected stylesheet deliberately holds
  // one closed root to exercise inert/capture defence, not an outgoing-frame UX.
  const retainedStyle = await page.addStyleTag({
    content: `
    @keyframes test-retained-surface { from { opacity: 1 } to { opacity: 0 } }
    [data-slot="dialog-content"].test-retain[data-state="closed"] {
      animation: test-retained-surface 1s linear paused !important;
    }
  `,
  })
  async function holdClosed(command) {
    await open(command)
    await content.evaluate((node) => {
      node.classList.add('test-retain')
      window.retainedSurface = node
      window.retainedDelete = [...node.querySelectorAll('button')].find(
        (button) => button.textContent.trim() === 'Удалить'
      )
      window.retainedForm = node.querySelector('form')
      window.retainedSubmit = node.querySelector('button[type="submit"]')
    })
    await page.keyboard.press('Escape')
    assert.deepEqual(
      await page.evaluate(() => ({
        connected: window.retainedSurface.isConnected,
        state: window.retainedSurface.dataset.state,
        inert: window.retainedSurface.inert,
      })),
      { connected: true, state: 'closed', inert: true }
    )
  }
  async function releaseClosed() {
    await page.evaluate(() =>
      window.retainedSurface.getAnimations().forEach((animation) => animation.finish())
    )
    await content.waitFor({ state: 'detached' })
  }
  await holdClosed('Удалить папку')
  await page.evaluate(() => {
    window.retainedDelete.click()
    window.retainedDelete.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  await unchanged()
  await releaseClosed()
  await holdClosed('Переименовать или перенести')
  await page.evaluate(() => {
    window.retainedSubmit.click()
    window.retainedForm.requestSubmit()
    window.retainedForm.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  })
  await unchanged()
  await releaseClosed()
  await retainedStyle.evaluate((node) => node.remove())

  // Positive control: the same open button still performs exactly one delete.
  await open('Удалить папку')
  await remove.focus()
  const deleted = page.waitForResponse(
    (response) =>
      response.url() === db.base + '/api/rpc' && response.request().postDataJSON()?.op === 'deleteFolder'
  )
  await page.keyboard.press('Enter')
  assert.equal((await deleted).ok(), true)
  await content.waitFor({ state: 'detached' })
  assert.deepEqual(
    writes.map(({ op, id }) => ({ op, id })),
    [{ op: 'deleteFolder', id }]
  )
  assert.equal(
    (await db.rpc('state')).folders.some((folder) => folder.id === id),
    false
  )
  assert.deepEqual(errors, [])
  console.log(
    'Exit safety: Escape→Enter, Space across close, cancelled form/native callbacks, inert retained content and one-delete control passed'
  )
} finally {
  await browser?.close()
  await db.stop()
}
