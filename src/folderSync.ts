import { useEffect, useRef, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'sonner'
import { canReplaceLibrary, native, quickMode, readRemote } from './api'
import { tr } from './i18n'
import type { Store } from './useLibrary'

type Action = 'status' | 'connect' | 'tick' | 'resolve' | 'disconnect'
type Branch = { id: string; local: boolean; items: number; updated: number }
type Status = {
  state: 'off' | 'ready' | 'changed' | 'waiting' | 'conflict'
  path?: string
  updated?: number
  versions?: Branch[]
  backups?: string
}
type View = Status & { error?: string; busy?: Action }
const initial: View = { state: 'off' }
let view = initial
let active: { safe: () => boolean; reload: () => Promise<void> } | undefined
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function publish(next: View) {
  view = next
  for (const fn of listeners) fn()
}
export const useFolderStatus = () => useSyncExternalStore(subscribe, () => view)

export function syncProblem(code: string) {
  switch (code) {
    case 'folder_missing':
      return tr('Папка недоступна. Проверь диск или подключение облака.')
    case 'invalid_folder':
      return tr('Выбери другую папку за пределами рабочей библиотеки.')
    case 'damaged':
      return tr('Не удалось проверить файлы в папке. Твои данные остались на компьютере.')
    case 'unsupported':
      return tr('Обнови Polka, чтобы прочитать эту папку. Данные на компьютере остались без изменений.')
    case 'conflict_changed':
      return tr('Список версий изменился. Обнови его и выбери версию заново.')
    case 'busy':
      return tr('Заверши редактирование и быстрый ввод, затем повтори.')
    default:
      return tr('Проверь доступ к папке и свободное место на диске.')
  }
}

export async function folderAction(action: Action, id?: string, background = false) {
  const owner = active
  if (!owner || view.busy) return
  const previous = view
  publish({ ...previous, busy: action })
  try {
    let next = await invoke<Status | null>('sync_folder', {
      action,
      id,
      allowPull: owner.safe() && canReplaceLibrary(),
    })
    if (!next) return publish(previous) // native picker cancelled
    if (next.state === 'changed') {
      await owner.reload()
      // Applying a choice and publishing the resulting version are distinct.
      // Publication can still be waiting for a file or a writable drive.
      next = await invoke<Status>('sync_folder', { action: 'status', allowPull: false })
    }
    if (next.state === 'conflict' && previous.state !== 'conflict' && background)
      toast(tr('В настройках библиотеки выбери версию для синхронизации.'))
    if (action === 'disconnect') toast(tr('Папка отключена. Файлы в ней сохранены.'))
    publish(next)
  } catch (e) {
    const error = String(e)
    if (background && error === 'busy' && action !== 'status') return publish(previous)
    // Connection may have been recorded before an I/O failure. Re-read just
    // the local status so disconnect is always available, even offline.
    let saved: Status = previous
    if (action === 'connect' || action === 'resolve') {
      saved = await invoke<Status>('sync_folder', { action: 'status', allowPull: false }).catch(
        () => previous
      )
    }
    publish({ ...saved, error })
    if (background && !previous.error && action !== 'status') toast.error(syncProblem(error))
  }
}

// Only the main, local desktop view owns the timers. A revision schedules one
// trailing pass, while a periodic check also picks up changes from other devices.
export function useFolderSync(s: Store, editing: boolean) {
  const { api, lib, refresh } = s
  const enabled = !!(native && !quickMode && api?.conn.root && !readRemote() && lib.rev)
  const blocked =
    editing || !!s.uploading || !!s.session.until || !!s.session.drafts.length || s.openingDemo || !!s.offline
  const current = useRef({ blocked, refresh })
  current.current = { blocked, refresh }
  useEffect(() => {
    if (!enabled) return
    const owner = {
      safe: () => !current.current.blocked,
      reload: async () => {
        await current.current.refresh(undefined, true)
      },
    }
    active = owner
    let disposed = false
    const tick = async (initial = false) => {
      if (disposed || active !== owner || view.busy) return
      if (initial || (view.state === 'off' && view.error === 'busy'))
        await folderAction('status', undefined, true)
      if (!disposed && view.state !== 'off') await folderAction('tick', undefined, true)
    }
    const check = () => void tick()
    const start = setTimeout(() => void tick(true), 0)
    let timer: ReturnType<typeof setInterval> | undefined
    // Keep an active sync running in the tray. A disconnected library
    // needs no periodic wakeups until a connection or a pending status retry.
    const watchStatus = () => {
      if (view.state !== 'off' || view.error === 'busy') timer ??= setInterval(check, 15000)
      else if (timer !== undefined) {
        clearInterval(timer)
        timer = undefined
      }
    }
    const unsubscribe = subscribe(watchStatus)
    watchStatus()
    window.addEventListener('focus', check)
    return () => {
      disposed = true
      active = undefined
      unsubscribe()
      clearTimeout(start)
      clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled || view.state === 'off') return
    const timer = setTimeout(() => {
      if (view.state !== 'off') void folderAction('tick', undefined, true)
    }, 1600)
    return () => clearTimeout(timer)
  }, [enabled, lib.rev, blocked])
}
