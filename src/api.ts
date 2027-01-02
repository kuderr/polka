import { tr, translatedError } from './i18n.ts'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Destination, Item, Library, Outcome } from './model'
import { webURL } from './model'
import { shareApi, shareError } from './share/api'
import { decodeCatalog, type CatalogResponse } from './catalogRows'
import type { Word } from './imageText/regions'

export const native = isTauri()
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
  if (native && !(await invoke<boolean>('can_switch')))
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
      'body.item-dragging,.react-flow__node.dragging,.board-editor,.board-frame[data-unsaved],[role=dialog]:not(.preferences),[role=alertdialog],[role=menu],input:focus:not(.board-find input),textarea:focus,[contenteditable=true]:focus'
    )
  )
}
export type LinkPreview = { title: string; description: string; image: string }
export function client(conn: Connection, generation?: string) {
  async function request(path: string, options: RequestInit = {}) {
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
        if (r.status === 404 && path.startsWith('/api/share/'))
          throw Error(tr('Обновите сервер Polka, чтобы обмениваться материалами'))
        const j = await r.json().catch(() => ({}))
        if (j.code && path.startsWith('/api/share/')) throw Error(shareError(j))
        throw Error(
          j.error || (r.status === 413 ? tr('Слишком большой файл') : tr('Ошибка сервера') + ' ' + r.status)
        )
      }
      return r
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
      'openWeb',
    ].includes(op)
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
    state: (since = 0, instance = '') =>
      !quickMode && !since && !instance && !generation
        ? rpc<CatalogResponse>('state', {
            since,
            instance,
            incremental: true,
            itemRows: 1,
            bodyPreview: 2,
          }).then(decodeCatalog)
        : rpc<CatalogResponse>(quickMode ? 'navigation' : 'state', {
            since,
            instance,
            incremental: true,
            bodyPreview: 2,
          }).then((view) => (view.items ? decodeCatalog(view) : (view as Library))),
    info: async (): Promise<{ clip: string; app: string; v: number }> =>
      (await request('/api/connection')).json(),
    async upload(file: File, d: Destination, cover = 0): Promise<Outcome> {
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
      const r = await request('/api/media/' + hash + (tile ? '?tile=1' : ''), { signal })
      if (signal?.aborted) throw new Error(tr('Прервано'))
      return r.blob()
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
let registered: string | undefined
let registration = Promise.resolve()
export function registerKey(key: string) {
  if (!native || quickMode) return Promise.resolve()
  // Serialize startup and edits. Keep the working shortcut until the
  // operating system accepts its replacement, including on a failed edit.
  const task = registration.then(async () => {
    const g = await import('@tauri-apps/plugin-global-shortcut')
    if (registered === undefined) {
      await g.unregisterAll()
      registered = ''
    }
    if (key === registered) return
    if (key)
      await g.register(key, (e) => {
        if (e.state !== 'Pressed' || registered !== key) return
        if (document.hasFocus() && !window.dispatchEvent(new Event('polka-quick-key', { cancelable: true })))
          return
        void invoke('quick')
      })
    try {
      if (registered) await g.unregister(registered)
    } catch (error) {
      if (key) await g.unregister(key).catch(() => {})
      throw error
    }
    registered = key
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
