import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Item } from '../model'
import type { LibraryActivity } from '../watchLibrary'
import { recentImages, scan, type Recognize, type Scans, type Word } from './regions'

type Session = { source: Recognize; read: Recognize; done: Scans }
type Job = { read: Recognize; id: number; original: string }

// Share a pending read between the viewer and the background pass. Each
// explicit opt-in gets a fresh reader, even for the same library and hash.
function start(source: Recognize): Session {
  const pending = new Map<string, Promise<Word[]>>()
  const read: Recognize = (id, original) => {
    const key = id + ':' + original
    const existing = pending.get(key)
    if (existing) return existing
    const task = source(id, original).finally(() => pending.delete(key))
    pending.set(key, task)
    return task
  }
  return { source, read, done: new Map() }
}

// Never persist the opt-in or copy the results into items, requests or storage.
export function useImageText(recognize: Recognize | undefined, items: Item[], activity: LibraryActivity) {
  const [session, set] = useState<Session>()
  const [busy, running] = useState(false)
  const pending = useRef<Job>(undefined)
  const active = session?.source === recognize ? session : undefined
  const read = active?.read
  const enabled = !!active
  const targets = useMemo(() => (enabled ? recentImages(items) : undefined), [enabled, items])
  // Hide old rows during render itself, including when a library changes with
  // a request in flight or an ID is reused for another original.
  const scans = useMemo(() => {
    if (!active || !targets) return
    return new Map([...active.done].filter(([id, result]) => targets.get(id) === result.original))
  }, [active, targets])

  useLayoutEffect(() => {
    const job = pending.current
    if (job && (read !== job.read || targets?.get(job.id) !== job.original)) pending.current = undefined
    if (!session) return
    if (!active || !scans) set(undefined)
    else if (scans.size !== session.done.size) set({ ...active, done: scans })
  }, [session, active, read, targets, scans])

  // Catalog deltas can replace the items array faster than Vision runs.
  // Schedule by identity, not array, and finish one read before starting
  // another. A retired job can finish but cannot repopulate the index.
  const next = !busy && targets && scans ? [...targets].find(([id]) => !scans.has(id)) : undefined
  const id = next?.[0],
    original = next?.[1]
  useEffect(() => {
    if (!read || !id || !original) return
    return activity.whileVisible(() => {
      const timer = setTimeout(async () => {
        const job = { read, id, original }
        pending.current = job
        running(true)
        const result = await scan(read, id, original)
        running(false)
        if (pending.current !== job) return
        pending.current = undefined
        set((current) =>
          current?.read === read ? { ...current, done: new Map(current.done).set(id, result) } : current
        )
      }, 80)
      return () => clearTimeout(timer)
    })
  }, [read, id, original, activity])

  if (!recognize) return
  return {
    recognize: read ?? recognize,
    enabled,
    scans,
    total: targets?.size ?? 0,
    skipped: scans ? [...scans.values()].filter((result) => !result.words).length : 0,
    toggle: (on: boolean) => set(on ? start(recognize) : undefined),
  }
}
