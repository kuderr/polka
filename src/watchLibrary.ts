import type { Api } from './api'
import type { Library } from './model'

const heartbeatLimit = 20000

// A desktop WebView can stay "visible" to the DOM after it goes to the tray.
// Keep this independent of saves, quick capture and native folder publishing.
export class LibraryActivity extends EventTarget {
  private tray = false

  setTray(hidden: boolean) {
    if (hidden === this.tray) return
    this.tray = hidden
    this.dispatchEvent(new Event('change'))
  }

  whileVisible(start: (resumed: boolean) => () => void) {
    let stop: (() => void) | undefined
    const suspend = () => {
      stop?.()
      stop = undefined
    }
    const change = () => {
      if (document.hidden || this.tray) suspend()
      else stop ??= start(true)
    }
    if (!document.hidden && !this.tray) stop = start(false)
    this.addEventListener('change', change)
    document.addEventListener('visibilitychange', change)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('pageshow', change)
    return () => {
      suspend()
      this.removeEventListener('change', change)
      document.removeEventListener('visibilitychange', change)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', change)
    }
  }
}

export function watchLibrary(
  api: Api,
  current: () => Library,
  refresh: () => Promise<void>,
  pollMs: number,
  activity = new LibraryActivity()
) {
  return activity.whileVisible((resumed) => subscribe(api, current, refresh, pollMs, resumed))
}

// One visible tab waits for changes. Only the revision crosses windows, never
// an access key or a card. Every reader uses its own authenticated delta request.
function subscribe(
  api: Api,
  current: () => Library,
  refresh: () => Promise<void>,
  pollMs: number,
  resumed: boolean
) {
  const instance = current().instance ?? ''
  let busy = false
  let disposed = false
  let latest = 0
  let deadline = 0
  let retryAt = Infinity
  let controller: AbortController | undefined
  let poll: ReturnType<typeof setTimeout> | undefined
  let scheduled: ReturnType<typeof setTimeout> | undefined
  const stale = () => !latest || latest > current().rev

  // The server answers at least every 15 s. Arm a single watchdog rather
  // than waking every 1.2 s while previews are running. Older servers and
  // missed notifications still use the short polling interval.
  function arm() {
    clearTimeout(poll)
    if (disposed || busy) return
    const remaining = deadline - Date.now()
    const delay = latest > current().rev || remaining <= 0 ? pollMs : remaining
    poll = setTimeout(() => {
      if (!controller && Date.now() >= retryAt) {
        retryAt = Date.now() + heartbeatLimit
        start()
      }
      void check()
    }, delay)
  }

  async function check() {
    if (disposed || busy) return
    busy = true
    clearTimeout(poll)
    // A follower may have missed a notice between its initial read and
    // opening the channel. Catch up once, then wait for the next heartbeat.
    if (controller && !deadline) deadline = Date.now() + heartbeatLimit
    const expected = latest
    try {
      await refresh()
    } finally {
      busy = false
      // A newer notice can arrive while a slow delta is still in flight.
      if (latest !== expected && stale()) void check()
      else arm()
    }
  }

  function notice(rev: number) {
    if (disposed) return
    retryAt = 0
    deadline = Date.now() + heartbeatLimit
    latest = rev
    arm()
    if (!stale() || scheduled) return
    // Allow local actions to finish their own refresh and batch rapid writes.
    scheduled = setTimeout(() => {
      scheduled = undefined
      if (stale()) void check()
    }, 40)
  }

  async function listen(signal: AbortSignal) {
    const name = 'polka.updates.' + instance
    const channel = new BroadcastChannel(name)
    channel.onmessage = ({ data }) => {
      if (!signal.aborted && Number.isSafeInteger(data)) notice(data)
    }
    try {
      // Avoid exhausting the browser's HTTP/1.1 connections with many open tabs.
      await navigator.locks.request(name, { signal }, async () => {
        if (signal.aborted) return
        deadline = Date.now() + heartbeatLimit
        arm()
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
    deadline = 0
    arm()
    if (!instance || !navigator.locks || typeof BroadcastChannel === 'undefined') return
    controller = new AbortController()
    const { signal } = controller
    // A legacy server may reject watch. Retry a broken subscription only
    // after receiving a valid notice or when connectivity/focus returns.
    const fallback = () => {
      if (signal.aborted) return
      controller = undefined
      deadline = 0
      arm()
    }
    void listen(signal).then(fallback, fallback)
  }
  function focus() {
    if (!controller) start()
    void check()
  }
  function online() {
    start()
    void check()
  }
  start()
  if (resumed) void check()
  window.addEventListener('focus', focus)
  window.addEventListener('online', online)
  return () => {
    disposed = true
    controller?.abort()
    clearTimeout(scheduled)
    clearTimeout(poll)
    window.removeEventListener('focus', focus)
    window.removeEventListener('online', online)
  }
}
