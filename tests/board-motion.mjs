import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'

// Run separately from throughput/performance suites: these checks observe motion.
const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const nodes = [...'abcdef'].map((id, i) => ({
    id,
    kind: 'note',
    text: id.toUpperCase(),
    w: 230,
    h: 180,
    x: (i % 3) * 320,
    y: Math.floor(i / 3) * 265,
  }))
  const small = await db.rpc('saveBoard', {
    name: 'Motion',
    scene: { nodes, edges: ['ab', 'bc', 'de'].map((id) => ({ id, from: id[0], to: id[1] })) },
  })
  const before = await db.rpc('board', { id: small.id })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(7500)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => '', writeText: async () => {} },
    })
  })
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const node = (id) => page.locator('.react-flow__node[data-id="' + id + '"]')
  const canvas = page.locator('.work-area')
  const focus = page.locator('.board-focus[role=toolbar]')
  const matrix = () =>
    page.locator('.react-flow__viewport').evaluate((el) => {
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return { x: m.e, y: m.f, zoom: m.a }
    })
  async function atZoom(expected) {
    await page.waitForFunction((zoom) => {
      const v = document.querySelector('.react-flow__viewport')
      const renderer = document.querySelector('.react-flow__renderer')
      // Near the easing endpoint a rounded matrix can match before D3 ends.
      // Camera snapshots must observe completion, not just a close zoom frame.
      return (
        v &&
        renderer?.__zoom &&
        !renderer.__transition &&
        Math.abs(renderer.__zoom.k - zoom) < 1e-8 &&
        Math.abs(new DOMMatrix(getComputedStyle(v).transform).a - zoom) < 0.00001
      )
    }, expected)
  }
  // Firefox rounds the CSS matrix to six significant digits. Multiplying
  // that value and rounding again can exceed the rendering tolerance even
  // when the camera is exactly right. Derive the target from its full scale.
  const cameraZoom = () => page.locator('.react-flow__renderer').evaluate((el) => el.__zoom.k)
  async function burst(steps) {
    await page.evaluate((steps) => {
      for (const n of steps)
        document
          .querySelector('.board-zoom button[aria-label="' + (n > 0 ? 'Увеличить' : 'Уменьшить') + '"]')
          .click()
    }, steps)
  }
  async function reset() {
    await page.locator('.zoom-value').click()
    await atZoom(1)
  }
  async function frames() {
    await page.evaluate(() => {
      window.boardFrames = []
      window.boardFramesDone = false
      let start
      function frame() {
        const v = document.querySelector('.react-flow__viewport')
        if (v) {
          start ??= performance.now()
          window.boardFrames.push(getComputedStyle(v).transform)
        }
        if (start === undefined || performance.now() - start < 360) requestAnimationFrame(frame)
        else window.boardFramesDone = true
      }
      requestAnimationFrame(frame)
    })
  }
  async function frameResult() {
    await page.waitForFunction(() => window.boardFramesDone)
    return page.evaluate(() => [...new Set(window.boardFrames)])
  }
  async function pan(button = 'left') {
    const box = await canvas.boundingBox()
    const x = box.x + 70,
      y = box.y + box.height - 190
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x + 45, y - 20, { steps: 4 })
    await page.mouse.up({ button })
  }

  await page.goto(db.url)
  await frames()
  await button('Доска').click()
  await node('a').waitFor()
  const initialFrames = await frameResult()
  assert.ok(initialFrames.length > 0)
  assert.ok(
    initialFrames.filter((v) => v !== 'matrix(1, 0, 0, 1, 0, 0)').length <= 1,
    'initial unsaved-camera fit must not interpolate through intermediate transforms'
  )
  assert.equal(
    await node('a')
      .locator('.board-block')
      .evaluate((el) => getComputedStyle(el).animationName),
    'none'
  )
  assert.equal(await node('a').evaluate((el) => getComputedStyle(el).transitionProperty), 'opacity')

  await reset()
  await burst([1, 1, 1, 1, 1])
  await atZoom(1.24 ** 5)
  await reset()
  await burst([1, 1, 1, -1, -1])
  await atZoom(1.24)
  await reset()
  await burst([1, 1])
  await wait(45)
  await burst([1, -1, 1])
  await atZoom(1.24 ** 3)

  // Zoom can move block D under the drag origin before pointerdown.
  // The Hand tool keeps this a pan even on a late animation frame.
  await page.keyboard.press('h')
  await page.locator('.work-area.tool-pan').waitFor()
  await reset()
  await burst([1, 1, 1])
  await wait(45)
  await pan()
  // D3 installs a temporary click.drag capture listener on window at
  // mouseup. Even a new trusted click can arrive before its timer runs.
  // Read the camera only once the viewport also matches the interrupted pan.
  await page.waitForFunction(() => {
    const renderer = document.querySelector('.react-flow__renderer')
    const viewport = document.querySelector('.react-flow__viewport')
    return (
      renderer?.__zoom &&
      viewport &&
      !renderer.__transition &&
      !window.__on?.some(({ type, name }) => type === 'click' && name === 'drag') &&
      Math.abs(new DOMMatrix(getComputedStyle(viewport).transform).a - renderer.__zoom.k) < 0.00001
    )
  })
  const panned = await cameraZoom()
  await button('Увеличить').click()
  await atZoom(Math.min(3.5, panned * 1.24))
  await button('Указатель').click()
  await page.locator('.work-area.tool-select').waitFor()

  // Switching preference mid-flight affects the next command immediately.
  // The zero-duration command must also interrupt the old normal transition.
  await reset()
  await burst([1, 1, 1])
  await wait(45)
  await page.evaluate(() => document.documentElement.classList.add('reduce'))
  await burst([1])
  await atZoom(1.24 ** 4)
  const instant = await matrix()
  await wait(280)
  assert.deepEqual(await matrix(), instant)
  await page.evaluate(() => document.documentElement.classList.remove('reduce'))

  await button('Вместить доску').click()
  await cameraDone()
  const boardCamera = await matrix()
  await node('a').click()
  await page.keyboard.press('f')
  await focus.waitFor()
  // The Focus toolbar mounts before the fit finishes. A zoom burst must
  // start at the same completed scale used to compute its expected target.
  await cameraDone()
  const fitted = await cameraZoom()
  await burst([-1, -1, -1])
  await atZoom(fitted / 1.24 ** 3)
  const focusedCamera = await matrix()
  await node('d').click()
  assert.equal(await node('a').evaluate((el) => getComputedStyle(el).transitionDuration), '0.16s')
  const opacity = await node('a').evaluate((el) => Number(getComputedStyle(el).opacity))
  assert.ok(opacity >= 0.14 && opacity <= 1)
  await node('a').click()
  await wait(190)
  assert.equal(await node('a').evaluate((el) => Number(getComputedStyle(el).opacity)), 1)
  assert.deepEqual(await matrix(), focusedCamera)
  await page.keyboard.press('Escape')
  await focus.waitFor({ state: 'hidden' })
  await cameraDone()
  assert.deepEqual(await matrix(), boardCamera)

  // Test both independent reduced-motion sources without changing host settings.
  for (const [os, local] of [
    ['reduce', false],
    ['no-preference', true],
  ]) {
    await page.emulateMedia({ reducedMotion: os })
    await page.evaluate((local) => document.documentElement.classList.toggle('reduce', local), local)
    await reset()
    assert.equal(await node('a').evaluate((el) => getComputedStyle(el).transitionDuration), '0s')
    await frames()
    await burst([1, 1, -1])
    await atZoom(1.24)
    assert.ok((await frameResult()).length <= 2, 'reduced zoom must not interpolate')
  }
  await page.evaluate(() => document.documentElement.classList.remove('reduce'))
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // Give the separate distant board a fixture-only camera with Origin visible.
  const far = await db.rpc('saveBoard', {
    name: 'Distant',
    scene: {
      nodes: [
        { id: 'origin', kind: 'note', text: 'Origin', x: 0, y: 0, w: 230, h: 180 },
        { id: 'end', kind: 'note', text: 'End', x: 12000, y: 0, w: 230, h: 180 },
      ],
      edges: [{ id: 'journey', from: 'origin', to: 'end' }],
    },
  })
  const beforeFar = await db.rpc('board', { id: far.id })
  const cameraPrefix = await page.evaluate((small) => {
    const key = Object.keys(localStorage).find(
      (key) => key.startsWith('polka.camera.') && key.endsWith('.' + small)
    )
    if (!key) throw Error('Missing fixture camera key')
    const identity = key.slice('polka.camera.'.length, -String(small).length - 1)
    localStorage.setItem('polka.board.' + identity + '.0', String(small))
    return 'polka.camera.' + identity + '.'
  }, small.id)
  await page.reload()
  await node('a').waitFor()
  async function openFixture(id, name, reload) {
    // Set the starting position in the incoming document. An outgoing camera
    // animation can still save its final viewport while that page unloads.
    const place = (key) => localStorage.setItem(key, JSON.stringify({ x: 160, y: 240, zoom: 1 }))
    if (reload) {
      const fixture = await page.addInitScript(place, cameraPrefix + id)
      try {
        await page.reload()
      } finally {
        await fixture.dispose()
      }
    } else {
      await page.evaluate(place, cameraPrefix + id)
      await page.locator('.board-chooser').click()
      await page.locator('.board-switcher').getByRole('menuitem', { name, exact: true }).click()
    }
  }
  async function positionFar(reload = false) {
    await openFixture(far.id, 'Distant', reload)
    await node('origin').waitFor()
    await node('origin').click()
  }
  await positionFar()
  // The new visible reveal is instant and must stop the old distant transition.
  await page.keyboard.press(']')
  await page.keyboard.press('[')
  // Origin can already have focus while the camera is completing a return.
  await page.waitForFunction(() => {
    const renderer = document.querySelector('.react-flow__renderer')
    return (
      document.activeElement?.getAttribute('data-id') === 'origin' &&
      renderer?.__zoom &&
      !renderer.__transition
    )
  })
  assert.ok(
    await node('origin').evaluate((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
    }),
    'the interrupted reveal must leave Origin in view'
  )
  const stopped = await matrix()
  await wait(280)
  assert.deepEqual(await matrix(), stopped)

  await page.keyboard.press(']')
  await wait(40)
  await button('Увеличить').focus()
  await page.keyboard.press('Enter')
  await wait(300)
  assert.ok(
    await button('Увеличить').evaluate((el) => document.activeElement === el),
    'an interrupted reveal must not steal focus from a newer keyboard control'
  )

  await positionFar(true)
  await page.keyboard.press(']')
  await wait(40)
  await button('Увеличить').focus()
  await button('Увеличить').click()
  // WebKit's native mouse activation blurs even an already-focused button.
  // Preserve that result instead of requiring Chromium's pointer focus policy.
  const pointerFocus = await page.evaluateHandle(() => document.activeElement)
  await wait(300)
  assert.ok(await pointerFocus.evaluate((el) => el === document.activeElement))
  assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute('data-id')), 'end')
  await pointerFocus.dispose()

  await positionFar(true)
  await page.keyboard.press(']')
  await wait(40)
  await pan('middle')
  const afterPan = await matrix()
  const active = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 250))
  await wait(300)
  assert.deepEqual(await matrix(), afterPan)
  assert.equal(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 250)), active)
  assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute('data-id')), 'end')

  // Selecting a branch closes Radix's menu. Its automatic trigger focus must
  // not supersede reveal, while Escape must retain the ordinary focus return.
  const branching = await db.rpc('saveBoard', {
    name: 'Branches',
    scene: {
      nodes: [
        { id: 'fork-root', kind: 'note', text: 'Fork', x: 0, y: 0, w: 230, h: 180 },
        { id: 'near-branch', kind: 'note', text: 'Near branch', x: 320, y: 0, w: 230, h: 180 },
        { id: 'far-branch', kind: 'note', text: 'Far branch', x: 12000, y: 0, w: 230, h: 180 },
      ],
      // Both selected targets keep the same branch trigger mounted, so a
      // delayed close autofocus really could steal focus back to that button.
      edges: ['fork-root', 'near-branch', 'far-branch'].flatMap((from, i, ids) =>
        ids.filter((to) => to !== from).map((to) => ({ id: from + '-' + to, from, to }))
      ),
    },
  })
  const beforeBranching = await db.rpc('board', { id: branching.id })
  const branches = page.locator('.board-branches[role=menu]')
  async function cameraDone() {
    await page.waitForFunction(() => {
      const renderer = document.querySelector('.react-flow__renderer')
      return renderer && !renderer.__transition
    })
    // Include the completion's deferred focus and Radix's unmount autofocus.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  }
  async function branchStart(reload = false) {
    await openFixture(branching.id, 'Branches', reload)
    await node('fork-root').waitFor()
    await node('fork-root').click()
    await cameraDone()
  }
  async function chooseBranch(key, name) {
    await page.keyboard.press(']')
    await branches.waitFor()
    await page.keyboard.press(key)
    const target = branches.getByRole('menuitem', { name, exact: true })
    // Radix schedules Home/End focus in a timer rather than the key event.
    // Home may already match: keep that rapid Home/Enter path so a pending
    // menu callback cannot take focus back from the selected visible branch.
    await page.waitForFunction((el) => el === document.activeElement, await target.elementHandle())
    assert.ok(await target.evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Enter')
  }
  for (const [i, preference] of ['no-preference', 'reduce'].entries()) {
    await page.emulateMedia({ reducedMotion: preference })
    await branchStart(i > 0)
    const branchCamera = await matrix()
    await page.keyboard.press(']')
    await branches.waitFor()
    await page.keyboard.press('Escape')
    await branches.waitFor({ state: 'hidden' })
    await page.waitForFunction(() =>
      document.activeElement?.matches('.branch-trigger[aria-label="Следующий блок по связи"]')
    )
    assert.ok(await node('fork-root').evaluate((el) => el.classList.contains('selected')))
    assert.deepEqual(await matrix(), branchCamera)
    await chooseBranch('Home', 'Near branch')
    await branches.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-id') === 'near-branch')
    await cameraDone()
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-id')), 'near-branch')
    assert.deepEqual(await matrix(), branchCamera)

    await branchStart(true)
    await chooseBranch('End', 'Far branch')
    await branches.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-id') === 'far-branch')
    await cameraDone()
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-id')), 'far-branch')
    assert.ok(await node('far-branch').evaluate((el) => el.classList.contains('selected')))
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await branchStart(true)
  await chooseBranch('End', 'Far branch')
  await page.waitForFunction(() => !!document.querySelector('.react-flow__renderer')?.__transition)
  await button('Увеличить').focus()
  await branches.waitFor({ state: 'hidden' })
  await cameraDone()
  assert.ok(
    await button('Увеличить').evaluate((el) => el === document.activeElement),
    'a selected-menu reveal must not steal unrelated newer user focus'
  )
  // Same-board links exercise both arrival paths without holding up a new
  // React Flow mount. Back restores selected A before its deferred focus runs.
  const arrivals = await db.rpc('saveBoard', {
    name: 'Arrivals',
    scene: { nodes: [], edges: [] },
  })
  const arrivalLibrary = await db.rpc('state')
  await db.rpc('saveBoard', {
    ...(await db.rpc('board', { id: arrivals.id })),
    generation: arrivalLibrary.generation ?? arrivalLibrary.identity,
    board_format: 4,
    scene: {
      nodes: [
        {
          id: 'arrival-source',
          kind: 'note',
          text: 'A',
          x: 0,
          y: 0,
          w: 230,
          h: 180,
          link: { board: arrivals.id, node: 'arrival-target' },
        },
        { id: 'arrival-target', kind: 'note', text: 'Target', x: 640, y: 0, w: 230, h: 180 },
      ],
      edges: [],
    },
  })
  const beforeArrivals = await db.rpc('board', { id: arrivals.id })
  await page.locator('.board-chooser').click()
  await page.locator('.board-switcher').getByRole('menuitem', { name: 'Arrivals', exact: true }).click()
  await node('arrival-source').waitFor()
  await cameraDone()
  for (const mode of ['unchanged', 'unmounted', 'focus', 'zoom', 'interaction']) {
    // Keep an ordinary animated fit in the path, not a reduced-motion shortcut.
    await button('Вместить доску').click()
    await cameraDone()
    await node('arrival-source').click()
    await node('arrival-source').focus()
    const saved = await matrix()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-id') === 'arrival-target')
    await cameraDone()
    await page.evaluate((mode) => {
      if (mode === 'zoom') document.querySelector('.board-zoom button[aria-label="Увеличить"]').focus()
      if (mode === 'unmounted') {
        const origin = document.createElement('button')
        origin.dataset.arrivalOrigin = ''
        origin.textContent = 'Temporary arrival origin'
        document.body.append(origin)
        origin.focus()
      }
      const raf = window.requestAnimationFrame
      const cancel = window.cancelAnimationFrame
      const queued = new Map()
      let serial = 0
      window.requestAnimationFrame = (callback) => {
        const id = --serial
        queued.set(id, callback)
        return id
      }
      window.cancelAnimationFrame = (id) => {
        if (!queued.delete(id)) cancel.call(window, id)
      }
      window.arrivalFrames = {
        get pending() {
          return queued.size
        },
        release() {
          window.requestAnimationFrame = raf
          window.cancelAnimationFrame = cancel
          const callbacks = [...queued.values()]
          queued.clear()
          delete window.arrivalFrames
          for (const callback of callbacks) callback(performance.now())
        },
      }
      // Preserve the origin so "zoom" checks request identity independently
      // of focus changes, and "unmounted" checks the detached-origin fallback.
      document.querySelector('.board-back').click()
    }, mode)
    await page.waitForFunction(
      (saved) => {
        const v = document.querySelector('.react-flow__viewport')
        if (!v || !window.arrivalFrames?.pending) return false
        const m = new DOMMatrix(getComputedStyle(v).transform)
        return (
          document.querySelector('.react-flow__node[data-id="arrival-source"].selected') &&
          m.e === saved.x &&
          m.f === saved.y &&
          m.a === saved.zoom
        )
      },
      saved,
      // RAF is deliberately held; polling must use a timer.
      { polling: 10 }
    )
    await page.evaluate((mode) => {
      const zoom = document.querySelector('.board-zoom button[aria-label="Увеличить"]')
      if (mode === 'focus' || mode === 'interaction') zoom.focus()
      if (mode === 'zoom' || mode === 'interaction') zoom.click()
      if (mode === 'unmounted') {
        document.querySelector('[data-arrival-origin]').remove()
        if (document.activeElement !== document.body) throw Error('Detached origin did not release focus')
      }
      window.arrivalFrames.release()
    }, mode)
    await cameraDone()
    if (mode === 'unchanged' || mode === 'unmounted') {
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute('data-id')),
        'arrival-source',
        'Back must focus its restored source block, including after the old origin unmounts'
      )
      assert.deepEqual(await matrix(), saved)
    } else {
      assert.ok(
        await button('Увеличить').evaluate((el) => el === document.activeElement),
        'a queued Back arrival must not steal focus after a newer ' + mode + ' interaction'
      )
    }
  }
  assert.deepEqual(await db.rpc('board', { id: arrivals.id }), beforeArrivals)
  assert.deepEqual(await db.rpc('board', { id: branching.id }), beforeBranching)
  assert.deepEqual(await db.rpc('board', { id: small.id }), before)
  assert.deepEqual(await db.rpc('board', { id: far.id }), beforeFar)
  assert.deepEqual(errors, [])
  console.log(
    'BOARD MOTION PASS · instant initial fit, rapid/reverse zoom, gesture reset, zero-duration interruption, opacity, both reduced sources, keyboard/pointer focus, branch-menu focus handoff, guarded board arrivals and stable saved versions'
  )
} finally {
  await browser?.close()
  await db.stop()
}
