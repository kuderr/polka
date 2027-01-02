import { cardDocument } from '../cardDocument'
import { tr } from '../i18n'
import { markdown } from '../markdown'
import { containsSecret, type Item, type Library } from '../model'
import type { ShareTarget } from './actions'
import type { Pack, Preview } from './api'
import { part, type Scope } from './board'

export type ExportTarget = Exclude<ShareTarget, { source: 'import' }>
export type Format = 'polka' | 'markdown' | 'links' | 'png'
export type Linked = { id: number; version: number; name: string }
export type Options = {
  scope: Scope
  format: Format
  notes: boolean
  progress: boolean
  linked: Linked[]
}
export type Output =
  | { kind: 'archive'; pack: Pack; data: Preview; blocked: boolean; sensitive: boolean }
  | { kind: 'image'; blob: Blob; sensitive: boolean }
  | { kind: 'text'; text: string }

export function filename(title: string, format: Format) {
  const name = cardDocument({ title, body: '', url: '', id: 1 }, []).name.slice(0, -3)
  return name + (format === 'markdown' ? '.zip' : format === 'png' ? '.png' : '.polka')
}

export function initial(target: ExportTarget): Options {
  const board = target.source === 'board' && target
  return {
    scope: board && board.fromSelection ? 'selection' : board && board.visible ? 'visible' : 'all',
    format: 'polka',
    notes: false,
    progress: false,
    linked: [],
  }
}

function* contents(data: Preview) {
  yield data.name
  for (const card of data.cards) {
    yield card.title
    yield card.body
    yield card.url
    yield card.filename
  }
  for (const board of data.boards) {
    yield board.name
    for (const node of board.scene.nodes) if (node.text) yield node.text
    for (const edge of board.scene.edges) if (edge.text) yield edge.text
  }
}

function privacy(values: Iterable<string>, key: string) {
  let sensitive = false
  for (const value of values) {
    if (!value) continue
    if (key && value.includes(key)) return { blocked: true, sensitive: true }
    if (!sensitive && containsSecret(value)) sensitive = true
  }
  return { blocked: false, sensitive }
}

export async function makeOutput(
  target: ExportTarget,
  lib: Library,
  options: Options,
  signal: AbortSignal
): Promise<Output> {
  const { api } = target
  const { format, notes, progress, scope, linked } = options
  if (target.source === 'cards' && format === 'links') {
    const ids = new Set(target.ids)
    const byId = new Map(
      lib.items.filter((item) => ids.has(item.id) && !item.trashed).map((item) => [item.id, item])
    )
    if (ids.size !== byId.size) throw Error(tr('Материал недоступен'))
    const text = markdown(target.ids.map((id) => byId.get(id)!))
    if (api.conn.key && text.includes(api.conn.key))
      throw Error(tr('Удали ключ подключения из текста перед сохранением.'))
    return { kind: 'text', text }
  }
  if (target.source === 'board' && format === 'png') {
    const { file, frame } = target
    const scene = scope === 'all' ? file.scene : target[scope]!
    const ids = new Set(scene.nodes.map((node) => node.item))
    const items: Item[] = []
    const values = [file.name]
    for (const item of lib.items) {
      if (!ids.has(item.id) || item.trashed) continue
      // The regular PNG renderer can use body and description as a caption.
      // Share has its own privacy defaults, including for annotated images.
      const body = item.kind === 'note' || notes ? item.body : ''
      items.push({ ...item, body, description: '' })
      values.push(item.title, item.url, item.filename, body)
    }
    for (const edge of scene.edges) if (edge.text) values.push(edge.text)
    const boards = new Map(lib.boards?.map((b) => [b.id, b.name]))
    for (const node of scene.nodes) {
      if (node.text) values.push(node.text)
      if (node.link) values.push(boards.get(node.link.board) ?? '')
    }
    const { blocked, sensitive } = privacy(values, api.conn.key)
    if (blocked) throw Error(tr('Удали ключ подключения из текста перед сохранением.'))
    const { pictureBlob } = await import('../board/picture')
    signal.throwIfAborted()
    const blob = await pictureBlob(
      { ...file, scene },
      items,
      api,
      frame,
      undefined,
      lib.boards,
      signal,
      progress
    )
    return { kind: 'image', blob, sensitive }
  }
  const title =
    target.source === 'cards'
      ? target.ids.length === 1
        ? lib.items.find((card) => card.id === target.ids[0])?.title
        : tr('Подборка')
      : undefined
  const pack: Pack = {
    name: title ? Array.from(title).slice(0, 90).join('').trim() : undefined,
    format: format === 'markdown' ? 'markdown' : 'polka',
    includeNotes: notes,
    includeProgress: progress,
    ...(target.source === 'cards'
      ? { ids: target.ids }
      : { boards: [part(target, scope), ...linked.map(({ id, version }) => ({ id, version }))] }),
  }
  const data = await api.share.preview(pack, signal)
  signal.throwIfAborted()
  return { kind: 'archive', pack, data, ...privacy(contents(data), api.conn.key) }
}
