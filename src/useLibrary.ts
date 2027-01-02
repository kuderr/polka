import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { language, tr, translatedError } from './i18n.ts'
import { toast } from 'sonner'
import {
  type Api,
  AccessDenied,
  canReplaceLibrary,
  client,
  connect,
  explain,
  native,
  quickMode,
  readClipboard,
} from './api'
import {
  empty,
  all,
  label,
  applyChanges,
  releaseSearchText,
  type Destination,
  type Place,
  type Library,
  type Entry,
  type Outcome,
} from './model'
import { useShortcuts } from './shortcuts'
import { useGlobalKeys } from './globalKeys'
import { Collector, initialSession, type Draft, isFile } from './collect'
import { resumeOrder } from './shelfOrder'
import { LibraryActivity, watchLibrary } from './watchLibrary'
import { useImageText } from './imageText/useImageText'
import type { Startup } from './prefetch'
import type { ShareTarget } from './share/actions'
import type { BoardDocument } from './board/document'

export const loadPlace = (): Place => {
  if (quickMode) {
    const id = Number(localStorage.getItem('polka.quick'))
    return { id, type: id ? 'folder' : 'inbox' }
  }
  try {
    return JSON.parse(localStorage.getItem('polka.place') || 'null') || all
  } catch {
    return all
  }
}
export const dest = (p: Place): Destination => ({
  folder: p.type === 'folder' ? p.id : 0,
  plan: p.type === 'plan' ? p.id : 0,
})
export type DropPoint = { x: number; y: number }
export function useLibrary(
  reveal: (id: number) => void,
  relocate: (ids: number[]) => void,
  added?: (ids: number[], d: Destination, point?: DropPoint) => void,
  initial?: Startup,
  assignTags?: (ids: number[]) => void
) {
  const [connection, setApi] = useState<Api>()
  const [activity] = useState(() => new LibraryActivity())
  const [paused, pause] = useState(false)
  const [denied, deny] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState('')
  const [lib, setLib] = useState<Library>(empty)
  // Bind callbacks, queued board saves and upload batches to their original
  // generation. Switching a folder must never silently retarget an edit.
  const generation = lib.generation ?? lib.identity
  useEffect(() => activity.whileVisible(() => releaseSearchText), [activity, generation])
  const api = useMemo(
    () => connection && (generation ? client(connection.conn, generation) : connection),
    [connection, generation]
  )
  const [sharing, share] = useState<ShareTarget>()
  const imageText = useImageText(paused ? undefined : api?.recognizeImage, lib.items, activity)
  useEffect(() => {
    if (sharing && sharing.api !== api) share(undefined)
  }, [api, sharing])
  const [place, setPlace] = useState<Place>(loadPlace)
  const [selected, select] = useState<Set<number>>(new Set())
  const [query, search] = useState('')
  const [session, setSession] = useState(initialSession)
  const [collector] = useState(() => new Collector(readClipboard, setSession))
  const globalKeys = useGlobalKeys(useShortcuts())
  const [uploading, setUploading] = useState('')
  const current = useRef(empty)
  const activeBoardDocument = useRef<BoardDocument | null>(null)
  // A one-shot navigation target. It is intentionally not persisted with the place.
  const [targetItem, target] = useState(0)
  const go = useCallback((p: Place, focus = 0) => {
    target(focus)
    setPlace(p)
    search('')
    select(new Set())
    if (!quickMode) {
      localStorage.setItem('polka.place', JSON.stringify(p))
      window.scrollTo({ top: 0 })
    }
  }, [])
  const refresh = useCallback(
    async (a = api, full = false, onLoaded?: (lib: Library) => void) => {
      if (!a) return
      const ticket = current.current
      try {
        const first = !ticket.rev && full ? initial?.takeState(a) : undefined
        let next = await (first ?? a.state(full ? 0 : ticket.rev, ticket.instance))
        if (!quickMode && !ticket.rev)
          next = await resumeOrder(client(a.conn, next.generation ?? next.identity), next, (message) =>
            toast.error(message)
          )
        if (
          next.items &&
          (next.instance === current.current.instance
            ? next.rev >= current.current.rev
            : current.current === ticket)
        ) {
          if (
            current.current.rev &&
            (next.generation ?? next.identity) !== (current.current.generation ?? current.current.identity)
          ) {
            if (!canReplaceLibrary()) {
              setOffline(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
              pause(true)
              return
            }
            search('')
            select(new Set())
            target(0)
            toast.dismiss()
          }
          const merged = applyChanges(current.current, next)
          current.current = merged
          setLib(merged)
          onLoaded?.(merged)
          if (!next.delta || next.removed?.length || next.items.some((i) => i.trashed)) {
            select((prev) => {
              if (!prev.size) return prev
              const keep = new Set(merged.items.filter((i) => prev.has(i.id)).map((i) => i.id))
              return keep.size === prev.size ? prev : keep
            })
          }
          setPlace((p) =>
            (p.type === 'collection' && p.generation !== (next.generation ?? next.identity)) ||
            (p.type === 'folder' && !next.folders.some((f) => f.id === p.id)) ||
            (p.type === 'plan' && !next.plans.some((f) => f.id === p.id))
              ? all
              : p
          )
        } else if (
          !full &&
          next.rev >= ticket.rev &&
          next.rev <= current.current.rev &&
          (next.instance ?? ticket.instance) === current.current.instance
        ) {
          // A watch refresh can overtake a successful navigation check.
          // Keep the newer snapshot and let the caller revalidate its target.
          onLoaded?.(current.current)
        }
        deny(false)
        setOffline('')
        return true
      } catch (e) {
        const message = explain(e)
        const report = () => {
          if (e instanceof AccessDenied) deny(true)
          if (!current.current.rev) setError(message)
          else setOffline(message)
        }
        // Losing access removes the tab strip and shows the warning. Commit
        // both before React Flow measures the incoming board. Otherwise a
        // pending render can resize it inside its own ResizeObserver.
        if (e instanceof AccessDenied && activeBoardDocument.current) flushSync(report)
        else report()
      }
    },
    [api, initial]
  )
  useEffect(() => {
    let active = true
    const connection = initial ? initial.connect() : connect()
    connection
      .then((a) => {
        if (!active) return
        setApi(a)
        if (a.conn.key) void refresh(a, true)
        else setError('Введи ключ из приложения или файла access.key')
      })
      .catch((e) => setError(explain(e)))
    return () => {
      active = false
    }
  }, [])
  const queued = useMemo(
    () => lib.items.some((i) => i.state === 'pending' || i.state === 'fetching'),
    [lib.items]
  )
  const [openingDemo, setDemo] = useState(false)
  useEffect(() => {
    // The sample writes folders, covers and study steps across several requests.
    // Publish one complete shelf, then resume listening for external changes.
    if (!api || !lib.rev || openingDemo) return
    if (paused) {
      // Preserve the draft in a connected browser where the desktop cannot
      // inspect the open editor. Resume as soon as the user closes it.
      return activity.whileVisible((resumed) => {
        const check = () => {
          if (canReplaceLibrary()) {
            clearInterval(id)
            pause(false)
            void refresh(api, true)
          }
        }
        const id = setInterval(check, 700)
        if (resumed) check()
        return () => clearInterval(id)
      })
    }
    return watchLibrary(
      api,
      () => current.current,
      async () => {
        await refresh(api)
      },
      queued ? 1200 : 3800,
      activity
    )
  }, [api, queued, !!lib.rev, lib.instance, refresh, paused, openingDemo, activity])
  useEffect(() => {
    if (!native || quickMode) return
    const listeners = import('@tauri-apps/api/event').then(({ listen }) =>
      Promise.all([
        listen('polka-pause', () => {
          activity.setTray(true)
          if (collector.value.until) collector.stop(tr('Сбор приостановлен при закрытии окна'))
        }),
        listen('polka-refresh', () => {
          activity.setTray(false)
          window.dispatchEvent(new Event('focus'))
        }),
      ])
    )
    return () => {
      collector.stop()
      void listeners.then((a) => a.forEach((f) => f()))
    }
  }, [])
  const rpc = async (op: string, args: Record<string, unknown> = {}) => {
    if (!api) throw Error(tr('Соединение не установлено'))
    const result = await api.rpc(op, args)
    await refresh(api)
    return result
  }
  async function run<T>(task: () => Promise<T>, after?: (d: T) => void) {
    try {
      const d = await task()
      after?.(d)
      return d
    } catch (e) {
      toast.error(explain(e))
      return undefined
    }
  }
  const savedToast = useRef<string | number | undefined>(undefined)
  function undo(ids: number[], message: string, destination: Destination) {
    const discard = {
      label: tr('Отменить'),
      onClick: () => void run(() => rpc('trash', { ids, trashed: true })),
    }
    const organize = ids.length > 0 && !destination.folder && !destination.plan && lib.folders.length > 0
    const tag =
      ids.length &&
      !organize &&
      lib.tags &&
      assignTags &&
      !destination.tag_ids?.length &&
      !destination.tag_names?.length
        ? { label: tr('Теги'), onClick: () => assignTags(ids) }
        : undefined
    savedToast.current = toast.success(message, {
      cancel: organize || tag ? discard : undefined,
      action: organize
        ? { label: tr('В папку'), onClick: () => relocate(ids) }
        : (tag ?? (ids.length ? discard : undefined)),
    })
  }
  async function submit(data: Draft[], d = dest(place), silent = false, point?: DropPoint) {
    if (!api || !data.length) throw Error(tr('Добавь ссылку, текст или файл'))
    const links = data.filter((it): it is Entry => !isFile(it))
    const files = data.filter(isFile)
    const saved: number[] = [],
      duplicates: number[] = []
    const collect = (r: Outcome) => {
      saved.push(...r.ids)
      duplicates.push(...r.duplicates)
    }
    const queue = (v: Entry[]) => api.rpc('add', { ...d, items: v })
    const failed: Draft[] = []
    let reason = ''
    try {
      for (let i = 0; i < links.length; i += 500) {
        const batch = links.slice(i, i + 500)
        try {
          collect(await queue(batch))
        } catch (e) {
          failed.push(...batch)
          reason = explain(e)
        }
      }
      let n = 0
      for (const f of files) {
        setUploading(tr('Загрузка {index} из {total}', { index: ++n, total: files.length }))
        try {
          collect(await api.upload(f, d))
        } catch (e) {
          failed.push(f)
          reason = explain(e)
        }
      }
      if (!quickMode) await refresh(api)
    } finally {
      setUploading('')
    }
    if (!silent && !quickMode && (saved.length || duplicates.length)) {
      // The newest paste goes in front, with a fresh timer and its own actions.
      if (savedToast.current !== undefined) toast.dismiss(savedToast.current)
      let msg = saved.length ? tr('Добавлено ·') + ' ' + saved.length : tr('Уже на полке')
      if (duplicates.length && saved.length)
        msg += ' · ' + tr('Повторов {count}', { count: duplicates.length })
      if (d.plan && !saved.length) msg = tr('В списке ·') + ' ' + duplicates.length
      if (!d.plan && saved.length && d.folder)
        msg += '  /  ' + (lib.folders.find((f) => f.id === d.folder)?.name || '')
      if (!saved.length && duplicates.length === 1)
        savedToast.current = toast.success(msg, {
          action: { label: tr('Открыть'), onClick: () => reveal(duplicates[0]) },
        })
      else undo(saved, msg, d)
    }
    if (!quickMode && (saved.length || duplicates.length))
      added?.([...new Set([...saved, ...duplicates])], d, point)
    return { saved, duplicates, failed, reason }
  }
  function move(ids: number[], folder: number) {
    return run(
      async () => {
        const { origins } = await api!.rpc<{ origins?: number[][] }>('move', { ids, folder })
        await refresh(api)
        return origins
      },
      (origins) => {
        select(new Set())
        if (!origins?.length && origins) return
        toast.success(
          tr('Перемещено в «{name}»', {
            name: lib.folders.find((f) => f.id === folder)?.name || tr('Входящие'),
          }),
          {
            action: origins
              ? { label: tr('Отменить'), onClick: () => void run(() => rpc('moveBack', { folder, origins })) }
              : undefined,
          }
        )
      }
    )
  }
  // Bind the keyboard undo to the last library revision. A newer write,
  // import or folder switch must not undo an action from a stale window.
  const lastUndo = useRef<
    { library: Pick<Library, 'rev' | 'generation' | 'instance' | 'identity'>; undo: () => void } | undefined
  >(undefined)
  useEffect(() => {
    // Drop callbacks that can retain an earlier shelf and its card elements.
    lastUndo.current = currentUndo()
  }, [lib.rev, lib.instance, lib.generation, lib.identity])
  function rememberUndo(undo: () => void) {
    const { rev, generation, instance, identity } = current.current
    lastUndo.current = { library: { rev, generation, instance, identity }, undo }
    return () => {
      if (lastUndo.current?.undo === undo) lastUndo.current = undefined
    }
  }
  function currentUndo() {
    const entry = lastUndo.current
    if (!entry) return
    // A watch and an RPC may deliver separate copies of the same revision.
    const { rev, instance, generation, identity } = entry.library
    const now = current.current
    if (
      now.rev === rev &&
      now.instance === instance &&
      now.generation === generation &&
      now.identity === identity
    )
      return entry
  }
  function undoLast() {
    const entry = currentUndo()
    if (!entry) return false
    entry.undo()
    return true
  }
  function trash(ids: number[], trashed = true) {
    return run(
      () => rpc('trash', { ids, trashed }),
      () => {
        select(new Set())
        const rollback = () => {
          forget()
          toast.dismiss(notification)
          void run(
            () => rpc('trash', { ids, trashed: !trashed }),
            () => {
              toast.success(trashed ? tr('Восстановлено') : tr('В корзине'))
            }
          )
        }
        const notification = toast.success(trashed ? tr('В корзине') : tr('Восстановлено'), {
          action: { label: tr('Отменить'), onClick: rollback },
        })
        const forget = rememberUndo(rollback)
      }
    )
  }
  function addPlan(ids: number[], plan = 1, navigate = go) {
    return run(
      () => rpc('addSteps', { ids, plan }),
      (r) => {
        select(new Set())
        toast.success(
          r.count
            ? tr('Добавлено в «{name}»', { name: label(view, { type: 'plan', id: plan }) })
            : tr('Уже в этом списке'),
          {
            action: {
              label: tr('Перейти'),
              onClick: () => {
                if (current.current.plans.some((p) => p.id === plan)) navigate({ type: 'plan', id: plan })
              },
            },
          }
        )
      }
    )
  }
  async function example() {
    if (!api || openingDemo) return
    setDemo(true)
    const created = await run(async () => {
      const create = async (name: string, folder = 0) => (await api.rpc('folder', { name, folder })).id
      const parent = await create('Unreal Engine')
      const folder = await create(tr('Свет и атмосфера'), parent)
      // Keep the sample folders in the same order on every platform.
      const light = await create('Lumen', folder)
      const fog = await create(tr('Туман'), folder)
      const refs = await create(tr('Референсы'), folder)
      const root = 'https://dev.epicgames.com/documentation/en-us/unreal-engine/'
      const sample = [
        {
          title: tr('Графы и события в Blueprints'),
          url: root + 'blueprints-visual-scripting-in-unreal-engine',
          folder: refs,
          cover: 'nodes',
        },
        {
          title: tr('Холодный рассвет'),
          body: tr('Оставить холодный дальний план и более тёплый передний. Проверить силуэт деревьев.'),
          folder: refs,
          cover: 'morning',
        },
        {
          title: tr('Материалы в Unreal Engine'),
          url: root + 'unreal-engine-materials',
          folder: light,
          cover: 'spheres',
        },
        {
          title: tr('Проверить в сцене'),
          body: tr('Сравнить свет до и после включения Lumen с одной камеры.'),
          folder: light,
          cover: '',
        },
        {
          title: tr('Освещение с Lumen'),
          url: root + 'lumen-global-illumination-and-reflections-in-unreal-engine',
          folder: light,
          cover: 'hall',
        },
        {
          title: tr('Туман в хвойном лесу'),
          url: root + 'volumetric-fog-in-unreal-engine',
          folder: fog,
          cover: 'forest',
        },
      ]
      const ids: number[] = []
      for (const { cover, folder, ...item } of sample) {
        const r = await api.rpc('add', { items: [item], folder })
        const id = r.ids[0] ?? r.duplicates[0]
        ids.push(id)
        if (cover && r.ids[0]) {
          const b = await (await fetch('/examples/' + cover + '.jpg')).blob()
          if (b.type.startsWith('image/'))
            await api.upload(new File([b], cover + '.jpg'), { folder, plan: 0 }, id)
        }
      }
      await api.rpc('addSteps', { plan: 1, ids: [ids[4], ids[5], ids[3]] })
      return folder
    })
    await refresh(api, true, (next) => {
      if (!created || (next.generation ?? next.identity) !== generation) return
      go({ type: 'folder', id: created })
      toast.success(tr('Пример готов. Три шага в списке «На сегодня».'))
    })
    setDemo(false)
  }
  const locale = language()
  const view = useMemo(
    () =>
      locale === 'ru'
        ? lib
        : {
            ...lib,
            plans: lib.plans.map((pl) => (pl.id === 1 ? { ...pl, name: tr('На сегодня') } : pl)),
          },
    [lib, locale]
  )
  return {
    api: api!,
    imageText,
    activity,
    error: translatedError(error),
    offline,
    accessLost: paused || denied,
    lib: view,
    place,
    go,
    targetItem,
    target,
    selected,
    select,
    query,
    search,
    session,
    collector,
    globalKeys,
    uploading,
    refresh,
    rpc,
    run,
    submit,
    move,
    trash,
    undoLast,
    rememberUndo,
    latest: () => current.current,
    activeBoardDocument,
    sharing,
    share,
    addPlan,
    example,
    openingDemo,
  }
}
export type Store = ReturnType<typeof useLibrary>
