import type { Api } from './api'
import type { Library } from './model'

// One visible tab waits for changes. Only the revision crosses windows, never
// an access key or a card. Every reader uses its own authenticated delta request.
export function watchLibrary(api: Api, current: () => Library, refresh: () => Promise<void>, pollMs: number) {
  const instance = current().instance
  let busy = false
  let disposed = false
  let latest = 0
  let heartbeat = 0
  let controller: AbortController | undefined
  let scheduled: ReturnType<typeof setTimeout> | undefined
  const stale = () => !latest || latest > current().rev
  const check = async () => {
    if (disposed || busy || document.hidden) return
    busy = true
    const expected = latest
    try {
      await refresh()
    } finally {
      busy = false
      // A newer notice can arrive while a slow delta is still in flight.
      if (latest !== expected && stale()) void check()
    }
  }

  function notice(rev: number) {
    heartbeat = Date.now()
    latest = rev
    if (!stale() || scheduled) return
    // Allow local actions to finish their own refresh and batch rapid writes.
    scheduled = setTimeout(() => {
      scheduled = undefined
      if (stale()) void check()
    }, 40)
  }

  async function listen(signal: AbortSignal) {
    if (!instance || !navigator.locks || typeof BroadcastChannel === 'undefined') return
    const name = 'polka.updates.' + instance
    const channel = new BroadcastChannel(name)
    channel.onmessage = ({ data }) => {
      if (Number.isSafeInteger(data)) notice(data)
    }
    try {
      // Avoid exhausting the browser's HTTP/1.1 connections with many open tabs.
      await navigator.locks.request(name, { signal }, async () => {
        let since = current().rev
        while (!signal.aborted) {
          const next = await api.watch(since, instance, signal)
          if (signal.aborted || !Number.isSafeInteger(next.rev)) return
          since = next.instance === instance ? next.rev : 0
          channel.postMessage(since)
          notice(since)
          if (!since) return
        }
      })
    } finally {
      channel.close()
    }
  }

  function start() {
    controller?.abort()
    if (document.hidden) return
    controller = new AbortController()
    // Older servers and browsers still work through the regular refresh.
    const { signal } = controller
    void listen(signal).catch(() => {
      if (signal.aborted) return
      heartbeat = 0
      controller = undefined
    })
  }
  function focus() {
    if (!controller) start()
    void check()
  }
  function resume() {
    start()
    void check()
  }
  start()
  const poll = setInterval(() => {
    if (stale() || Date.now() - heartbeat > 20000) void check()
  }, pollMs)
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('focus', focus)
  window.addEventListener('online', resume)
  return () => {
    disposed = true
    controller?.abort()
    clearTimeout(scheduled)
    clearInterval(poll)
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('focus', focus)
    window.removeEventListener('online', resume)
  }
}
