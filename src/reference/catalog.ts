import { useEffect, useMemo, useState } from 'react'
import { client, connect, explain, type Api } from '../api'
import { tr } from '../i18n'
import { applyChanges, chain, empty, type BoardInfo, type Library } from '../model'
import { watchLibrary } from '../watchLibrary'
import type { BoardFile } from '../board/document'
import type { Pin } from './actions'

export type Target = Pin & { member?: { node: string; item: number } }
export type Catalog = { api: Api; lib: Library }
export type LiveCatalog = Catalog & { refresh: () => Promise<Library> }

export function folderPath(lib: Library, scope: number) {
  if (scope === -1) return tr('Входящие')
  if (!scope) return tr('Все материалы')
  return chain(lib.folders, scope)
    .map((f) => f.name)
    .join(' › ')
}

export function resolvePin(lib: Library, target?: Target) {
  if (!target || target.generation !== (lib.generation ?? lib.identity)) return
  if (target.kind === 'board') {
    const board = lib.boards?.find((b) => b.id === target.id)
    if (board) return { board, path: folderPath(lib, board.scope) }
  } else {
    const item = lib.items.find((i) => i.id === target.id && !i.trashed)
    if (item) return { item, path: folderPath(lib, item.folder || -1) }
  }
}

// Do not mount the editable library here. In particular, opening a reference
// must never replay a pending order, recover an edit or register shortcuts.
export function useCatalog() {
  const [snapshot, set] = useState<LiveCatalog>()
  const [revoked, revoke] = useState(false)
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let unwatch: (() => void) | undefined
    function stop() {
      controller.abort()
      unwatch?.()
      window.removeEventListener('polka-reference-denied', denied)
    }
    function failed(message: string) {
      if (signal.aborted) return
      stop()
      set(undefined)
      fail(message)
    }
    function denied() {
      revoke(true)
      failed(tr('Материал недоступен'))
    }
    async function read() {
      const connection = await connect()
      if (signal.aborted) return
      let lib = empty
      let api = connection
      async function delta() {
        try {
          const next = await connection.state(lib.rev, lib.instance, signal)
          if (signal.aborted || !next.items) return
          if (!lib.rev || lib.generation !== next.generation || lib.identity !== next.identity) {
            api = client(connection.conn, next.generation ?? next.identity)
          }
          lib = applyChanges(lib, next)
          set({ api, lib, refresh })
        } catch (reason) {
          failed(explain(reason))
        }
      }
      // Uploads need their new shelf rows before measuring them. Serialize
      // the delta with watch notifications, even when both arrive together.
      let reading = Promise.resolve()
      function refresh() {
        reading = reading.then(() => (signal.aborted ? undefined : delta()))
        return reading.then(() => (signal.aborted ? empty : lib))
      }
      await refresh()
      if (!signal.aborted)
        unwatch = watchLibrary(
          connection,
          () => lib,
          async () => {
            await refresh()
          },
          1800
        )
    }
    window.addEventListener('polka-reference-denied', denied)
    void read().catch((e) => failed(explain(e)))
    return stop
  }, [attempt])
  return {
    snapshot,
    error,
    revoked,
    retry: () => {
      revoke(false)
      fail('')
      retry((n) => n + 1)
    },
  }
}

export function useSavedBoard(api: Api, board?: BoardInfo) {
  const [attempt, retry] = useState(0)
  const request = useMemo(
    () => ({ api, id: board?.id, version: board?.version }),
    [api, board?.id, board?.version, attempt]
  )
  const [result, receive] = useState<{ request: typeof request; file?: BoardFile; error?: string }>()
  useEffect(() => {
    if (!request.id) {
      receive(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void api
      .rpc<BoardFile>('board', { id: request.id }, signal)
      .then((file) => {
        if (signal.aborted) return
        if (file.id !== request.id || file.version !== request.version)
          throw Error(tr('Доска изменилась в другом окне'))
        receive({ request, file })
      })
      .catch((e) => {
        if (!signal.aborted) receive({ request, error: explain(e) })
      })
    return () => controller.abort()
  }, [request])
  // Keep the camera and the previous painting alive while the next version
  // loads. A different target or connection must lose both immediately.
  const current = result?.request.api === api && result.request.id === board?.id ? result : undefined
  return {
    file: current?.file,
    pending: current?.request !== request,
    error: current?.request === request ? current.error : undefined,
    retry: () => retry((n) => n + 1),
  }
}
