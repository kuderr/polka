import { tr } from './i18n.ts'
import type { Api } from './api'
import type { Library, ShelfOrder } from './model'

// A reload can cancel the POST between the optimistic drag and the server reply.
// Remember only IDs, only in the current tab and only while a write is unfinished.
const keyFor = (identity: string) => 'polka.order.pending.' + identity
export async function saveOrder(api: Api, identity: string, order: ShelfOrder) {
  const key = keyFor(identity)
  // Store before sending. A browser can discard the page before pagehide fires.
  const body = JSON.stringify(order)
  try {
    sessionStorage.setItem(key, body)
  } catch {
    // A disabled or full session store must not prevent a normal save.
  }
  try {
    return await api.rpc<{ version: number }>('arrange', order)
  } catch (error) {
    // A lost response does not imply the server lost the write.
    const state = await api.state().catch(() => undefined)
    const saved = state?.orders?.find((o) => o.scope === order.scope)
    if (saved && saved.version !== order.version && sameOrder(saved, order)) return { version: saved.version }
    throw error
  } finally {
    try {
      if (sessionStorage.getItem(key) === body) sessionStorage.removeItem(key)
    } catch {
      // Recovery also checks the stored revision before attempting a write.
    }
  }
}

function sameOrder(a: ShelfOrder, b: ShelfOrder) {
  return a.ids.length === b.ids.length && a.ids.every((id, i) => id === b.ids[i])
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
  const { orders } = initial
  const identity = initial.generation ?? initial.identity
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
    if (!result || !sameOrder(result, draft))
      notify(tr('Не удалось восстановить перемещение. Показан сохранённый порядок.'))
    return latest
  }
}
