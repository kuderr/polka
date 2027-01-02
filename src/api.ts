import { tr, translatedError } from './i18n.ts'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { GlobalId } from './shortcuts'
import type { BoardInfo, Destination, Item, Library, Outcome } from './model'
import { webURL } from './model'
import type { Candidate, Destination as FolderDestination, Receipt } from './folderImport/plan'
import { shareApi, shareError } from './share/api'
import { decodeCatalog, type CatalogResponse } from './catalogRows'
import type { Word } from './imageText/regions'

export const native = isTauri()
export const referenceMode = native && new URLSearchParams(location.search).has('reference')
export const quickMode = native && new URLSearchParams(location.search).has('capture')
type Connection = {
  base: string
  key: string
  root?: string
  files?: string
  launcher?: string
  tray?: boolean
  profile?: string
  imageText?: boolean
}
export type Api = ReturnType<typeof client>
export class AccessDenied extends Error {}
const keyName = 'polka.key.1'
export function readRemote(): Connection | null {
  if (!native) return null
  try {
    return JSON.parse(localStorage.getItem('polka.remote') || 'null')
  } catch {
    return null
  }
}
export function safeEndpoint(raw: string) {
  const u = new URL(raw)
  if (
    !webURL(raw) ||
    !(u.protocol === 'https:' || ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw new Error(tr('Для сервера укажи адрес HTTPS без пути'))
  return u.origin
}
export async function switchServer(conn: Connection | null) {
  if (native && !(await invoke<boolean>('can_switch', { resetReference: true })))
    throw Error(tr('Заверши быстрый ввод, затем смени библиотеку.'))
  if (native && conn) {
    await invoke('sync_folder', { action: 'pause', allowPull: false }).catch(() => {
      throw Error(tr('Заверши редактирование и быстрый ввод, затем повтори.'))
    })
  }
  if (conn) localStorage.setItem('polka.remote', JSON.stringify(conn))
  else localStorage.removeItem('polka.remote')
  localStorage.removeItem('polka.place')
  localStorage.removeItem('polka.quick')
  location.reload()
}
export async function connect() {
  if (native) {
    const remote = readRemote()
    return client(remote ? { ...remote, imageText: false } : await invoke<Connection>('bootstrap'))
  }
  const fragment = new URLSearchParams(location.hash.slice(1))
  const pass = fragment.get('pass')
  if (pass) {
    history.replaceState(null, '', location.pathname + location.search)
    const r = await fetch('/api/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pass }),
      cache: 'no-store',
      redirect: 'error',
    })
    if (!r.ok) throw Error(tr('Ссылка устарела. Открой сайт заново из настроек Polka.'))
    const { key } = await r.json()
    localStorage.setItem(keyName, key)
  }
  return client({ base: location.origin, key: localStorage.getItem(keyName) || '' })
}
export function login(key: string) {
  localStorage.setItem(keyName, key.trim())
  location.reload()
}
let writes = 0
// Pull only between edits. A generation check on the server covers writes
// racing with an incoming snapshot, including from other open windows.
export function canReplaceLibrary() {
  return (
    !quickMode &&
    !writes &&
    !document.querySelector(
      'body.item-dragging,.react-flow__node.dragging,.board-editor,.board-frame[data-unsaved],[role=dialog]:not(.preferences,.card-dialog.card-browsing),[role=alertdialog],[role=menu],input:focus:not(.board-find input),textarea:focus,[contenteditable=true]:focus'
    )
  )
}
export type LinkPreview = { title: string; description: string; image: string }
type MediaRange = { start: number; end: number; size: number }
export function client(conn: Connection, generation?: string) {
  return makeClient(conn, generation)
}

// Keep the catalog client read-only. Only a single, explicit gesture in an
// unlocked panel gets a writer, pinned to the board that was on screen.
type BoardWrite = Pick<BoardInfo, 'id' | 'scope' | 'version'> & { signal: AbortSignal }
export function referenceWriter(
  api: Api,
  generation: string,
  board: BoardWrite
): Pick<Api, 'rpc' | 'upload'> {
  if (!referenceMode || !generation || !board.id || !board.version) throw Error(tr('Материал недоступен'))
  const { rpc, upload } = makeClient(api.conn, generation, board)
  return { rpc, upload }
}
function makeClient(conn: Connection, generation?: string, edit?: BoardWrite) {
  let ranges = true
  function request(path: string, options?: RequestInit): Promise<Response>
  function request(path: string, options: RequestInit, read: 'blob' | MediaRange): Promise<Blob>
  async function request(path: string, options: RequestInit = {}, read?: 'blob' | MediaRange) {
    if (
      referenceMode &&
      !(
        path === '/api/rpc' ||
        (!options.method && path.startsWith('/api/media/')) ||
        (edit && options.method === 'POST' && path.startsWith('/api/file?'))
      )
    )
      throw Error(tr('Материал недоступен'))
    if (edit) options.signal = edit.signal
    const write = options.method === 'POST' && path !== '/api/rpc' && path !== '/api/link-preview'
    if (write) ++writes
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (options.signal?.aborted) cancel()
    options.signal?.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(
      () => controller.abort(),
      path === '/api/rpc' || path === '/api/link-preview' ? 25000 : 600000
    )
    try {
      const r = await fetch(conn.base + path, {
        ...options,
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + conn.key, ...options.headers },
      })
      if (!r.ok) {
        if (referenceMode && !controller.signal.aborted && (r.status === 401 || r.status === 403))
          window.dispatchEvent(new Event('polka-reference-denied'))
        if (r.status === 404 && path === '/api/folder-file')
          throw Error(tr('Обновите сервер Polka, чтобы добавлять папки'))
        if (r.status === 404 && path.startsWith('/api/share/'))
          throw Error(tr('Обновите сервер Polka, чтобы обмениваться материалами'))
        const j = await r.json().catch(() => ({}))
        if (j.code && path.startsWith('/api/share/')) throw Error(shareError(j))
        if (r.status === 401 || r.status === 403)
          throw new AccessDenied(j.error || tr('Ошибка сервера') + ' ' + r.status)
        throw Error(
          j.error || (r.status === 413 ? tr('Слишком большой файл') : tr('Ошибка сервера') + ' ' + r.status)
        )
      }
      if (typeof read === 'object') {
        // A previous server may ignore Range and send the whole attachment.
        // Reject it before reading the body and skip further range probes.
        if (r.status === 200) ranges = false
        const { start, end, size } = read
        if (
          r.status !== 206 ||
          r.headers.get('Content-Range') !== 'bytes ' + start + '-' + (end - 1) + '/' + size ||
          Number(r.headers.get('Content-Length')) !== end - start
        ) {
          void r.body?.cancel().catch(() => {})
          throw Error(tr('Материал недоступен'))
        }
      }
      // Keep cancellation connected through the response body. Switching
      // images can happen after headers arrive but before a large file does.
      return read ? await r.blob() : r
    } catch (e) {
      if (e instanceof TypeError || controller.signal.aborted)
        throw Error(tr('Не удалось связаться с Polka. Проверь подключение.'))
      throw e
    } finally {
      if (write) --writes
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
    }
  }
  const rpc = async <T = Outcome>(
    op: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal
  ): Promise<T> => {
    const write = ![
      'state',
      'navigation',
      'watch',
      'usages',
      'board',
      'boardBacklinks',
      'boardTimeline',
      'boardSnapshot',
      'boardCardText',
      'cardBody',
      'bodySearch',
      'filterMaterials',
      'openWeb',
    ].includes(op)
    if (
      referenceMode &&
      ('op' in args ||
        !(edit
          ? (op === 'saveBoard' || op === 'placeBoardCards') &&
            args.id === edit.id &&
            args.version === edit.version &&
            args.scope === edit.scope
          : ['state', 'watch', 'board', 'cardBody', 'bodySearch'].includes(op)))
    )
      throw Error(tr('Материал недоступен'))
    const body = JSON.stringify({
      op,
      ...args,
      ...(op === 'saveBoard' ? { board_format: 4 } : {}),
      generation:
        write ||
        [
          'board',
          'boardBacklinks',
          'boardTimeline',
          'boardSnapshot',
          'boardCardText',
          'usages',
          'cardBody',
          'bodySearch',
          'filterMaterials',
        ].includes(op)
          ? generation
          : undefined,
    })
    if (write) ++writes
    try {
      return await (
        await request('/api/rpc', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          // Let small order writes finish when closing a tab. Order payloads
          // contain numbers only, so their JSON length is the byte count.
          keepalive: op === 'arrange' && body.length < 60 * 1024,
          body,
        })
      ).json()
    } finally {
      if (write) --writes
    }
  }
  // A click can open the same long note from the shelf and an editor. Share
  // in-flight work only, scoped to this connection, generation and row.
  const inflight = new WeakMap<Item, { controller: AbortController; task: Promise<Item>; users: number }>()
  async function loadBody(item: Item, signal: AbortSignal): Promise<Item> {
    const fresh = await rpc<{ id: number; updated: number; body: string }>(
      'cardBody',
      { id: item.id, version: item.updated, trashed: !!item.trashed },
      signal
    )
    if (
      fresh.id !== item.id ||
      fresh.updated !== item.updated ||
      typeof fresh.body !== 'string' ||
      fresh.body.length <= item.body.length ||
      !fresh.body.startsWith(item.body) ||
      new TextEncoder().encode(fresh.body).byteLength !== item.bodyByteLength
    )
      throw Error(tr('Материал изменился в другом окне. Скопируйте текст и откройте его заново'))
    const full = { ...item, body: fresh.body }
    delete full.bodyPartial
    delete full.bodyByteLength
    return full
  }
  return {
    conn,
    rpc,
    recognizeImage:
      native && !quickMode && conn.root && conn.imageText && generation
        ? (id: number, original: string) => invoke<Word[]>('recognize_image', { generation, id, original })
        : undefined,
    share: shareApi(request, generation, native && !!conn.root),
    async fullItem(item: Item, signal?: AbortSignal): Promise<Item> {
      if (!item.bodyPartial) return item
      signal?.throwIfAborted()
      let job = inflight.get(item)
      if (!job) {
        const controller = new AbortController()
        const task = loadBody(item, controller.signal).finally(() => {
          if (inflight.get(item)?.task === task) inflight.delete(item)
        })
        job = { controller, task, users: 0 }
        inflight.set(item, job)
      }
      const shared = job
      shared.users++
      const release = () => {
        if (--shared.users === 0 && inflight.get(item) === shared) {
          inflight.delete(item)
          shared.controller.abort()
        }
      }
      signal?.addEventListener('abort', release, { once: true })
      try {
        const full = await shared.task
        signal?.throwIfAborted()
        return full
      } finally {
        signal?.removeEventListener('abort', release)
        if (!signal?.aborted) release()
      }
    },
    watch: (since: number, instance: string, signal: AbortSignal) =>
      rpc<{ rev: number; instance: string }>('watch', { since, instance }, signal),
    state: (since = 0, instance = '', signal?: AbortSignal) =>
      !quickMode && !since && !instance && !generation
        ? rpc<CatalogResponse>(
            'state',
            {
              since,
              instance,
              incremental: true,
              itemRows: 1,
              bodyPreview: 2,
            },
            signal
          ).then(decodeCatalog)
        : rpc<CatalogResponse>(
            quickMode ? 'navigation' : 'state',
            {
              since,
              instance,
              incremental: true,
              bodyPreview: 2,
            },
            signal
          ).then((view) => (view.items ? decodeCatalog(view) : (view as Library))),
    info: async (): Promise<{ clip: string; app: string; v: number }> =>
      (await request('/api/connection')).json(),
    async uploadFolderFile({ file, digest }: Candidate, destination: FolderDestination): Promise<Receipt> {
      const form = new FormData()
      form.append('metadata', JSON.stringify({ ...destination, generation, name: file.name, digest }))
      // Browser folder uploads can otherwise include a relative path in the filename.
      form.append('file', file, file.name)
      return (await request('/api/folder-file', { method: 'POST', body: form })).json()
    },
    async upload(file: File, d: Destination, cover = 0): Promise<Outcome> {
      if (
        referenceMode &&
        (!edit ||
          cover ||
          d.plan ||
          d.folder !== Math.max(0, edit.scope) ||
          d.tag_ids?.length ||
          d.tag_names?.length ||
          !/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type))
      )
        throw Error(tr('Материал недоступен'))
      if (!cover && (d.tag_ids?.length || d.tag_names?.length)) {
        const form = new FormData()
        form.append('metadata', JSON.stringify({ ...d, name: file.name, generation }))
        form.append('file', file)
        return (await request('/api/tagged-file', { method: 'POST', body: form })).json()
      }
      const q = new URLSearchParams({
        name: file.name,
        folder: String(d.folder),
        plan: String(d.plan),
        cover: String(cover),
        ...(generation ? { generation } : {}),
      })
      return (
        await request('/api/file?' + q, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        })
      ).json()
    },
    async linkPreview(url: string, fetch = false, signal?: AbortSignal): Promise<LinkPreview> {
      const r = await request('/api/link-preview', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, fetch }),
      })
      const data = await r.json()
      return {
        title: typeof data.title === 'string' ? data.title : '',
        description: typeof data.description === 'string' ? data.description : '',
        image:
          typeof data.image === 'string' && data.image.startsWith('data:image/jpeg;base64,')
            ? data.image
            : '',
      }
    },
    async media(hash: string, signal?: AbortSignal, tile = false) {
      if (!/^[a-f0-9]{64}$/.test(hash)) throw Error(tr('Нет файла'))
      return request('/api/media/' + hash + (tile ? '?tile=1' : ''), { signal }, 'blob')
    },
    async office(hash: string, id: number, signal: AbortSignal, poster = false) {
      if (!generation || !/^[a-f0-9]{64}$/.test(hash)) throw Error(tr('Нет файла'))
      const query = new URLSearchParams({ id: String(id), generation })
      if (poster) query.set('poster', 'true')
      return request('/api/media/' + hash + '/office?' + query, { signal }, 'blob')
    },
    async mediaRange(hash: string, range: MediaRange, signal: AbortSignal) {
      const { start, end, size } = range
      if (
        !ranges ||
        !/^[a-f0-9]{64}$/.test(hash) ||
        ![start, end, size].every(Number.isSafeInteger) ||
        start < 0 ||
        end <= start ||
        end > size
      )
        throw Error(tr('Нет файла'))
      return request(
        '/api/media/' + hash,
        { signal, headers: { Range: 'bytes=' + start + '-' + (end - 1) } },
        range
      )
    },
    async download(hash: string, name: string) {
      if (native && conn.root) return invoke<boolean>('export_local', { hash, name })
      return save(await this.media(hash), name)
    },
    async backup() {
      const name = 'Polka-' + new Date().toISOString().slice(0, 10) + '.zip'
      if (native && conn.root) return invoke<boolean>('export_local', { hash: '', name })
      const r = await request('/api/backup')
      return save(await r.blob(), name)
    },
    async restore(file: File) {
      return (
        await request('/api/restore', {
          method: 'POST',
          body: file,
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      ).json()
    },
    async webLink() {
      const { pass } = await rpc<{ pass: string }>('openWeb')
      return conn.base + '/#pass=' + pass
    },
  }
}
export async function save(blob: Blob, name: string) {
  if (native) {
    const header = btoa(Array.from(new TextEncoder().encode(name), (b) => String.fromCharCode(b)).join(''))
    return invoke<boolean>('download', await blob.arrayBuffer(), { headers: { 'x-name': header } })
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
  return true
}
export async function openLink(url: string) {
  if (!webURL(url)) throw Error(tr('Неверная ссылка'))
  if (native) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
  } else window.open(url, '_blank', 'noopener,noreferrer')
}
export async function copy(s: string) {
  if (native) await (await import('@tauri-apps/plugin-clipboard-manager')).writeText(s)
  else await navigator.clipboard.writeText(s)
}
export function explain(err: unknown) {
  return translatedError(err instanceof Error ? err.message : String(err))
}
type GlobalKeys = Record<GlobalId, string>
type Reservation = 'system' | 'occupied' | 'unchecked' | 'unavailable'
export class RegistrationError extends Error {
  readonly action: GlobalId
  readonly reason: Reservation
  constructor(action: GlobalId, reason: Reservation) {
    super(reason)
    this.action = action
    this.reason = reason
  }
}
let registered: GlobalKeys | undefined
const active = new Map<string, symbol>()
let registration = Promise.resolve()
export function registeredKey(id: GlobalId) {
  return registered?.[id] ?? ''
}
export function registerKeys(changes: Partial<GlobalKeys>, save?: () => void) {
  if (!native || quickMode || referenceMode) return Promise.resolve()
  // The main WebView owns both registrations. Reserve replacements before
  // releasing any working chord, even during startup or Reset all.
  const task = registration.then(async () => {
    const g = await import('@tauri-apps/plugin-global-shortcut')
    if (!registered) {
      await g.unregisterAll()
      registered = { quick: '', reference: '' }
    }
    const next = { ...registered, ...changes }
    if (next.quick && next.quick === next.reference) throw Error(tr('Сочетание уже используется'))
    const wanted = new Set(Object.values(next).filter(Boolean))
    async function add(key: string, owner: GlobalKeys) {
      const action = owner.reference === key ? 'reference' : 'quick'
      // macOS allows shared registrations. Check the actual chord, including
      // a replacement or a saved choice, before relying on the plugin.
      if (action === 'reference' && /Mac/.test(navigator.platform)) {
        const status = await invoke('reference_shortcut', { key }).catch(() => undefined)
        if (status === 'system' || status === 'occupied') throw new RegistrationError(action, status)
        if (status !== 'available') throw new RegistrationError(action, 'unchecked')
      }
      const token = Symbol()
      let pressed = false
      await g
        .register(key, (e) => {
          if (active.get(key) !== token) return
          const action =
            registered?.quick === key ? 'quick' : registered?.reference === key ? 'reference' : undefined
          if (!action) return
          if (e.state === 'Released') {
            pressed = false
            return
          }
          if (e.state !== 'Pressed' || (pressed && action === 'reference')) return
          pressed = true
          if (
            document.hasFocus() &&
            !window.dispatchEvent(new Event('polka-' + action + '-key', { cancelable: true }))
          )
            return
          void invoke(action)
        })
        .catch(() => {
          throw new RegistrationError(action, 'unavailable')
        })
      active.set(key, token)
    }
    async function remove(key: string) {
      await g.unregister(key)
      active.delete(key)
    }
    const previous = new Set(active.keys())
    try {
      for (const key of wanted) if (!active.has(key)) await add(key, next)
      for (const key of previous) if (!wanted.has(key)) await remove(key)
      // A settings write can fail after a successful OS registration.
      // Roll back the actual active keys, even after a startup conflict.
      save?.()
    } catch (error) {
      for (const key of active.keys()) if (!previous.has(key)) await remove(key).catch(() => {})
      // Another app can take a released key during rollback. Never show
      // that key as active or retry it while editing the other shortcut.
      for (const key of previous) {
        if (active.has(key)) continue
        try {
          await add(key, registered)
        } catch {
          if (registered.quick === key) registered.quick = ''
          if (registered.reference === key) registered.reference = ''
        }
      }
      throw error
    }
    registered = next
  })
  registration = task.catch(() => {})
  return task
}
export async function readClipboard(includeImage: boolean): Promise<string | File> {
  const { readImage, readText } = await import('@tauri-apps/plugin-clipboard-manager')
  const t = await readText().catch(() => '')
  if (t.trim() || !includeImage) return t
  const im = await readImage().catch(() => null)
  if (!im) return ''
  try {
    const { width, height } = await im.size()
    if (!width || !height || width * height > 16000000) return ''
    const pixels = await im.rgba(),
      canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return png
      ? new File([png], tr('Снимок') + ' ' + new Date().toISOString().replaceAll(':', '-') + '.png', {
          type: 'image/png',
        })
      : ''
  } finally {
    await im.close()
  }
}
export async function closeQuick() {
  if (native) await (await import('@tauri-apps/api/window')).getCurrentWindow().close()
}
