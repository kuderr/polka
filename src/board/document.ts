import { tr, translatedError } from '../i18n.ts'
import type { Api } from '../api'
import type { BoardInfo } from '../model'
import { emptyScene, uid, type Scene } from './scene.ts'

export type BoardFile = BoardInfo & { scene: Scene }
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
    this.prefix = 'polka.draft.' + identity + '.' + file.scope + '.'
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
      const keys = Object.keys(localStorage).filter((k) => k.startsWith(this.prefix + this.file.id + '.'))
      for (const k of keys) {
        const draft = JSON.parse(localStorage.getItem(k) || 'null') as BoardFile
        if (
          !draft ||
          draft.scope !== this.file.scope ||
          draft.id !== this.file.id ||
          !Array.isArray(draft.scene?.nodes) ||
          !Array.isArray(draft.scene?.edges)
        )
          continue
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
          /другом окне|уже есть доска|удалённый материал/i.test(reason) ? 'conflict' : 'failed',
          translatedError(reason)
        )
        this.remember()
        return false
      }
    }
    this.emit('ready')
    return true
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
  async copy(name: string, existing: Set<number>) {
    if (this.writing) await this.writing
    const missing = new Set(
      this.file.scene.nodes.filter((n) => n.kind === 'card' && !existing.has(n.item!)).map((n) => n.id)
    )
    const { nodes, edges } = this.file.scene
    const scene = missing.size
      ? {
          nodes: nodes.filter((n) => !missing.has(n.id)),
          edges: edges.filter((w) => !missing.has(w.from) && !missing.has(w.to)),
        }
      : this.file.scene
    const result = await this.api.rpc<Stamp>('saveBoard', { scope: this.file.scope, scene, name })
    this.discard()
    return { ...result, scope: this.file.scope, name, scene }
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
