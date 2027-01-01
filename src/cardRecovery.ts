import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { native, quickMode, readRemote } from './api'
import { useFolderStatus } from './folderSync'
import { containsSecret, type Item } from './model'
import type { Store } from './useLibrary'

type Fields = Pick<Item, 'title' | 'url' | 'body'>
type Draft = Partial<Fields> & { key: string; instance: string; version: number; time: number }
const prefix = 'polka.card-edit.1.'
const lifetime = 7 * 86400000
const limit = 128 * 1024
const maxCopies = 4

// The runtime instance rotates on every restart. A new process can recover a
// copy only for the same local directory, database, snapshot and original card.
async function localKey(scope: string) {
  const status = await invoke<{ state: string }>('sync_folder', { action: 'status', allowPull: false })
  if (status.state !== 'off') return
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope))
  return prefix + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function bounded(fields: Partial<Fields>) {
  return (
    (fields.title === undefined || (typeof fields.title === 'string' && fields.title.length <= 500)) &&
    (fields.url === undefined || (typeof fields.url === 'string' && fields.url.length <= 16383)) &&
    (fields.body === undefined || (typeof fields.body === 'string' && fields.body.length <= limit)) &&
    [fields.title, fields.url, fields.body].some((v) => v !== undefined) &&
    ![fields.title, fields.url, fields.body].some((v) => v && containsSecret(v))
  )
}

function load(key: string) {
  try {
    const raw = localStorage.getItem(key)
    if (raw && raw.length <= limit) {
      const d = JSON.parse(raw) as Draft
      const age = Date.now() - d.time
      if (
        Number.isSafeInteger(d.time) &&
        d.key === key &&
        age >= 0 &&
        age < lifetime &&
        Number.isSafeInteger(d.version) &&
        /^[a-f0-9]{32}$/.test(d.instance) &&
        bounded(d)
      )
        return d
    }
  } catch {
    // A malformed copy must never prevent opening the original.
  }
  remove(key)
}

function prune(keep: string) {
  const others = Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix) && key !== keep)
    .map((key) => ({ key, time: load(key)?.time ?? 0 }))
    .sort((a, b) => b.time - a.time)
  for (const { key } of others.slice(maxCopies - 1)) localStorage.removeItem(key)
}

function remove(key?: string) {
  try {
    if (key) localStorage.removeItem(key)
  } catch {
    // Storage can be disabled or revoked at runtime.
  }
}

export function useCardRecovery(s: Store, item: Item, editing: boolean, version: number, fields: Fields) {
  const folder = useFolderStatus()
  const { root, base } = s.api.conn
  const { instance, identity, generation } = s.lib
  const opened = useRef({ instance, identity, generation, root })
  const local =
    native &&
    !quickMode &&
    root &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(base) &&
    !readRemote() &&
    !item.trashed &&
    folder.state === 'off' &&
    !folder.error &&
    instance &&
    instance === opened.current.instance &&
    root === opened.current.root &&
    generation === opened.current.generation &&
    identity === opened.current.identity &&
    identity
  const scope = useMemo(
    () => (local ? JSON.stringify([root, identity, generation, item.id, item.created]) : ''),
    [local, root, identity, generation, item.id, item.created]
  )
  const [slot, setSlot] = useState<{ scope: string; key?: string; copy?: Draft; unavailable?: boolean }>()
  const [failed, setFailed] = useState(false)
  const current = scope && slot?.scope === scope ? slot : undefined
  const key = current?.key
  const copy = current?.copy
  const { title, body, url } = fields
  const changed = title !== item.title || url !== item.url || body !== item.body
  useEffect(() => {
    if (!scope) {
      setSlot(undefined)
      return
    }
    let active = true
    void localKey(scope)
      .then((key) => {
        if (!active) return
        if (!key) return setSlot({ scope })
        const copy = load(key)
        if (copy && copy.version !== item.updated) remove(key)
        setSlot({ scope, key, copy: copy?.version === item.updated ? copy : undefined })
      })
      .catch(() => {
        if (active) setSlot({ scope, unavailable: true })
      })
    return () => {
      active = false
    }
  }, [scope, item.updated])

  useEffect(() => {
    if (!editing || !key || !instance || version !== item.updated) return
    if (!changed) {
      remove(key)
      setFailed(false)
      return
    }
    // A title edit should never copy the rest of the original to browser storage.
    const data: Draft = { key, version, instance, time: Date.now() }
    if (title !== item.title) data.title = title
    if (body !== item.body) data.body = body
    if (url !== item.url) data.url = url
    try {
      if (
        readRemote() ||
        !bounded(data) ||
        [data.title, data.body, data.url].some((v) => v?.includes(s.api.conn.key))
      ) {
        remove(key)
        setFailed(true)
        return
      }
      const raw = JSON.stringify(data)
      if (raw.length > limit) {
        remove(key)
        setFailed(true)
        return
      }
      if (localStorage.getItem(key) === null) prune(key)
      localStorage.setItem(key, raw)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [
    editing,
    key,
    instance,
    version,
    item.updated,
    item.title,
    item.body,
    item.url,
    changed,
    title,
    body,
    url,
    s.api,
  ])

  function discard() {
    remove(key)
    setFailed(false)
    setSlot((prev) => prev && { ...prev, copy: undefined })
  }
  const offer = !editing && copy?.version === item.updated ? copy : undefined
  return {
    offer,
    discard,
    blocked: !!offer || (!!scope && !current),
    failed: editing && changed && (failed || current?.unavailable || (key && version !== item.updated)),
  }
}
