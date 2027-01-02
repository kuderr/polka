import { isTauri } from '@tauri-apps/api/core'

type Session = {
  notify?: () => void
  close?: () => Promise<void>
}

let active: Session | undefined
let restoring: Promise<void> | undefined

function systemExit(session: Session) {
  if (active !== session) return
  active = undefined
  session.notify?.()
}

async function browser(session: Session) {
  const root = document.documentElement
  const inherited = document.fullscreenElement
  // Keep all portals in fullscreen and request it within the original user gesture.
  if (!inherited) await root.requestFullscreen()
  const changed = () => {
    if (document.fullscreenElement) return
    document.removeEventListener('fullscreenchange', changed)
    systemExit(session)
  }
  document.addEventListener('fullscreenchange', changed)
  changed()
  return async () => {
    document.removeEventListener('fullscreenchange', changed)
    if (!inherited && document.fullscreenElement === root) await document.exitFullscreen()
  }
}

async function desktop(session: Session) {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const window = getCurrentWindow()
  if (window.label !== 'main' || !session.notify) return

  // On macOS Tao may report the requested state before the Space animation
  // even starts. Wait for a native resize too, with a bound for missing events.
  const mac = /Mac/.test(globalThis.navigator?.platform)
  let changing = true
  let resized = false
  async function change(target: boolean) {
    changing = true
    resized = false
    await window.setFullscreen(target)
    let reached = false
    let observed: boolean | undefined
    for (const delay of [0, 40, 100, 200, 400, 800]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
      observed = await window.isFullscreen().catch(() => undefined)
      if (observed === target) reached = true
      if (reached && (!mac || resized)) return true
    }
    // A lost IPC reply must not orphan fullscreen after a successful command.
    return reached || observed === undefined
  }

  function check() {
    if (changing) {
      resized = true
      return
    }
    void window
      .isFullscreen()
      .then((full) => {
        if (full || active !== session) return
        unlisten()
        systemExit(session)
      })
      .catch(() => {})
  }
  const unlisten = await window.onResized(check).catch(() => () => {})
  const inherited = await window.isFullscreen().catch(() => undefined)
  if (!session.notify || inherited === undefined) {
    unlisten()
    return
  }
  if (!inherited && !(await change(true).catch(() => false))) {
    unlisten()
    return
  }
  changing = false
  check()
  return async () => {
    try {
      if (!inherited) await change(false)
    } finally {
      unlisten()
    }
  }
}

function release(session: Session) {
  if (session !== active || session.notify || !session.close) return
  active = undefined
  restoring = session
    .close()
    .catch(() => {})
    .finally(() => {
      restoring = undefined
    })
}

async function open(session: Session) {
  try {
    if (restoring) await restoring
    if (session.notify) session.close = await (isTauri() ? desktop(session) : browser(session))
  } catch {
    // Fullscreen may be unsupported or denied. The card still fills the viewport.
  }
  if (!session.close && active === session) active = undefined
  release(session)
}

export function enterCardFullscreen(onSystemExit: () => void): () => void {
  // A new card can take over a pending request. A stale unmount cannot close it.
  const notify = () => onSystemExit()
  if (active) active.notify = notify
  else {
    active = { notify }
    void open(active)
  }
  return () => {
    if (active?.notify !== notify) return
    const session = active
    session.notify = undefined
    queueMicrotask(() => release(session))
  }
}
