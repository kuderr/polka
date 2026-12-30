import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { registerHooks } from 'node:module'

// Run the actual folder effects with a minimal desktop bridge. No native
// dialog, filesystem sync or library is opened by this scheduler test.
test('only an active folder or a pending status retry keeps a periodic timer', async (t) => {
  const cleanup = []
  const intervals = new Map()
  const requests = []
  const statuses = ['busy', 'off']
  const bridge = {
    async invoke(command, { action, allowPull }) {
      assert.equal(command, 'sync_folder')
      requests.push({ action, allowPull })
      if (action === 'status') {
        const state = statuses.shift()
        if (state === 'busy') throw 'busy'
        return { state }
      }
      return { state: action === 'disconnect' ? 'off' : 'ready' }
    },
  }
  globalThis.window = Object.assign(new EventTarget(), { cleanup, __TAURI_INTERNALS__: bridge })
  t.after(() => {
    for (const dispose of cleanup) dispose?.()
    delete globalThis.window
  })
  t.mock.method(globalThis, 'setInterval', (fn, delay) => {
    intervals.set(fn, delay)
    return fn
  })
  t.mock.method(globalThis, 'clearInterval', (fn) => intervals.delete(fn))
  const effects = new URL('../src/folderSync.ts', import.meta.url).href
  const stubs = {
    react: `export const useRef = current => ({current}),
      useEffect = mount => window.cleanup.push(mount()),
      useSyncExternalStore = () => {}`,
    './api': `export const native = true, quickMode = false,
      readRemote = () => null, canReplaceLibrary = () => true`,
    './i18n': 'export const tr = text => text',
    sonner: 'export const toast = () => {}',
  }
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === effects && Object.hasOwn(stubs, specifier))
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]) }
      return next(specifier, context)
    },
  })
  t.after(() => hook.deregister())
  const { useFolderSync, folderAction } = await import(effects)
  useFolderSync({ api: { conn: { root: 'test' } }, lib: { rev: 1 }, session: { drafts: [] } }, false)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(requests[0].action, 'status')
  assert.deepEqual([...intervals.values()], [15000])
  const fire = async () => {
    for (const fn of [...intervals.keys()]) fn()
    await new Promise((resolve) => setImmediate(resolve))
  }
  await fire()
  assert.equal(requests[1].action, 'status')
  assert.equal(intervals.size, 0)
  await folderAction('connect')
  assert.deepEqual([...intervals.values()], [15000])
  await fire()
  assert.deepEqual(requests.at(-1), { action: 'tick', allowPull: true })
  assert.equal(intervals.size, 1)
  await folderAction('disconnect')
  assert.equal(intervals.size, 0)
  await folderAction('connect')
  assert.equal(intervals.size, 1)
  for (const dispose of cleanup.splice(0)) dispose?.()
  assert.equal(intervals.size, 0)
  assert.equal(getEventListeners(window, 'focus').length, 0)
})
