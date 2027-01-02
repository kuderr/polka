import { tr, translatedError } from '../i18n.ts'
import type { Api } from '../api'
import { chain, type BoardInfo, type Item, type Library } from '../model.ts'
import { emptyScene, uid, type Block, type Scene } from './scene.ts'

export type BoardFile = BoardInfo & { scene: Scene }
const draftPrefix = (generation: string, scope: number) => 'polka.draft.' + generation + '.' + scope + '.'

// Search can unmount the editor while its last save is still pending. Leave
// unsaved copies to the editor which owns its recovery and conflict UI.
function* savedDrafts(prefix: string, file: BoardInfo) {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix + file.id + '.')) continue
    try {
      const draft = JSON.parse(localStorage.getItem(key) || 'null') as BoardFile
      if (
        draft?.scope === file.scope &&
        draft.id === file.id &&
        Array.isArray(draft.scene?.nodes) &&
        Array.isArray(draft.scene?.edges)
      )
        yield { key, draft }
    } catch {
      // Ignore malformed drafts and keep looking for a valid one.
    }
  }
}

export function hasBoardDraft(generation: string, board: BoardInfo) {
  return !!savedDrafts(draftPrefix(generation, board.scope), board).next().value
}
type Stamp = Pick<BoardInfo, 'id' | 'version'>
export type Phase = 'ready' | 'pending' | 'saving' | 'failed' | 'conflict'
export type SaveState = { phase: Phase; reason: string; id: number; version: number; name: string }
export function freshBoard(scope: number, name = tr('Доска')): BoardFile {
  return { id: 0, version: 0, scope, name, scene: emptyScene() }
}
export const uniqueName = (base: string, boards: BoardInfo[]) => {
  const names = new Set(boards.map((b) => b.name))
  if (!names.has(base)) return base
  for (let i = 2; ; i++) {
    const name = base.slice(0, 84) + ' ' + i
    if (!names.has(name)) return name
  }
}
function sameSource(before: Item, after: Item) {
  if (
    !before.created ||
    before.id !== after.id ||
    before.kind !== after.kind ||
    before.created !== after.created
  )
    return false
  if (before.kind === 'link') return !!before.url && before.url === after.url
  if (before.kind === 'note')
    return (
      !before.bodyPartial &&
      !after.bodyPartial &&
      before.body === after.body &&
      (!!before.body || before.title === after.title)
    )
  return !!before.attachment && before.attachment === after.attachment
}

export type CopyWarning = {
  key: string
  cards: boolean
  moved: boolean
  references: boolean
  purged: boolean
}
// An explicit copy may cross a folder snapshot, never a library boundary.
// The same row number on another branch can refer to an unrelated card.
export function prepareBoardRecovery(file: BoardFile, before: Library, after: Library) {
  if (
    !before.identity ||
    before.identity !== after.identity ||
    after.delta ||
    (before.generation !== after.generation && !after.generation)
  )
    throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
  const sameGeneration = before.generation === after.generation
  if (sameGeneration && !after.tags) return
  const generation = after.generation ?? before.identity
  let scope = file.scope
  if (!sameGeneration && scope > 0) {
    const old = chain(before.folders, scope)
    const next = chain(after.folders, scope)
    if (
      !old.length ||
      old.length !== next.length ||
      old.some((f, i) => f.id !== next[i].id || f.name !== next[i].name)
    )
      scope = 0
  }
  const previous = new Map(sameGeneration ? [] : before.items.map((item) => [item.id, item]))
  const current = new Map(sameGeneration ? [] : after.items.map((item) => [item.id, item]))
  const converted: string[] = []
  // There is no stable cross-snapshot board fingerprint. Keep an annotation,
  // never turn a reused board or node ID into a link to unrelated content.
  const titles = new Map(sameGeneration ? [] : before.boards?.map((b) => [b.id, b.name]))
  const tags = new Map(sameGeneration ? [] : before.tags?.map((t) => [t.id, t.name]))
  const targets = new Set([...(after.boards ?? []), ...(after.trashedBoards ?? [])].map((b) => b.id))
  const known = new Set(
    after.tags?.filter((t) => sameGeneration || (!t.trashed && tags.get(t.id) === t.name)).map((t) => t.id)
  )
  const dropped = new Set<number>()
  function keep(id: number) {
    if (known.has(id)) return true
    dropped.add(id)
    return false
  }
  function filterTags<T extends { tagIds?: number[] }>(object: T): T {
    if (!object.tagIds) return object
    const tagIds = object.tagIds.filter(keep)
    if (tagIds.length === object.tagIds.length) return object
    const copy = { ...object }
    if (tagIds.length) copy.tagIds = tagIds
    else delete copy.tagIds
    return copy
  }
  const detached: string[] = []
  const nodes = file.scene.nodes.map((block): Block => {
    const node = filterTags(block)
    if (node.link && (!sameGeneration || !targets.has(node.link.board))) {
      const { link, ...note } = node
      detached.push(node.id)
      // On an old draft a purged board must not leave its title behind.
      if (sameGeneration) return note
      return { ...note, text: note.text || titles.get(link.board) || tr('Доска не найдена') }
    }
    if (sameGeneration || node.kind !== 'card') return node
    const { item, done: _done, ...rest } = node
    const original = previous.get(item!)
    const now = current.get(item!)
    if (original && now && sameSource(original, now)) return node
    converted.push(node.id)
    return { ...rest, kind: 'note', text: original?.title || tr('Материал недоступен'), tone: 'paper' }
  })
  const scene: Scene = { nodes, edges: file.scene.edges.map(filterTags) }
  const pins = file.scene.pins?.filter((p) => keep(p.tag))
  if (pins?.length) scene.pins = pins
  const moved = scope !== file.scope
  const cards = converted.length > 0
  const references = !!(dropped.size || detached.length)
  if (sameGeneration && !references) return
  const warning =
    cards || moved || references
      ? {
          key: JSON.stringify([generation, scope, converted, detached, [...dropped]]),
          cards,
          moved,
          references,
          purged: sameGeneration,
        }
      : undefined
  return { generation, scope, source: file.scene, scene, warning, sameGeneration }
}
function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
function sameContent(a: Scene, b: Scene) {
  // Optional fields have explicit defaults after the server round trip.
  const norm = (s: Scene) =>
    JSON.stringify(s, (_key, v) =>
      v === false || v === '' || v === 0 || (Array.isArray(v) && !v.length) ? undefined : v
    )
  const canonical = (s: Scene) => JSON.parse(norm(s))
  const eq = (x: Record<string, unknown>, y: Record<string, unknown>): boolean => {
    if (x === y) return true
    if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false
    const keys = Object.keys(x)
    return (
      keys.length === Object.keys(y).length &&
      keys.every((k) => eq(x[k] as Record<string, unknown>, y[k] as Record<string, unknown>))
    )
  }
  return eq(canonical(a), canonical(b))
}
// Only one write in flight. A newer scene replaces the waiting snapshot and uses
// the version returned by the preceding write, including the first auto-create.
export class BoardDocument {
  readonly key = uid()
  file: BoardFile
  private api: Api
  private prefix: string
  private draftKey = ''
  private timer?: ReturnType<typeof setTimeout>
  private writing?: Promise<boolean>
  private pending = false
  private state: SaveState
  private listeners = new Set<() => void>()
  private changed: (file: BoardFile) => void
  constructor(api: Api, identity: string, file: BoardFile, onSaved: (file: BoardFile) => void) {
    this.file = file
    this.prefix = draftPrefix(identity, file.scope)
    this.api = api
    this.changed = onSaved
    this.state = { phase: 'ready', id: file.id, name: file.name, version: file.version, reason: '' }
  }
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  getSnapshot = () => this.state
  get dirty() {
    return this.pending || !!this.writing
  }
  private emit(phase: Phase, reason = '') {
    const { id, name, version } = this.file
    if (
      this.state.phase === phase &&
      this.state.reason === reason &&
      this.state.version === version &&
      this.state.name === name
    )
      return
    this.state = { phase, id, name, version, reason }
    this.listeners.forEach((cb) => cb())
  }
  private clearDraft() {
    if (!this.draftKey) return
    try {
      localStorage.removeItem(this.draftKey)
    } catch {
      /* storage can be disabled */
    }
    this.draftKey = ''
  }
  remember() {
    if (!this.dirty) return
    try {
      this.draftKey ||= this.prefix + this.file.id + '.' + this.key
      localStorage.setItem(this.draftKey, JSON.stringify(this.file))
    } catch {
      /* The live in-memory scene is retained even when a browser quota is exhausted. */
    }
  }
  recover() {
    try {
      for (const { key: k, draft } of savedDrafts(this.prefix, this.file)) {
        if (sameContent(draft.scene, this.file.scene)) {
          localStorage.removeItem(k)
          continue
        }
        this.draftKey = k
        const conflict = this.file.version !== draft.version
        this.file = draft
        this.pending = true
        if (conflict) this.emit('conflict', tr('Есть несохранённая версия. В библиотеке доску уже изменили.'))
        else this.edit(draft.scene)
        return true
      }
    } catch {
      /* Malformed drafts never replace the server copy. */
    }
    return false
  }
  edit(scene: Scene) {
    this.file = { ...this.file, scene }
    this.pending = true
    clearTimeout(this.timer)
    if (this.state.phase === 'conflict') {
      this.remember()
      return
    }
    if (!this.writing) this.emit('pending')
    this.timer = setTimeout(() => void this.flush(), 220)
  }
  flush(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.writing) return this.writing
    if (!this.pending) return Promise.resolve(true)
    if (this.state.phase === 'conflict') return Promise.resolve(false)
    this.writing = this.drain().finally(() => {
      this.writing = undefined
    })
    return this.writing
  }
  private async drain() {
    while (this.pending) {
      const saving = this.file
      this.pending = false
      this.emit('saving')
      try {
        const result = await this.api.rpc<Stamp>('saveBoard', saving)
        this.file = { ...this.file, id: result.id, version: result.version }
        this.clearDraft()
        this.changed(this.file)
      } catch (err) {
        this.pending = true
        const reason = message(err)
        this.emit(
          /другом окне|уже есть доска|удалённый материал|библиотека изменилась/i.test(reason)
            ? 'conflict'
            : 'failed',
          translatedError(reason)
        )
        this.remember()
        return false
      }
    }
    this.emit('ready')
    return true
  }
  // Naming a checkpoint only advances the version. Keep local undo,
  // the active Focus view and camera intact across this version barrier.
  acceptCheckpoint(before: number, version: number) {
    if (this.dirty || this.file.version !== before || version <= before) return
    this.file = { ...this.file, version }
    this.emit('ready')
  }
  async rename(name: string) {
    if (!(await this.flush())) return false
    const { id, version } = this.file
    if (id === 0) {
      this.file = { ...this.file, name }
      this.edit(this.file.scene)
      return this.flush()
    }
    const result = await this.api.rpc<Stamp>('renameBoard', { id, version, name })
    this.file = { ...this.file, name, version: result.version }
    this.changed(this.file)
    this.emit('ready')
    return true
  }
  async copy(
    name: string,
    existing: Set<number>,
    recovery?: { api: Api; scope: number; source: Scene; scene: Scene; sameGeneration?: boolean }
  ) {
    if (this.writing) await this.writing
    const source = this.file.scene
    if (recovery && source !== recovery.source) throw Error(tr('Подборка изменилась. Обновите полку'))
    const scope = recovery?.scope ?? this.file.scope
    let scene = recovery?.scene ?? source
    const sameGeneration = !recovery || recovery.sameGeneration
    if (sameGeneration) {
      const { nodes, edges } = scene
      const missing = new Set(
        nodes.filter((n) => n.kind === 'card' && !existing.has(n.item!)).map((n) => n.id)
      )
      if (missing.size)
        scene = {
          ...scene,
          nodes: nodes.filter((n) => !missing.has(n.id)),
          edges: edges.filter((w) => !missing.has(w.from) && !missing.has(w.to)),
        }
    }
    // Keep the original API bound to its generation. Only a new record can
    // use the current one. A rejected write leaves the local draft intact.
    // The server can retain an existing unresolved anchor or hidden tag
    // on a copy only when the old board and binding still match.
    const result = await (recovery?.api ?? this.api).rpc<Stamp>('saveBoard', {
      scope,
      scene,
      name,
      ...(sameGeneration && this.file.id ? { source_board: this.file.id } : {}),
    })
    if (this.file.scene === source) {
      this.discard()
      this.emit('ready')
    }
    return { ...result, scope, name, scene }
  }
  discard() {
    clearTimeout(this.timer)
    this.pending = false
    this.clearDraft()
  }
  leave() {
    if (this.dirty) {
      this.remember()
      void this.flush()
    }
  }
}
