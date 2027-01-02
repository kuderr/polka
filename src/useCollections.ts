import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { explain } from './api'
import { tr } from './i18n'
import { calendarZone } from './shelf'
import {
  changeCollections,
  collectionKey,
  materialFilter,
  missingTarget,
  readCollections,
  retainedMatches,
  type AddedWindow,
  type Collection,
  type CollectionRule,
} from './collectionRules'
import type { Store } from './useLibrary'

const localChange = new EventTarget()
function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  localChange.addEventListener('change', listener)
  return () => {
    window.removeEventListener('storage', listener)
    localChange.removeEventListener('change', listener)
  }
}
function readLocal(key: string) {
  try {
    return key ? localStorage.getItem(key) : null
  } catch {
    return ''
  }
}

// Plain HTTP origins do not expose Web Locks. An exclusive IndexedDB
// transaction still serializes the whole read/check/write across windows.
// No names, rules or other user data are written to the lock store.
function exclusiveWrite(key: string, write: () => boolean | undefined) {
  if (navigator.locks) return navigator.locks.request(key, write)
  return new Promise<boolean | undefined>((resolve, reject) => {
    const open = indexedDB.open('polka.collection-locks', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('locks')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('locks', 'readwrite')
        tx.onabort = () => reject(tx.error)
        // The request runs only after earlier transactions have finished.
        tx.objectStore('locks').get(key).onsuccess = () => resolve(write())
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
}

export async function saveCollection(
  generation: string,
  previous: Collection | undefined,
  next: Collection | undefined,
  current: () => boolean
) {
  const key = collectionKey(generation)
  const write = () => {
    if (!current()) return false
    const rules = readCollections(readLocal(key))
    if (!rules) return
    const changed = changeCollections(rules, previous, next)
    if (!changed) return false
    const text = changed.length ? JSON.stringify(changed) : null
    try {
      if (text) localStorage.setItem(key, text)
      else localStorage.removeItem(key)
    } catch {
      return
    }
    localChange.dispatchEvent(new Event('change'))
    if (readLocal(key) === text) return true
  }
  const saved = await exclusiveWrite(key, write)
  if (saved === undefined) throw Error()
  return saved
}

function watchDay(listener: () => void) {
  let timer: ReturnType<typeof setTimeout>
  function check() {
    clearTimeout(timer)
    listener()
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    // Time zone changes have no standard browser event.
    timer = setTimeout(check, Math.max(1, Math.min(60_000, midnight.getTime() - Date.now())))
  }
  check()
  window.addEventListener('focus', check)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('focus', check)
  }
}
const noWatch = () => () => {}
const calendar = () => calendarZone() + '|' + new Date().toDateString()

// A rename or an edit to another collection reparses the entire list.
// Compare the saved identity and all constraints, ignoring display metadata.
function membershipKey({ name, version, ...rule }: CollectionRule & Partial<Collection>) {
  return JSON.stringify(rule)
}

type Reply = {
  generation: string
  instance: string
  rev: number
  count: number
  ids: number[]
  added_window?: AddedWindow
}

export function useMatches(s: Store, rule?: CollectionRule, countOnly = false) {
  const { api, lib, refresh } = s
  const generation = lib.generation ?? lib.identity
  const missing = rule && missingTarget(rule, lib)
  const visibleDays = useCallback(
    (listener: () => void) => s.activity.whileVisible(() => watchDay(listener)),
    [s.activity]
  )
  const day = useSyncExternalStore(
    rule?.addedDays ? visibleDays : noWatch,
    rule?.addedDays ? calendar : () => ''
  )
  const [attempt, retry] = useState(0)
  const request = useMemo(() => {
    if (!api || !generation || !rule || missing || rule.tags.ids.length > 128) return
    return { api, generation, rev: lib.rev, instance: lib.instance, rule, day, countOnly }
  }, [api, generation, lib.rev, lib.instance, rule, day, countOnly, missing, attempt])
  type Result = {
    request: NonNullable<typeof request>
    ids?: Set<number>
    count?: number
    error?: string
    window?: AddedWindow
  }
  const [result, setResult] = useState<Result>()
  useEffect(() => {
    if (!request) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const filter = materialFilter(request.rule, request.day.split('|')[0], Date.now())
    request.api
      .rpc<Reply>('filterMaterials', { filter, count_only: countOnly }, signal)
      .then(async (response) => {
        if (signal.aborted) return
        const sameLibrary =
          response.generation === request.generation && response.instance === request.instance
        if (sameLibrary && response.rev > request.rev) {
          // A second save overtook this check. Refreshing the catalog will
          // start a new check without briefly reporting an empty collection.
          let advanced = false
          await refresh(request.api, false, (next) => {
            advanced = next.rev > request.rev
          })
          if (signal.aborted || advanced) return
        }
        if (!sameLibrary || response.rev !== request.rev)
          throw Error(tr('Данные изменились в другом окне. Обновите библиотеку и повторите.'))
        setResult(
          countOnly
            ? { request, count: response.count }
            : { request, ids: new Set(response.ids), window: response.added_window }
        )
      })
      .catch((e) => {
        if (!signal.aborted) setResult({ request, error: explain(e) })
      })
    return () => controller.abort()
  }, [request, countOnly, refresh])
  const ready = result && result.request === request ? result : undefined
  const ids = useMemo(() => {
    if (!request || !result?.ids) return
    const previous = result.request
    if (previous === request) return result.ids
    if (
      previous.api !== request.api ||
      previous.generation !== request.generation ||
      previous.instance !== request.instance ||
      previous.day !== request.day ||
      (previous.rule !== request.rule && membershipKey(previous.rule) !== membershipKey(request.rule))
    )
      return
    return retainedMatches(request.rule, result.ids, lib, result.window)
  }, [request, result, lib])
  return {
    ids,
    count: ready?.count,
    missing,
    error: ready?.error,
    pending: !!request && !ready,
    retry: () => {
      retry((n) => n + 1)
      void s.refresh()
    },
  }
}

export function useCollections(s: Store) {
  const { lib, place } = s
  const generation = lib.generation ?? lib.identity
  const key = generation && lib.materialFilters ? collectionKey(generation) : ''
  const raw = useSyncExternalStore(subscribe, () => readLocal(key))
  const rules = useMemo(() => readCollections(raw) ?? [], [raw])
  const active =
    place.type === 'collection' && place.generation === generation
      ? rules.find((c) => c.id === place.id)
      : undefined
  const matches = useMatches(s, active)
  return { generation, supported: !!key, rules, active, ...matches }
}
export type Collections = ReturnType<typeof useCollections>
