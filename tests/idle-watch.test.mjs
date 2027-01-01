import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import * as updates from '../src/watchLibrary.ts'

// Keep the clock and the browser objects local to this test process. No real
// timers, server, profile, clipboard or desktop window are involved.
function browser(t, { hidden = false, locks = true } = {}) {
  const timers = new Map()
  let time = 100000
  let id = 0
  function timer(fn, delay, repeat = false) {
    timers.set(++id, { fn, at: time + delay, repeat: repeat && delay })
    return id
  }
  t.mock.method(Date, 'now', () => time)
  t.mock.method(globalThis, 'setTimeout', (fn, delay) => timer(fn, delay))
  t.mock.method(globalThis, 'setInterval', (fn, delay) => timer(fn, delay, true))
  t.mock.method(globalThis, 'clearTimeout', (key) => timers.delete(key))
  t.mock.method(globalThis, 'clearInterval', (key) => timers.delete(key))
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  async function advance(ms) {
    await settle()
    const end = time + ms
    for (;;) {
      const entry = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
      if (!entry || entry[1].at > end) break
      const [key, task] = entry
      time = task.at
      if (task.repeat) task.at += task.repeat
      else timers.delete(key)
      task.fn()
      await settle()
    }
    time = end
  }
  const doc = Object.assign(new EventTarget(), { hidden })
  const win = new EventTarget()
  const channels = new Set()
  const tabs = []
  t.after(() => tabs.forEach((close) => close()))
  class Channel {
    constructor(name) {
      this.name = name
      channels.add(this)
    }
    postMessage(data) {
      for (const other of channels) if (other !== this && other.name === this.name) other.onmessage({ data })
    }
    close() {
      channels.delete(this)
    }
  }
  let lock = Promise.resolve()
  const request = (_name, { signal }, run) => {
    const result = lock.then(() => {
      signal.throwIfAborted()
      return run()
    })
    lock = result.catch(() => {})
    return result
  }
  for (const [name, value] of Object.entries({
    window: win,
    document: doc,
    navigator: locks ? { locks: { request } } : {},
    BroadcastChannel: Channel,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else delete globalThis[name]
    })
  }
  const server = { rev: 1, instance: 'idle-test' }
  const requests = new Set()
  const watch = (since, instance, signal) =>
    new Promise((resolve, reject) => {
      const complete = () => {
        requests.delete(complete)
        signal.removeEventListener('abort', complete)
        if (signal.aborted) reject(signal.reason)
        else resolve({ ...server })
      }
      if (signal.aborted || since !== server.rev || instance !== server.instance) return complete()
      requests.add(complete)
      signal.addEventListener('abort', complete, { once: true })
    })
  function tab({ api = { watch }, poll = 3800, activity, read } = {}) {
    const current = { ...server }
    const calls = []
    const refresh = async () => {
      calls.push(time)
      if (read) await read(current, server)
      else Object.assign(current, server)
    }
    const close = updates.watchLibrary(api, () => current, refresh, poll, activity)
    tabs.push(close)
    return { current, calls, close }
  }
  function notify(change = {}) {
    Object.assign(server, change)
    for (const complete of [...requests]) complete()
  }
  function hide(hidden) {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  return { tab, doc, win, hide, advance, timers, requests, channels, notify, watch }
}

test('a healthy subscription needs no state polls, even while previews are pending', async (t) => {
  const b = browser(t)
  const tab = b.tab({ poll: 1200 })
  for (let i = 0; i < 4; i++) {
    await b.advance(15000)
    assert.equal(b.requests.size, 1)
    b.notify()
  }
  await b.advance(0)
  assert.equal(tab.calls.length, 0)
  assert.equal(b.timers.size, 1)
  b.notify({ rev: 2 })
  await b.advance(40)
  assert.equal(tab.current.rev, 2)
  assert.equal(tab.calls.length, 1)
})

test('hiding cancels pending reads, wakeups and the subscription until the page returns', async (t) => {
  const b = browser(t)
  const tab = b.tab()
  await b.advance(0)
  b.notify({ rev: 2 })
  await b.advance(10)
  b.hide(true)
  await b.advance(0)
  assert.equal(b.requests.size, 0)
  assert.equal(b.channels.size, 0)
  assert.equal(b.timers.size, 0)
  b.notify({ rev: 5 })
  b.win.dispatchEvent(new Event('online'))
  b.win.dispatchEvent(new Event('focus'))
  await b.advance(60000)
  assert.equal(tab.calls.length, 0)
  b.hide(false)
  await b.advance(50)
  assert.equal(tab.current.rev, 5)
  assert.equal(tab.calls.length, 1)
  assert.equal(b.requests.size, 1)
  tab.close()
  await b.advance(0)
  assert.equal(b.timers.size, 0)
  assert.equal(b.requests.size, 0)
  assert.equal(getEventListeners(b.doc, 'visibilitychange').length, 0)
  assert.equal(getEventListeners(b.win, 'focus').length, 0)
})

test('a tray event suspends only the main WebView and hands the watch to quick capture', async (t) => {
  const b = browser(t)
  const activity = new updates.LibraryActivity()
  const main = b.tab({ activity })
  const quick = b.tab()
  await b.advance(0)
  assert.equal(b.channels.size, 2)
  assert.equal(b.requests.size, 1)
  activity.setTray(true)
  await b.advance(0)
  assert.equal(b.doc.hidden, false)
  assert.equal(b.channels.size, 1)
  assert.equal(b.requests.size, 1)
  b.notify({ rev: 2 })
  await b.advance(40)
  assert.equal(quick.current.rev, 2)
  assert.equal(main.calls.length, 0)
  quick.close()
  await b.advance(0)
  assert.equal(b.timers.size, 0)
  assert.equal(b.channels.size, 0)
  // An effect may be recreated while the main window is still in the tray.
  main.close()
  const after = b.tab({ activity })
  b.notify({ rev: 3 })
  await b.advance(60000)
  assert.equal(after.calls.length, 0)
  assert.equal(b.requests.size, 0)
  assert.equal(b.timers.size, 0)
  activity.setTray(false)
  b.win.dispatchEvent(new Event('focus'))
  await b.advance(50)
  assert.equal(after.current.rev, 3)
  assert.equal(after.calls.length, 1)
  assert.equal(b.requests.size, 1)
})

test('one visible watcher updates all readers and survives the first tab closing', async (t) => {
  const b = browser(t)
  const first = b.tab()
  const second = b.tab()
  const third = b.tab({ poll: 1200 })
  await b.advance(0)
  assert.equal(b.requests.size, 1)
  b.notify({ rev: 2 })
  await b.advance(10)
  b.notify({ rev: 3 })
  await b.advance(30)
  for (const tab of [first, second, third]) {
    assert.equal(tab.current.rev, 3)
    assert.equal(tab.calls.length, 1)
  }
  first.close()
  await b.advance(0)
  assert.equal(b.requests.size, 1)
  assert.equal(b.channels.size, 2)
  b.notify({ rev: 4 })
  await b.advance(40)
  assert.equal(first.current.rev, 3)
  assert.equal(second.current.rev, 4)
  assert.equal(third.current.rev, 4)
})

test('a legacy server falls back to regular reads without repeated unsupported calls', async (t) => {
  const b = browser(t)
  let attempts = 0
  const api = {
    async watch() {
      attempts++
      throw Error('Unsupported')
    },
  }
  const tab = b.tab({ api })
  b.notify({ rev: 3 })
  await b.advance(3800)
  assert.equal(tab.current.rev, 3)
  await b.advance(3800 * 4)
  assert.equal(attempts, 1)
  assert.equal(tab.calls.length, 5)
  b.hide(true)
  await b.advance(30000)
  assert.equal(tab.calls.length, 5)
  assert.equal(b.timers.size, 0)
  b.hide(false)
  await b.advance(0)
  assert.equal(tab.calls.length, 6)
})

test('no web locks, initially hidden and restored from the page cache', async (t) => {
  const b = browser(t, { hidden: true, locks: false })
  const tab = b.tab({ poll: 1200 })
  b.notify({ rev: 2 })
  await b.advance(4000)
  assert.equal(tab.current.rev, 1)
  assert.equal(b.timers.size, 0)
  b.hide(false)
  await b.advance(0)
  assert.equal(tab.current.rev, 2)
  b.notify({ rev: 3 })
  await b.advance(1200)
  assert.equal(tab.current.rev, 3)
  b.win.dispatchEvent(new Event('pagehide'))
  assert.equal(b.timers.size, 0)
  b.notify({ rev: 4 })
  b.win.dispatchEvent(new Event('pageshow'))
  await b.advance(0)
  assert.equal(tab.current.rev, 4)
  assert.equal(b.timers.size, 1)
})

test('a missed heartbeat checks state, then a later heartbeat silences the timer again', async (t) => {
  const b = browser(t)
  const tab = b.tab()
  await b.advance(19999)
  assert.equal(tab.calls.length, 0)
  await b.advance(1)
  assert.equal(tab.calls.length, 1)
  await b.advance(3800)
  assert.equal(tab.calls.length, 2)
  b.notify()
  await b.advance(15000)
  assert.equal(tab.calls.length, 2)
})

test('a server restart with a matching revision still forces a state check', async (t) => {
  const b = browser(t)
  const tab = b.tab()
  await b.advance(0)
  b.notify({ instance: 'replacement' })
  await b.advance(40)
  assert.equal(tab.current.instance, 'replacement')
  assert.equal(tab.calls.length, 1)
})

test('a second delta during a slow refresh is applied without overlapping reads', async (t) => {
  const b = browser(t)
  const first = Promise.withResolvers()
  const tab = b.tab({
    async read(current, server) {
      const state = { ...server }
      if (state.rev === 2) await first.promise
      Object.assign(current, state)
    },
  })
  await b.advance(0)
  b.notify({ rev: 2 })
  await b.advance(40)
  b.notify({ rev: 3 })
  await b.advance(5000)
  assert.equal(tab.calls.length, 1)
  first.resolve()
  await b.advance(0)
  assert.equal(tab.calls.length, 2)
  assert.equal(tab.current.rev, 3)
})

test('a late reader catches up once while waiting for the leader’s first heartbeat', async (t) => {
  const b = browser(t)
  const first = b.tab()
  await b.advance(0)
  b.notify({ rev: 2 })
  await b.advance(40)
  const reader = b.tab({ poll: 1200 })
  reader.current.rev = 1 // The page loaded before the last notice, then subscribed late.
  await b.advance(1200)
  assert.equal(reader.current.rev, 2)
  await b.advance(13500)
  assert.equal(first.calls.length, 1)
  assert.equal(reader.calls.length, 1)
  assert.equal(b.requests.size, 1)
})

test('a previously healthy watch reconnects automatically after a transient error', async (t) => {
  const b = browser(t)
  let count = 0
  const tab = b.tab({
    api: {
      async watch(...args) {
        if (++count === 2) throw Error('Disconnected')
        return b.watch(...args)
      },
    },
  })
  await b.advance(0)
  b.notify()
  await b.advance(3800)
  assert.equal(count, 3)
  assert.equal(b.requests.size, 1)
  b.notify({ rev: 2 })
  await b.advance(40)
  assert.equal(tab.current.rev, 2)
})

test('a failed delta is retried even when the change stream remains connected', async (t) => {
  const b = browser(t)
  let failed = false
  const tab = b.tab({
    poll: 1200,
    async read(current, server) {
      // useLibrary records a failed request without advancing the revision.
      if (failed) Object.assign(current, server)
      failed = true
    },
  })
  await b.advance(0)
  b.notify({ rev: 2 })
  await b.advance(40)
  assert.equal(tab.current.rev, 1)
  await b.advance(1200)
  assert.equal(tab.current.rev, 2)
  await b.advance(13000)
  assert.equal(tab.calls.length, 2)
})

test('finishing an in-flight delta after hiding cannot rearm the old watcher', async (t) => {
  const b = browser(t)
  const first = Promise.withResolvers()
  const tab = b.tab({
    async read(current, server) {
      const state = { ...server }
      await first.promise
      Object.assign(current, state)
    },
  })
  await b.advance(0)
  b.notify({ rev: 2 })
  await b.advance(40)
  b.notify({ rev: 3 })
  await b.advance(10)
  b.hide(true)
  first.resolve()
  await b.advance(60000)
  assert.equal(tab.calls.length, 1)
  assert.equal(b.timers.size, 0)
  assert.equal(b.requests.size, 0)
  b.hide(false)
  await b.advance(50)
  assert.equal(tab.current.rev, 3)
  assert.equal(tab.calls.length, 2)
})
