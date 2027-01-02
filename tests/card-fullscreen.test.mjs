import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { mockWindows } from '@tauri-apps/api/mocks'
import { Window } from '@tauri-apps/api/window'
import { enterCardFullscreen } from '../src/cardFullscreen.ts'

function browser(t) {
  const page = new EventTarget()
  globalThis.document = page
  t.after(() => delete globalThis.document)
  page.show = (element) => {
    page.fullscreenElement = element
    page.dispatchEvent(new Event('fullscreenchange'))
  }
  page.documentElement = { requestFullscreen: t.mock.fn(async () => page.show(page.documentElement)) }
  page.exitFullscreen = t.mock.fn(async () => page.show(null))
  return page
}

function desktop(t, label = 'main', platform = 'Linux') {
  t.mock.getter(navigator, 'platform', () => platform)
  globalThis.isTauri = true
  globalThis.window = {}
  mockWindows(label)
  t.after(() => {
    delete globalThis.isTauri
    delete globalThis.window
  })
  const frame = { full: false, changes: [], resize: null }
  t.mock.method(Window.prototype, 'isFullscreen', async () => frame.full)
  t.mock.method(Window.prototype, 'setFullscreen', async (value) => {
    frame.changes.push(value)
    frame.full = value
  })
  t.mock.method(Window.prototype, 'onResized', async (listener) => {
    frame.resize = listener
    return () => {
      frame.resize = null
    }
  })
  return frame
}

test('Browser requests the whole document synchronously and releases it once', async (t) => {
  const page = browser(t)
  const exit = t.mock.fn()
  const close = enterCardFullscreen(exit)
  assert.equal(page.fullscreenElement, page.documentElement)
  close()
  close()
  await flush()
  assert.equal(page.exitFullscreen.mock.callCount(), 1)
  assert.equal(exit.mock.callCount(), 0)
})

test('Card handoff during a pending request and system exit affect only the latest card', async (t) => {
  const page = browser(t)
  const request = Promise.withResolvers()
  page.documentElement.requestFullscreen.mock.mockImplementation(() => request.promise)
  const first = t.mock.fn()
  const next = t.mock.fn()
  const old = enterCardFullscreen(first)
  old()
  await flush()
  const close = enterCardFullscreen(next)
  page.show(page.documentElement)
  request.resolve()
  await flush()
  old()
  page.show({ tagName: 'VIDEO' })
  page.show(page.documentElement)
  assert.equal(next.mock.callCount(), 0)
  page.show(null)
  page.show(null)
  close()
  await flush()
  assert.equal(first.mock.callCount(), 0)
  assert.equal(next.mock.callCount(), 1)
  assert.equal(page.documentElement.requestFullscreen.mock.callCount(), 1)
  assert.equal(page.exitFullscreen.mock.callCount(), 0)
})

test('An existing browser fullscreen, a refusal and a missing API leave the viewport fallback intact', async (t) => {
  const page = browser(t)
  const exit = t.mock.fn()
  page.show(page.documentElement)
  enterCardFullscreen(exit)()
  await flush()
  assert.equal(page.documentElement.requestFullscreen.mock.callCount(), 0)
  page.show(null)
  page.documentElement.requestFullscreen = async () => {
    throw new Error('denied')
  }
  enterCardFullscreen(exit)()
  await flush()
  delete page.documentElement.requestFullscreen
  enterCardFullscreen(exit)()
  await flush()
  assert.equal(exit.mock.callCount(), 0)
  assert.equal(page.exitFullscreen.mock.callCount(), 0)
})

test('A pending browser exit finishes before the next request takes ownership', async (t) => {
  const page = browser(t)
  const pending = Promise.withResolvers()
  page.exitFullscreen.mock.mockImplementationOnce(async () => {
    await pending.promise
    page.show(null)
  })
  const exit = t.mock.fn()
  const first = enterCardFullscreen(exit)
  await flush()
  first()
  await flush()
  const second = enterCardFullscreen(exit)
  pending.resolve()
  await flush()
  assert.equal(page.fullscreenElement, page.documentElement)
  second()
  await flush()
  assert.equal(page.exitFullscreen.mock.callCount(), 2)
  assert.equal(exit.mock.callCount(), 0)
})

test('Only the primary Tauri window can request fullscreen', async (t) => {
  const frame = desktop(t, 'capture')
  const close = enterCardFullscreen(assert.fail)
  await flush()
  close()
  await flush()
  assert.deepEqual(frame.changes, [])
  assert.equal(frame.resize, null)
})

test('A user-owned desktop fullscreen survives closing the card', async (t) => {
  const frame = desktop(t)
  frame.full = true
  const close = enterCardFullscreen(assert.fail)
  await flush()
  assert.equal(typeof frame.resize, 'function')
  close()
  await flush()
  assert.deepEqual(frame.changes, [])
  assert.equal(frame.resize, null)
  assert.equal(frame.full, true)
})

test('Native fullscreen exit notifies once and ignores stale cleanup during card changes', async (t) => {
  const frame = desktop(t)
  const exit = t.mock.fn()
  const old = enterCardFullscreen(exit)
  await flush()
  const close = enterCardFullscreen(exit)
  old()
  frame.resize()
  await flush()
  assert.equal(exit.mock.callCount(), 0)
  frame.full = false
  frame.resize()
  frame.resize()
  await flush()
  assert.equal(exit.mock.callCount(), 1)
  assert.equal(frame.resize, null)
  close()
  await flush()
  assert.deepEqual(frame.changes, [true])
})

test('Rapid close and reopen waits for both delayed desktop transitions', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frame = desktop(t)
  Window.prototype.setFullscreen.mock.mockImplementation(async (value) => frame.changes.push(value))
  const exit = t.mock.fn()
  const first = enterCardFullscreen(exit)
  await flush()
  first()
  await flush()
  assert.deepEqual(frame.changes, [true])
  frame.full = true
  t.mock.timers.tick(40)
  await flush()
  assert.deepEqual(frame.changes, [true, false])
  const second = enterCardFullscreen(exit)
  await flush()
  assert.deepEqual(frame.changes, [true, false])
  frame.full = false
  t.mock.timers.tick(40)
  await flush()
  assert.deepEqual(frame.changes, [true, false, true])
  frame.full = true
  t.mock.timers.tick(40)
  await flush()
  second()
  await flush()
  frame.full = false
  t.mock.timers.tick(40)
  await flush()
  assert.deepEqual(frame.changes, [true, false, true, false])
  assert.equal(exit.mock.callCount(), 0)
  assert.equal(frame.resize, null)
})

test('A Mac can report the target state before the Space animation starts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frame = desktop(t, 'main', 'MacIntel')
  const exit = t.mock.fn()
  const close = enterCardFullscreen(exit)
  await flush()
  assert.equal(frame.full, true)
  close()
  t.mock.timers.tick(40)
  await flush()
  assert.deepEqual(frame.changes, [true])
  frame.resize()
  t.mock.timers.tick(100)
  await flush()
  assert.deepEqual(frame.changes, [true], 'first resize only starts the Space transition')
  frame.resize()
  t.mock.timers.tick(200)
  await flush()
  assert.deepEqual(frame.changes, [true, false])
  frame.resize()
  t.mock.timers.tick(40)
  await flush()
  assert.equal(typeof frame.resize, 'function')
  frame.resize()
  t.mock.timers.tick(100)
  await flush()
  assert.equal(frame.resize, null)
  assert.equal(exit.mock.callCount(), 0)
})

test('Desktop denial and immediate unmount leave no listener or extra fullscreen request', async (t) => {
  const frame = desktop(t)
  const exit = t.mock.fn()
  enterCardFullscreen(exit)()
  await flush()
  assert.deepEqual(frame.changes, [])
  Window.prototype.setFullscreen.mock.mockImplementation(async () => {
    throw new Error('denied')
  })
  const close = enterCardFullscreen(exit)
  await flush()
  close()
  await flush()
  assert.equal(Window.prototype.setFullscreen.mock.callCount(), 1)
  assert.equal(frame.resize, null)
  assert.equal(exit.mock.callCount(), 0)
})

test('If macOS sends no resize, release still restores fullscreen and drops observations', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frame = desktop(t, 'main', 'MacIntel')
  const exit = t.mock.fn()
  const close = enterCardFullscreen(exit)
  await flush()
  assert.equal(frame.full, true)
  close()
  for (let i = 0; i < 12; i++) {
    t.mock.timers.runAll()
    await flush()
  }
  assert.deepEqual(frame.changes, [true, false])
  assert.equal(frame.resize, null)
  assert.equal(exit.mock.callCount(), 0)
})

test('Closing before delayed native state inspection never toggles the user window', async (t) => {
  const frame = desktop(t)
  const pending = Promise.withResolvers()
  Window.prototype.isFullscreen.mock.mockImplementation(() => pending.promise)
  const close = enterCardFullscreen(assert.fail)
  await flush()
  close()
  pending.resolve(false)
  await flush()
  assert.deepEqual(frame.changes, [])
  assert.equal(frame.resize, null)
})
