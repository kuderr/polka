// Real Radix portals on an isolated library; clipboard access stays in page memory.
import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const overlay = '[data-slot="dialog-overlay"]'
const surfaces = [
  {
    name: 'dialog',
    selector: '[data-slot="dialog-content"]:not(.preferences):not(.mobile-drawer)',
    origin: '.add-btn',
    descendant: '.folder-select',
    width: 1280,
    enter: 'dialog-in',
    enterMs: 200,
  },
  {
    name: 'preferences',
    selector: '[data-slot="dialog-content"].preferences',
    origin: '.desktop-drawer .drawer-bottom button[aria-label="Настройки"]',
    descendant: '.settings-nav button',
    width: 1280,
    enter: 'prefs-in',
    enterMs: 220,
  },
  {
    name: 'drawer',
    selector: '[data-slot="dialog-content"].mobile-drawer',
    origin: '.drawer-toggle',
    descendant: '.tree-more[aria-label="Действия · Вложенная папка"]',
    width: 360,
    enter: 'slide-drawer',
    enterMs: 215,
  },
]

let server, browser
const watchdog = setTimeout(() => {
  console.error('Motion surface checks exceeded 60 seconds')
  process.exitCode = 1
  void browser?.close()
  void server?.stop()
}, 60000)
watchdog.unref()
const errors = []

// matchMedia and React commit after setViewportSize resolves. Wait for the
// corresponding drawer, not just CSS width, before activating its toggle.
async function viewport(page, width) {
  await page.setViewportSize({ width, height: 840 })
  await page.waitForFunction((wide) => {
    const desktop = document.querySelector('.desktop-drawer')
    const toggle = document.querySelector('.drawer-toggle')
    return wide ? !!desktop : !desktop && toggle?.getAttribute('aria-expanded') === 'false'
  }, width >= 930)
}

// Sample the actual CSSAnimation at its midpoint, then restore its current time.
// This checks computed geometry, not just declarations or keyframe text.
async function open(page, surface, duringEntry = false) {
  await viewport(page, surface.width)
  const origin = page.locator(surface.origin)
  await origin.focus()
  await origin.press('Enter')
  const content = page.locator(surface.selector)
  await content.waitFor({ state: 'attached' })
  const info = await content.evaluate(async (node, pause) => {
    const style = getComputedStyle(node)
    // WebKit also exposes Tailwind's custom-property CSSTransitions here.
    const animation = node
      .getAnimations()
      .find((a) => a.effect?.target === node && a.animationName === style.animationName)
    const duration = parseFloat(style.animationDuration) * 1000
    const time = animation?.currentTime
    if (animation && duration) {
      if (pause) animation.pause()
      animation.currentTime = duration / 2
    }
    const matrix = new DOMMatrix(getComputedStyle(node).transform)
    const result = {
      name: style.animationName,
      duration,
      x: matrix.m41,
      y: matrix.m42,
      scale: matrix.m11,
      pointer: style.pointerEvents,
      active: !!animation && animation.playState !== 'finished',
    }
    if (!pause) {
      if (animation && duration) animation.currentTime = time
      await Promise.allSettled(node.getAnimations().map((a) => a.finished))
    }
    return result
  }, duringEntry)
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.contains(document.activeElement),
    surface.selector
  )
  return info
}

// Observe the actual closing commit, not an outgoing visual frame. Interactive
// surfaces must detach immediately even when their opening animation is paused.
async function armExit(page, surface, { reopen = false } = {}) {
  await page.locator(surface.selector).locator(surface.descendant).first().focus()
  await page.locator('[data-slot="tooltip-content"]').waitFor({ state: 'detached' })
  await page.evaluate(
    ({ selector, origin, overlay, reopen }) => {
      window.motionProbe?.cleanup()
      const nodes = [document.querySelector(selector), document.querySelector(overlay)]
      if (nodes.some((node) => !node)) throw Error('Expected content and overlay')
      const probe = (window.motionProbe = { content: nodes[0], nodes, closed: false })
      const observer = new MutationObserver(() => {
        if (probe.closed || nodes[0].dataset.state !== 'closed') return
        probe.closed = true
        probe.connected = nodes.map((node) => node.isConnected)
        observer.disconnect()
        if (reopen) {
          const trigger = document.querySelector(origin)
          trigger.focus()
          trigger.click()
        }
      })
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-state'],
      })
      probe.cleanup = () => observer.disconnect()
    },
    { selector: surface.selector, origin: surface.origin, overlay, reopen }
  )
}

function axis(info, surface, entering = false) {
  if (surface.name === 'dialog') {
    assert.ok(Math.abs(info.x) < 0.01 && info.y > 0, 'Centered dialog must move vertically')
    assert.ok(info.scale > 0.97 && info.scale < 1, 'Centered dialog must scale subtly')
  } else {
    assert.ok(Math.abs(info.y) < 0.01, surface.name + ' must not move vertically')
    assert.ok(
      surface.name === 'drawer' ? info.x < 0 : info.x > 0,
      surface.name + ' must leave on its own side'
    )
    assert.equal(info.scale, 1, surface.name + ' must not inherit centered-dialog scaling')
    if (!entering && surface.name === 'preferences') assert.ok(info.x <= 12)
  }
}

async function cleared(page, surface) {
  await page.locator(surface.selector).waitFor({ state: 'detached' })
  await page.locator(overlay).waitFor({ state: 'detached' })
  await page.waitForFunction(
    (selector) => document.activeElement === document.querySelector(selector),
    surface.origin
  )
  const state = await page.evaluate(() => ({
    dialogs: document.querySelectorAll('[data-slot="dialog-content"]').length,
    overlays: document.querySelectorAll('[data-slot="dialog-overlay"]').length,
    pointer: getComputedStyle(document.body).pointerEvents,
    locked: document.body.hasAttribute('data-scroll-locked'),
  }))
  assert.deepEqual(state, { dialogs: 0, overlays: 0, pointer: 'auto', locked: false })
}

async function outgoing(page, surface, options = {}) {
  await armExit(page, surface, options)
  await page.keyboard.press('Escape')
  assert.deepEqual(
    await page.evaluate(() => window.motionProbe.connected),
    [false, false],
    'The closing commit retained a real focus/Escape layer'
  )
  if (options.reopen) {
    const content = page.locator(surface.selector + '[data-state="open"]')
    await content.waitFor()
    // Wait for the real new entry, not a fixed grace period for the old owner.
    await content.evaluate(async (node) => {
      await Promise.allSettled(node.getAnimations().map((animation) => animation.finished))
    })
    assert.deepEqual(
      await content.evaluate((node) => ({
        focus: node.contains(document.activeElement),
        dialogs: document.querySelectorAll('[data-slot="dialog-content"]').length,
        overlays: document.querySelectorAll('[data-slot="dialog-overlay"]').length,
      })),
      { focus: true, dialogs: 1, overlays: 1 }
    )
  } else await cleared(page, surface)
  await page.evaluate(() => window.motionProbe.cleanup())
}

async function toggleSettings(page, mode) {
  const surface = surfaces[1]
  await viewport(page, surface.width)
  await page.setViewportSize({ width: surface.width, height: 480 })
  const shortcut = 'ControlOrMeta+,'
  const panel = page.locator(surface.selector)
  await page.locator(surface.origin).focus()
  await page.keyboard.press(shortcut)
  await panel.waitFor()
  const language = panel.locator('.language-pref [role=combobox]')
  await language.focus()
  if (mode === 'normal') {
    await language.press('Enter')
    await page.getByRole('listbox').waitFor()
    await page.keyboard.press(shortcut)
    await page.getByRole('listbox').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('listbox').waitFor({ state: 'detached' })
    await language.focus()
  }
  const scroll = await panel.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
    const body = el.querySelector('.settings')
    body.scrollTop = 90
    // The root reserves space for a native scrollbar on some platforms.
    // Measure travel from the open panel, not the outer edge of the viewport.
    const openRight = el.getBoundingClientRect().right
    // Sample at the closing commit so a busy runner cannot miss the whole fade.
    window.settingsExit = null
    const observer = new MutationObserver(() => {
      if (el.isConnected) return
      observer.disconnect()
      const layer = document.querySelector('.preferences-exit')
      if (!layer) return
      const copy = layer.firstElementChild
      const [fade] = layer.getAnimations()
      const [slide] = copy.getAnimations()
      const duration = fade.effect.getTiming().duration
      slide.currentTime = 0
      const startRight = copy.getBoundingClientRect().right
      slide.currentTime = fade.currentTime = duration / 2
      window.settingsExit = {
        duration,
        opacity: Number(getComputedStyle(layer).opacity),
        startOffset: startRight - openRight,
        x: copy.getBoundingClientRect().right - startRight,
        inert: layer.inert && layer.getAttribute('aria-hidden') === 'true',
        pointer: getComputedStyle(copy.querySelector('button')).pointerEvents,
        ids: layer.querySelectorAll('[id]').length,
        scroll: copy.querySelector('.settings').scrollTop,
      }
    })
    observer.observe(document.body, { childList: true })
    return body.scrollTop
  })
  assert.ok(scroll > 0)
  await page.keyboard.press(shortcut)
  await cleared(page, surface)
  const exit = await page.evaluate(() => window.settingsExit)
  if (mode === 'normal') {
    assert.equal(exit.duration, 150)
    assert.ok(exit.opacity > 0 && exit.opacity < 1)
    assert.ok(Math.abs(exit.startOffset) < 0.5, `Settings jumped ${exit.startOffset}px on close`)
    assert.ok(exit.x > 0 && exit.x < 26, `Settings moved ${exit.x}px at the midpoint`)
    assert.ok(exit.inert)
    assert.equal(exit.pointer, 'none')
    assert.equal(exit.ids, 0)
    assert.equal(exit.scroll, scroll)
    await page.locator('.preferences-exit').waitFor({ state: 'detached' })
    // Reopen while a close is in flight. A stale exit must not cover the new panel.
    await page.keyboard.press(shortcut)
    await panel.waitFor()
    await deferCloseAutoFocus(page)
    await page.keyboard.press(shortcut)
    await panel.waitFor({ state: 'detached' })
    assert.ok(await page.evaluate(() => document.activeElement === document.body))
    await page.keyboard.press(shortcut)
    await panel.waitFor()
    await page.evaluate(() => window.finishClose())
    assert.equal(await page.locator('.preferences-exit').count(), 0)
    await panel.locator('[data-slot=dialog-close]').click()
    await cleared(page, surface)
  } else assert.equal(exit, null)
}

// Disposal follows close-autofocus even though the interactive portal exits
// instantly. Reopening must start a new form/section rather than revive a draft.
async function ownerDisposal(page, surface) {
  await viewport(page, surface.width)
  const origin = page.locator(surface.origin)
  const content = page.locator(surface.selector)
  await origin.focus()
  await origin.press('Enter')
  await content.waitFor()
  if (surface.name === 'dialog')
    await content.getByRole('textbox', { name: 'Ссылки или заметка', exact: true }).fill('Несохранённый ввод')
  else {
    await content.locator('.settings-nav button').filter({ hasText: 'Горячие клавиши' }).click()
    assert.equal(await content.locator('.settings-nav [aria-current="page"]').innerText(), 'Горячие клавиши')
  }
  await page.keyboard.press('Escape')
  await cleared(page, surface)
  await origin.press('Enter')
  await content.waitFor()
  if (surface.name === 'dialog')
    assert.equal(
      await content.getByRole('textbox', { name: 'Ссылки или заметка', exact: true }).inputValue(),
      '',
      'Closed capture owner retained its unsaved draft'
    )
  else
    assert.equal(
      await content.locator('.settings-nav [aria-current="page"]').innerText(),
      'Основные',
      'Closed preferences owner retained its section'
    )
  await page.keyboard.press('Escape')
  await cleared(page, surface)
}

// Queue Radix's delayed callbacks instead of racing a fixed delay on CI.
async function deferCloseAutoFocus(page) {
  await page.evaluate(() => {
    const schedule = window.setTimeout
    const closed = new Promise((resolve) => {
      window.finishClose = () => {
        window.setTimeout = schedule
        delete window.finishClose
        resolve()
      }
    })
    window.setTimeout = (fn, ms, ...args) =>
      ms === 0 && typeof fn === 'function'
        ? schedule(() => closed.then(() => fn(...args)), 0)
        : schedule(fn, ms, ...args)
  })
}

// Open a different panel after the old content unmounts but before Radix's
// deferred close-autofocus callback. The old owner must not dispose the new one.
async function replacementOwner(page, lateClose = false) {
  const [dialog, preferences] = surfaces
  await open(page, preferences)
  if (lateClose) await deferCloseAutoFocus(page)
  await page.locator(preferences.selector).evaluate((node) => {
    const observer = new MutationObserver(() => {
      if (node.isConnected) return
      observer.disconnect()
      const trigger = document.querySelector('.add-btn')
      trigger.focus()
      trigger.click()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.keyboard.press('Escape')
  const content = page.locator(dialog.selector)
  const field = content.getByRole('textbox', { name: 'Ссылки или заметка', exact: true })
  await field.fill('Ввод новой панели')
  await content.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations().map((animation) => animation.finished))
  })
  assert.equal(await content.getAttribute('data-state'), 'open')
  assert.equal(await field.inputValue(), 'Ввод новой панели')
  assert.equal(await field.evaluate((node) => document.activeElement === node), true)
  assert.equal(await page.locator(overlay).count(), 1)
  await page.keyboard.press('Escape')
  if (lateClose) {
    await content.waitFor({ state: 'detached' })
    await page.evaluate(() => window.finishClose())
  }
  await cleared(page, dialog)
}

// Resolve an already decoded reply in the removal microtask, before Radix's
// deferred close-autofocus. Loading must not resurrect a never-opened root.
async function delayedDetailOwner(page, id) {
  await viewport(page, 1280)
  const cardSelector = `[data-itemid="${id}"] .material-body`
  const card = page.locator(cardSelector)
  const surface = { ...surfaces[0], selector: '[data-slot="dialog-content"]', origin: cardSelector }
  const content = page.locator(surface.selector)
  const detail = page.locator('.card-dialog')
  const reads = []
  const requested = (request) => {
    if (request.url() !== server.base + '/api/rpc') return
    const data = request.postDataJSON()
    if (data?.op === 'cardBody' && data.id === id) reads.push(data.version)
  }
  const settle = () =>
    page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const noEditEffect = async () =>
    assert.equal(
      await page.evaluate(() =>
        window.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyE', key: 'E', shiftKey: true, cancelable: true })
        )
      ),
      true,
      'A closed Detail retained its global edit shortcut'
    )
  let row = (await server.rpc('state')).items.find((item) => item.id === id)
  let revision = 0
  const revise = async () => {
    const title = 'Задержанная заметка · ' + ++revision
    await server.rpc('edit', { id, version: row.updated, title, body: row.body + ' Редакция ' + revision })
    row = (await server.rpc('state')).items.find((item) => item.id === id)
    await page.waitForFunction(({ selector, title }) => document.querySelector(selector)?.title === title, {
      selector: cardSelector,
      title,
    })
    await settle()
  }
  page.on('request', requested)
  try {
    await delayDetailBody(page, id)
    await card.focus()
    await card.press('Enter')
    await content.getByRole('status').waitFor()
    await page.waitForFunction(() => !!window.deliverDetailBody)
    await content.evaluate((node) => {
      const observer = new MutationObserver(() => {
        if (node.isConnected) return
        observer.disconnect()
        window.deliverDetailBody()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    await page.keyboard.press('Escape')
    await cleared(page, surface)
    await page.waitForFunction(() => window.detailBodyDelivered)
    await settle()
    assert.equal(await detail.count(), 0, 'Loading resolved into a closed, never-opened Dialog')
    await noEditEffect()
    await revise()
    assert.equal(reads.length, 1, 'A disposed loading owner read a newer full note')

    await card.press('Enter')
    await detail.locator('.detail-text').waitFor()
    assert.equal(await detail.locator('.detail-text').textContent(), row.body)
    assert.equal(reads.length, 2)
    await page.keyboard.press('Shift+E')
    await detail.getByRole('textbox', { name: 'Название', exact: true }).waitFor()
    await detail.getByRole('button', { name: 'Отмена', exact: true }).click()
    await detail.locator('.detail-text').waitFor()
    await detail.evaluate((node) => {
      const observer = new MutationObserver(() => {
        if (node.isConnected) return
        observer.disconnect()
        window.closedDetailShortcut = window.dispatchEvent(
          new KeyboardEvent('keydown', {
            code: 'KeyE',
            key: 'E',
            shiftKey: true,
            cancelable: true,
          })
        )
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    await page.keyboard.press('Escape')
    await cleared(page, surface)
    assert.equal(
      await page.evaluate(() => window.closedDetailShortcut),
      true,
      'Retained closed LoadedDetail consumed edit before owner disposal'
    )
    await revise()
    await server.rpc('trash', { ids: [id], trashed: true })
    await server.rpc('purge', { ids: [id] })
    await card.waitFor({ state: 'detached' })
    await settle()
    assert.equal(await content.count(), 0)
    assert.equal(reads.length, 2, 'A closed loaded owner restarted the full-item hook')
    await noEditEffect()
  } finally {
    page.off('request', requested)
  }
}

async function delayDetailBody(page, id) {
  await page.evaluate((id) => {
    delete window.deliverDetailBody
    window.detailBodyDelivered = false
    const json = Response.prototype.json
    Response.prototype.json = async function () {
      const data = await json.call(this)
      if (data?.id === id && typeof data.body === 'string') {
        Response.prototype.json = json
        await new Promise((resolve) => {
          window.deliverDetailBody = resolve
        })
        window.detailBodyDelivered = true
      }
      return data
    }
  }, id)
}

// An external command may open a card without ever focusing its shelf tile.
// Carry that origin across the genuine Loading -> LoadedDetail replacement.
async function externalDetailOrigin(page, id) {
  await viewport(page, 1280)
  await delayDetailBody(page, id)
  await page.evaluate((id) => {
    const trigger = document.createElement('button')
    trigger.id = 'external-detail-origin'
    trigger.textContent = 'Открыть тестовый материал'
    trigger.onclick = () => document.querySelector(`[data-itemid="${id}"] .material-body`).click()
    document.body.append(trigger)
  }, id)
  const origin = page.locator('#external-detail-origin')
  await origin.focus()
  await origin.press('Enter')
  await page.getByRole('status').filter({ hasText: 'Загружаю заметку…' }).waitFor()
  await page.waitForFunction(() => !!window.deliverDetailBody)
  await page.evaluate(() => window.deliverDetailBody())
  const detail = page.locator('.card-dialog')
  await detail.locator('.detail-text').waitFor()
  await detail.evaluate(async (node) => {
    await Promise.allSettled(node.getAnimations().map((animation) => animation.finished))
  })
  assert.equal(
    await detail.evaluate((node) => node.contains(document.activeElement)),
    true,
    'Loading close callback stole focus from the loaded detail'
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.id === 'external-detail-origin')

  await origin.press('Enter')
  await detail.waitFor()
  await detail.evaluate((node) => {
    const observer = new MutationObserver(() => {
      if (node.isConnected) return
      observer.disconnect()
      document.querySelector('.add-btn').focus()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.keyboard.press('Escape')
  await cleared(page, { ...surfaces[0], origin: '.add-btn' })
  assert.equal(await page.locator('.add-btn').evaluate((node) => node === document.activeElement), true)
  await origin.evaluate((node) => node.remove())
}

async function nestedPopover(page, surface) {
  const folder = page.locator(surface.selector).getByRole('combobox', { name: 'Папка', exact: true })
  await folder.press('Enter')
  const popover = page.locator('[data-slot="popover-content"]')
  await popover.waitFor()
  await page.keyboard.press('Escape')
  await popover.waitFor({ state: 'detached' })
  assert.equal(await page.locator(surface.selector).getAttribute('data-state'), 'open')
  await page.waitForFunction(() => document.activeElement?.matches('.folder-select'))
}

async function nestedTreeMenu(page, surface) {
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true)
  const more = page.locator(surface.selector).locator(surface.descendant)
  assert.equal(await more.evaluate((node) => getComputedStyle(node).pointerEvents), 'auto')
  await more.press('Enter')
  const menu = page.locator('[data-slot="dropdown-menu-content"]')
  await menu.waitFor()
  await menu.getByRole('menuitem', { name: 'Переименовать или перенести', exact: true }).waitFor()
  assert.equal(await page.locator(surface.selector).getAttribute('data-state'), 'open')
  assert.ok(
    await menu.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth + 1 && box.top >= 0 && box.bottom <= innerHeight + 1
    }),
    'The real tree menu must remain reachable in the mobile drawer'
  )
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  await page.waitForFunction(
    (selector) => document.activeElement === document.querySelector(selector),
    surface.selector + ' ' + surface.descendant
  )
}

async function dropdownDialogOrigin(page) {
  await viewport(page, 1280)
  const selector = '.desktop-drawer .tree-more[aria-label="Действия · Вложенная папка"]'
  await page.locator(selector).press('Enter')
  await page.getByRole('menuitem', { name: 'Переименовать или перенести', exact: true }).press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Изменить папку', exact: true })
  await dialog.getByRole('textbox', { name: 'Название', exact: true }).waitFor()
  await page.getByRole('menu', { includeHidden: true }).waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.locator(overlay).waitFor({ state: 'detached' })
  await page.waitForFunction(
    (selector) => document.activeElement === document.querySelector(selector),
    selector
  )
}

async function nestedManualCopy(page, id, nestedCard = false) {
  await viewport(page, 1280)
  const cardSelector = `[data-itemid="${id}"] .material-body`
  const card = page.locator(cardSelector)
  const detail = page.locator('.card-dialog')
  const menuSelector = '.card-dialog[data-state="open"] .detail-foot [aria-haspopup="menu"]'
  await card.focus()
  if (nestedCard) {
    await card.press('Enter')
    await detail.waitFor()
    await page.locator(menuSelector).press('Enter')
  } else await card.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Копирование и экспорт', exact: true }).press('ArrowRight')
  await page.getByRole('menuitem', { name: 'Сохранить как Markdown…', exact: true }).press('Enter')
  const dialog = page.getByRole('dialog', {
    name: 'Сохранить как Markdown',
    exact: true,
    includeHidden: true,
  })
  const manual = page.getByRole('dialog', {
    name: 'Скопируй выделенный текст',
    exact: true,
    includeHidden: true,
  })
  const copy = dialog.getByRole('button', { name: 'Скопировать', exact: true })
  await copy.waitFor()
  await page.evaluate(() => {
    window.denyClipboard = true
  })
  await copy.press('Enter')
  const field = manual.getByRole('textbox', { name: 'Скопируй выделенный текст', exact: true })
  await field.waitFor()
  assert.equal(await field.inputValue(), '# Проверка возврата фокуса\n\nТолько тестовый текст')
  assert.ok(
    await field.evaluate(
      (node) =>
        document.activeElement === node &&
        node.selectionStart === 0 &&
        node.selectionEnd === node.value.length
    )
  )
  assert.equal(await dialog.getAttribute('data-state'), 'open')
  assert.equal(
    await page.locator(overlay).count(),
    nestedCard ? 3 : 2,
    'Expected every stacked dialog portal'
  )
  if (nestedCard) assert.equal(await detail.getAttribute('data-state'), 'open')
  await page.keyboard.press('Escape')
  await manual.waitFor({ state: 'detached' })
  await page.waitForFunction(() => {
    const owner = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].find((node) =>
      node.textContent.includes('Сохранить как Markdown')
    )
    return [...(owner?.querySelectorAll('button') ?? [])].some(
      (button) =>
        button.textContent.trim() === 'Скопировать' && document.activeElement === button && !button.disabled
    )
  })
  assert.equal(
    await page.locator(overlay).count(),
    nestedCard ? 2 : 1,
    'Only the nested manual layer may close'
  )
  await page.evaluate(() => {
    window.denyClipboard = false
  })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  // Export's explicit onCloseAutoFocus must still win over the generic fallback.
  if (nestedCard) {
    await page.waitForFunction(
      (selector) => document.activeElement === document.querySelector(selector),
      menuSelector
    )
    assert.equal(await detail.getAttribute('data-state'), 'open')
    assert.equal(await page.locator(overlay).count(), 1, 'Export must leave the card layer open')
    await page.keyboard.press('Escape')
    await detail.waitFor({ state: 'detached' })
  }
  await page.locator(overlay).waitFor({ state: 'detached' })
  await page.waitForFunction(
    (selector) => document.activeElement === document.querySelector(selector),
    cardSelector
  )
}

try {
  server = await start(await fresh())
  await server.rpc('previews', { done: false })
  const { id: project } = await server.rpc('folder', { name: 'Проверка дерева' })
  await server.rpc('folder', { name: 'Вложенная папка', folder: project })
  const {
    ids: [exportCard],
  } = await server.rpc('add', {
    items: [{ title: 'Проверка возврата фокуса', body: 'Только тестовый текст' }],
  })
  // These subcases must not share Detail's resolved useFullItem state when a
  // deliberate focus change lets cleared() finish before deferred owner disposal.
  const {
    ids: [externalCard, longCard],
  } = await server.rpc('add', {
    items: [
      { title: 'Внешний источник', body: 'Полный текст для внешнего источника. '.repeat(120) },
      { title: 'Задержанная заметка', body: 'Полный текст без внешних ссылок. '.repeat(120) },
    ],
  })
  const { identity } = await server.rpc('state')
  browser = await launchBrowser()
  for (const mode of ['normal', 'os-reduced', 'local-reduced']) {
    const context = await browser.newContext({
      locale: 'ru-RU',
      hasTouch: true,
      viewport: { width: 1280, height: 840 },
      reducedMotion: mode === 'os-reduced' ? 'reduce' : 'no-preference',
    })
    try {
      await context.addInitScript(
        ({ localReduced, identity, project }) => {
          localStorage.setItem('polka.language', 'ru')
          localStorage.setItem('polka.sidebar', '1')
          localStorage.setItem('polka.expanded.' + identity, JSON.stringify([project]))
          localStorage.setItem('polka.reduce', localReduced ? '1' : '0')
          let text = ''
          Object.defineProperty(navigator, 'clipboard', {
            value: {
              readText: async () => text,
              writeText: async (value) => {
                if (window.denyClipboard) throw new DOMException('Test clipboard denied', 'NotAllowedError')
                text = value
              },
            },
          })
        },
        { localReduced: mode === 'local-reduced', identity, project }
      )
      const page = await context.newPage()
      page.setDefaultTimeout(2500)
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto(await server.link())
      await page.locator('.add-btn').waitFor()
      assert.deepEqual(
        await page.evaluate(() => ({
          os: matchMedia('(prefers-reduced-motion: reduce)').matches,
          local: document.documentElement.classList.contains('reduce'),
        })),
        { os: mode === 'os-reduced', local: mode === 'local-reduced' }
      )
      await toggleSettings(page, mode)
      for (const surface of surfaces) {
        const entry = await open(page, surface)
        assert.equal(entry.name, surface.enter)
        assert.equal(entry.duration, mode === 'normal' ? surface.enterMs : 0)
        assert.equal(entry.pointer, 'auto')
        if (surface.name === 'drawer') await nestedTreeMenu(page, surface)
        if (mode === 'normal') {
          axis(entry, surface, true)
          if (surface.name === 'dialog') await nestedPopover(page, surface)
          await outgoing(page, surface)
          const interrupted = await open(page, surface, true)
          assert.equal(interrupted.active, true)
          await outgoing(page, surface, { reopen: true })
          // A stale close callback must not remove the reopened owner.
          await outgoing(page, surface)
        } else {
          assert.equal(entry.x, 0)
          assert.equal(entry.y, 0)
          assert.equal(entry.scale, 1)
          await outgoing(page, surface)
        }
        if (surface.name !== 'drawer') await ownerDisposal(page, surface)
        console.log(mode + ': ' + surface.name + ' passed')
      }
      await replacementOwner(page)
      if (mode === 'local-reduced') await replacementOwner(page, true)
      await dropdownDialogOrigin(page)
      if (mode === 'normal') {
        await externalDetailOrigin(page, externalCard)
        await delayedDetailOwner(page, longCard)
      }
      await nestedManualCopy(page, exportCard)
      await nestedManualCopy(page, exportCard, true)
      console.log(mode + ': keyboard menu origin and two-/three-layer manual copy passed')
    } finally {
      await context.close()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Motion surfaces: instant safe close, entry axis/interruption, replacement, focus and independent reductions passed'
  )
} finally {
  clearTimeout(watchdog)
  await browser?.close()
  await server?.stop()
}
