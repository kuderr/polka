import type { Api } from './api'
import type { Library, ShelfOrder } from './model'

// A reload can cancel the POST between the optimistic drag and the server reply.
// Remember only IDs, only in the current tab and only while a write is unfinished.
const keyFor = (identity: string) => 'polka.order.pending.' + identity
export async function saveOrder(api: Api, identity: string, order: ShelfOrder) {
  function remember() {
    try {
      sessionStorage.setItem(keyFor(identity), JSON.stringify(order))
    } catch {
      // The request can still finish when session storage is disabled.
    }
  }
  window.addEventListener('pagehide', remember)
  try {
    return await api.rpc<{ version: number }>('arrange', order)
  } finally {
    window.removeEventListener('pagehide', remember)
  }
}

function takeOrder(identity: string): ShelfOrder | undefined {
  try {
    const key = keyFor(identity)
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    sessionStorage.removeItem(key)
    const { scope, ids, version } = JSON.parse(raw)
    if (
      Number.isSafeInteger(scope) &&
      scope >= -1 &&
      Number.isSafeInteger(version) &&
      version >= 0 &&
      Array.isArray(ids) &&
      ids.every((id) => Number.isSafeInteger(id) && id > 0)
    ) {
      return { scope, ids, version }
    }
  } catch {
    // A malformed or unavailable draft must never prevent the library from opening.
  }
}

export async function resumeOrder(api: Api, initial: Library, notify: (message: string) => void) {
  const { identity, orders } = initial
  if (!identity || !orders) return initial
  const draft = takeOrder(identity)
  if (!draft) return initial
  const previous = orders.find((o) => o.scope === draft.scope)
  if ((previous?.version ?? 0) !== draft.version) return initial
  if (draft.scope > 0 && !initial.folders.some((f) => f.id === draft.scope)) return initial
  try {
    const { version } = await saveOrder(api, identity, draft)
    // Keep the original revision so the next incremental refresh also picks up
    // unrelated changes that happened during recovery.
    return { ...initial, orders: [...orders.filter((o) => o !== previous), { ...draft, version }] }
  } catch {
    // The original request or a different window may have won the version check.
    const latest = await api.state().catch(() => initial)
    const result = latest.orders?.find((o) => o.scope === draft.scope)
    if (!result || result.ids.length !== draft.ids.length || result.ids.some((id, i) => id !== draft.ids[i]))
      notify('Не удалось восстановить перемещение. Показан сохранённый порядок.')
    return latest
  }
}
