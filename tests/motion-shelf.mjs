import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const { ids } = await db.rpc('add', {
    items: [
      ...Array.from({ length: 17 }, (_, i) => ({ title: 'Motion sample ' + i, body: 'Synthetic note ' + i })),
      { title: 'Motion anchor', body: 'Synthetic illustrated anchor' },
    ],
  })
  const anchor = ids.at(-1)
  await db.rpc('addSteps', { plan: 1, ids: [anchor] })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    reducedMotion: 'no-preference',
    viewport: { width: 1280, height: 840 },
  })
  page.setDefaultTimeout(7500)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('polka.language', 'ru')
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => '', writeText: async () => {} },
    })
    // Pause real WAAPI effects at a known intermediate frame. A server/watch
    // round trip must not let a 145 ms exit finish before its cleanup is tested.
    window.shelfMotion = { entries: [] }
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options)
      if (this.matches('.mat-grid > article, .mat-list > article, .mat-exit')) {
        window.shelfMotion.entries.push({ element: this, animation, frames, options })
        animation.pause()
        animation.currentTime = options.duration * 0.15
      }
      return animation
    }
  })
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 24
    const context = canvas.getContext('2d')
    context.fillStyle = '#267557'
    context.fillRect(0, 0, 32, 24)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const cover = await fetch(db.base + '/api/file?cover=' + anchor + '&name=motion.png&plan=0&folder=0', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
    body: Buffer.from(png, 'base64'),
  })
  assert.ok(cover.ok, await cover.text())
  const card = (id) => page.locator('article[data-itemid="' + id + '"]')
  const button = (id) => card(id).locator('.material-body')
  const entryCount = () => page.evaluate(() => window.shelfMotion.entries.length)
  const lastEntry = (id) =>
    page.evaluate((id) => {
      const entry = window.shelfMotion.entries.findLast((e) => e.element.dataset.itemid === String(id))
      return entry && { frames: entry.frames, options: entry.options, state: entry.animation.playState }
    }, id)
  async function add(title) {
    const {
      ids: [id],
    } = await db.rpc('add', { items: [{ title, body: 'Synthetic ' + title }] })
    await card(id).waitFor({ state: 'attached' })
    return id
  }
  async function trash(id) {
    await db.rpc('trash', { ids: [id], trashed: true })
    await card(id).waitFor({ state: 'detached' })
    await page.locator('.mat-exit').waitFor({ state: 'attached' })
  }
  async function finish() {
    await page.evaluate(async () => {
      await Promise.all(
        window.shelfMotion.entries.map(async ({ animation }) => {
          if (animation.playState === 'idle' || animation.playState === 'finished') return
          animation.finish()
          await animation.finished
        })
      )
    })
    await page.waitForFunction(() => !document.querySelector('.mat-exit'))
  }
  async function noSurfaceEntrance(selector) {
    assert.ok((await page.locator(selector).count()) > 0, selector + ' must be mounted')
    assert.equal(
      await page.locator(selector).evaluateAll((nodes) =>
        nodes.every(
          (node) =>
            !getComputedStyle(node)
              .animationName.split(',')
              .some((name) => name.trim() === 'surface-in')
        )
      ),
      true,
      selector + ' must not replay a surface entrance'
    )
  }
  async function heldEffects(withGhost = false) {
    const held = await page.evaluate(() =>
      window.shelfMotion.entries.flatMap(({ element, animation }, index) =>
        animation.playState === 'paused'
          ? [{ index, ghost: element.matches('.mat-exit') && element.isConnected }]
          : []
      )
    )
    assert.ok(held.length > 0, 'cleanup must start with a held component-owned effect')
    if (withGhost)
      assert.ok(
        held.some(({ ghost }) => ghost),
        'cleanup must start with a held exit ghost'
      )
    return held.map(({ index }) => index)
  }
  async function cancelled(held = []) {
    await page.waitForFunction(
      (held) =>
        !document.querySelector('.mat-exit') &&
        window.shelfMotion.entries.every(
          ({ animation }) => animation.playState === 'idle' || animation.playState === 'finished'
        ) &&
        held.every((index) => window.shelfMotion.entries[index].animation.playState === 'idle'),
      held
    )
  }
  await page.goto(db.url)
  await page.waitForFunction((id) => {
    const image = document.querySelector('[data-itemid="' + id + '"] img')
    return image?.complete && image.naturalWidth > 0
  }, anchor)
  await page.evaluate((id) => {
    const state = window.shelfMotion
    state.root = document.querySelector('.mat-grid')
    state.card = document.querySelector('[data-itemid="' + id + '"]')
    state.image = state.card.querySelector('img')
  }, anchor)
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.locator('.quick-search input')
  const initialEntries = await entryCount()
  for (const [query, count] of [
    ['motion', 18],
    // Search matches words independently; "a" also occurs in every "sample".
    ['motion an', 1],
    ['motion anchor', 1],
    ['motion', 18],
    ['', 18],
  ]) {
    await search.fill(query)
    await page.waitForFunction(
      (count) =>
        document.querySelectorAll('.mat-grid > article').length === count &&
        document.querySelector('.quick-search')?.getAttribute('aria-busy') === 'false',
      count
    )
    assert.equal(
      await page.evaluate((id) => {
        const state = window.shelfMotion
        return (
          state.root === document.querySelector('.mat-grid') &&
          state.card === document.querySelector('[data-itemid="' + id + '"]') &&
          state.image === state.card.querySelector('img') &&
          state.image.isConnected
        )
      }, anchor),
      true,
      'typing must retain the root, matching card and loaded image'
    )
    await noSurfaceEntrance('.mat-grid, .quick-search')
    assert.equal(await entryCount(), initialEntries, 'filtering is not a card entrance or FLIP')
  }
  await search.fill('missing synthetic result')
  await page.locator('.empty').waitFor()
  await noSurfaceEntrance('.empty')
  await search.fill('')
  await card(anchor).waitFor()
  await page.keyboard.press('Escape')

  const first = await add('Rapid one')
  const entrance = await lastEntry(first)
  assert.equal(entrance.options.duration, 210)
  assert.equal(entrance.options.easing, 'cubic-bezier(.2,.82,.22,1)')
  assert.equal(entrance.frames[0].opacity, 0)
  const opacity = () => card(first).evaluate((el) => Number(getComputedStyle(el).opacity))
  let previousOpacity = await opacity()
  assert.ok(previousOpacity > 0 && previousOpacity < 1)
  const second = await add('Rapid two')
  assert.ok(
    Math.abs((await lastEntry(first)).frames[0].opacity - previousOpacity) < 0.001,
    'a second addition must continue the first card fade, not snap to one'
  )
  assert.ok((await opacity()) >= previousOpacity && (await opacity()) < 1)
  for (const title of ['Rapid one revised', 'Rapid one final']) {
    previousOpacity = await opacity()
    await db.rpc('edit', { id: first, title, body: 'Synthetic revised note' })
    await card(first).getByText(title, { exact: true }).waitFor()
    const entry = await lastEntry(first)
    assert.ok(
      Math.abs(entry.frames[0].opacity - previousOpacity) < 0.001,
      'an interrupted edit must resume from its actual rendered opacity'
    )
    assert.ok([200, 245].includes(entry.options.duration))
    assert.ok((await opacity()) >= previousOpacity && (await opacity()) < 1)
  }
  const beforeSelection = await entryCount()
  await button(first).focus()
  await page.keyboard.press('x')
  assert.equal(await card(first).evaluate((el) => el.classList.contains('selected')), true)
  assert.equal(await entryCount(), beforeSelection, 'selection must not restart active motion')
  await page.keyboard.press('Escape')
  await finish()
  await db.rpc('edit', { id: anchor, title: 'Motion anchor revised', body: 'Synthetic illustrated anchor' })
  await card(anchor).getByText('Motion anchor revised', { exact: true }).waitFor()
  assert.equal(
    (await lastEntry(anchor)).options.duration,
    200,
    'a settled content edit keeps its established timing'
  )
  await finish()

  await trash(second)
  assert.equal(
    await page
      .locator('.mat-exit')
      .evaluate(
        (ghost) =>
          ghost.inert &&
          ghost.getAttribute('aria-hidden') === 'true' &&
          !ghost.querySelector('[data-itemid], [id], .item-actions, .select-card')
      ),
    true,
    'exit ghosts must be inaccessible and strip interactive controls and IDs'
  )
  const filterEffects = await heldEffects(true)
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('motion')
  await cancelled(filterEffects)
  assert.equal(
    await page.evaluate(() => window.shelfMotion.root === document.querySelector('.mat-grid')),
    true
  )
  await search.fill('')
  await card(first).waitFor()
  await page.keyboard.press('Escape')
  await trash(first)
  // Exercise natural WAAPI finish too, rather than relying exclusively on cancel.
  await page.evaluate(async () => {
    const { animation, options } = window.shelfMotion.entries.findLast((e) => e.element.matches('.mat-exit'))
    if (options.duration !== 145) throw Error('Changed ghost duration')
    animation.play()
    await animation.finished
  })
  await page.waitForFunction(() => !document.querySelector('.mat-exit'))
  await finish()

  const unmount = await add('Unmount exit')
  await trash(unmount)
  const unmountEffects = await heldEffects(true)
  await page.locator('.today-btn').click()
  await page.locator('.study').waitFor()
  await cancelled(unmountEffects)
  await noSurfaceEntrance('.study')
  // An empty library has no pinned sidebar by default.
  await page.getByRole('button', { name: 'Показать панель', exact: true }).click()
  await page.locator('.drawer').getByRole('button', { name: 'Все материалы', exact: true }).click()
  await card(anchor).waitFor()

  for (const [app, os] of [
    [true, false],
    [false, true],
    [true, true],
  ]) {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => document.documentElement.classList.remove('reduce'))
    const live = await add('Preference live ' + app + os)
    const leaving = await add('Preference exit ' + app + os)
    await trash(leaving)
    assert.equal(await card(live).evaluate((el) => getComputedStyle(el).transform !== 'none'), true)
    await page.evaluate(() => {
      const element = document.createElement('div')
      document.body.append(element)
      const animation = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 60000 })
      animation.pause()
      animation.currentTime = 30000
      window.shelfMotion.unrelated = { element, animation }
    })
    if (app) await page.evaluate(() => document.documentElement.classList.add('reduce'))
    if (os) await page.emulateMedia({ reducedMotion: 'reduce' })
    await cancelled()
    assert.equal(await card(live).evaluate((el) => getComputedStyle(el).transform), 'none')
    assert.equal(
      await page.evaluate(() => window.shelfMotion.unrelated.animation.playState),
      'paused',
      'preference changes must cancel only component-owned animations'
    )
    const count = await entryCount()
    await add('Reduced addition ' + app + os)
    assert.equal(await entryCount(), count, 'either reduced preference must suppress new shelf motion')
    await page.evaluate(() => {
      const { element, animation } = window.shelfMotion.unrelated
      animation.cancel()
      element.remove()
    })
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => document.documentElement.classList.remove('reduce'))

  const { ids: windowed } = await db.rpc('add', {
    items: Array.from({ length: 400 }, (_, i) => ({
      title: 'Windowed fixture ' + i,
      body: 'Synthetic row ' + i,
    })),
  })
  await page.keyboard.press('ControlOrMeta+k')
  await search.fill('Windowed fixture')
  await page.locator('.mat-grid[data-windowed]').waitFor()
  await card(windowed.at(-1)).waitFor()
  await page.keyboard.press('Escape')
  // Escape clears the query; all newly added rows are still the first window.
  const windowExit = await add('Virtual-window exit')
  await trash(windowExit)
  await button(windowed.at(-1)).focus()
  const windowEffects = await heldEffects(true)
  const beforeWindow = await entryCount()
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const el = document.activeElement
    return el?.matches('.material-body') && el.closest('article')?.dataset.itemid === '1'
  })
  await cancelled(windowEffects)
  assert.equal(await entryCount(), beforeWindow, 'virtual-window changes must skip FLIP and entrances')
  assert.ok((await page.locator('.mat-grid > article').count()) < 160)
  await db.rpc('edit', { id: ids[0], title: 'Motion end edit', body: 'Synthetic note 0' })
  await card(ids[0]).getByText('Motion end edit', { exact: true }).waitFor()
  const homeEffects = await heldEffects()
  const beforeHome = await entryCount()
  await page.keyboard.press('Home')
  await page.waitForFunction(
    (id) => document.activeElement?.closest('article')?.dataset.itemid === String(id),
    windowed.at(-1)
  )
  await cancelled(homeEffects)
  assert.equal(await entryCount(), beforeHome, 'returning to the first virtual window must not animate')
  await page.keyboard.press('x')
  // Gallery creates no card effects, so exercise it last: every mode change
  // starts in Grid or List with real component-owned motion to cancel.
  for (const [key, mode] of [
    ['Shift+l', 'list'],
    ['Shift+g', 'grid'],
    ['Shift+i', 'gallery'],
  ]) {
    const modeExit = await add('Mode exit ' + mode)
    await trash(modeExit)
    await button(windowed.at(-1)).focus()
    const modeEffects = await heldEffects(true)
    // List exit ghosts share .mat-list; retain the live root while their effects are held.
    const oldRoot = await page
      .locator(':is(.mat-grid, .mat-list, .mat-gallery):not(.mat-exit)')
      .elementHandle()
    const beforeMode = await entryCount()
    await page.keyboard.press(key)
    await page.locator('.mat-' + mode + '[data-windowed]').waitFor()
    await cancelled(modeEffects)
    assert.equal(
      await oldRoot.evaluate((el) => el.isConnected),
      false,
      'view modes keep separate root identity'
    )
    await oldRoot.dispose()
    await page.waitForFunction(
      (id) => document.activeElement?.closest('article')?.dataset.itemid === String(id),
      windowed.at(-1)
    )
    assert.equal(await card(windowed.at(-1)).evaluate((el) => el.classList.contains('selected')), true)
    assert.equal(await entryCount(), beforeMode, 'mode changes must not animate the result surface')
    await noSurfaceEntrance('.mat-' + mode)
  }
  assert.deepEqual(errors, [])
  console.log(
    'MOTION SHELF PASS · retained search DOM/image, interruptible opacity, selection, exit finish/navigation/unmount, OS/app reduced preferences, isolated WAAPI cleanup, virtual windows and mode focus'
  )
} finally {
  await browser?.close()
  await db.stop()
}
