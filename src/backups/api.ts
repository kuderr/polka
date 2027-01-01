import { invoke } from '@tauri-apps/api/core'
import { native, quickMode, readRemote } from '../api'

export type Days = 1 | 7 | 30 | 90
export type Schedule = {
  frequency: '6h' | 'daily' | 'weekly' | 'manual'
  days: Days
  // Only a native picker can grant a destination. Never send a path back to Rust.
  pending?: string
}
export type Snapshot = {
  id: string
  createdAt: number
  kind: 'manual' | 'scheduled' | 'before_restore'
  protected: boolean
  items: number
  boards: number
  bytes: number
}
export type Space = {
  current: number
  shared: number
  protected: number
  free: number | null
  low: number
  high: number
  peak: number
  shortfall: number
  suggestedDays: Days | null
  approximate: boolean
}
export type Status = Schedule & {
  state: 'off' | 'ready' | 'offline' | 'full' | 'damaged' | 'io'
  path: string | null
  isDefault: boolean
  defaultAvailable: boolean
  defaultPath: string | null
  canDelete: boolean
  verifiedAt: number | null
  changedAt: number | null
  nextAt: number | null
  copies: Snapshot[]
  space: Space | null
  upgrades: { name: string; version: string; bytes: number; created: number; path: string }[]
}
export type Row = {
  kind: 'card' | 'board'
  id: number
  title: string
  trashed: boolean
  detail: string
  status: 'same' | 'changed' | 'missing'
  asNote?: boolean
  nodes?: number
  edges?: number
}
export type Detail = { title: string; body: string; url?: string; filename?: string }
export type Preview = {
  revision: string
  syncActive: boolean
  structureChanged: boolean
  items: number
  boards: number
  added: number
  removed: number
  changed: number
  boardAdded: number
  boardRemoved: number
  boardChanged: number
  total: number
  rows: Row[]
}
export type Source = { id: string; path: string; copies: Snapshot[]; own: boolean }
export type Picked = Status & { sources: Source[] }
export type DeletePlan = { token: string; ids: string[]; bytes: number; protected: number; last: boolean }

function request<T>(action: string, options?: object, id?: string) {
  if (!native || quickMode || readRemote()) return Promise.reject('unavailable')
  return invoke<T>('snapshots', { action, options, id })
}

// The native store has a single reader/writer lease. A superseded search or
// scheduled backup can still own it briefly. Retry only reads that are current.
async function read<T>(action: string, signal?: AbortSignal, options?: object, id?: string): Promise<T> {
  const maxDelay = action === 'status' || action === 'list' ? 3200 : 1600
  for (let delay = 100; ; delay *= 2) {
    signal?.throwIfAborted()
    try {
      return await request<T>(action, options, id)
    } catch (e) {
      if (e !== 'busy' || delay > maxDelay) throw e
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}

export const snapshots = {
  status: (signal?: AbortSignal) => read<Status>('status', signal),
  choose: (options: Schedule) => request<Picked | null>('choose', options),
  default: (options: Schedule) => request<Picked>('default', options),
  estimate: (options: Schedule, signal: AbortSignal) => read<Status>('estimate', signal, options),
  configure: (options: Schedule) => request<Status>('configure', options),
  create: () => request<Status>('create'),
  list: () => read<Status>('list'),
  planDelete: (ids: string[]) => request<DeletePlan>('planDelete', { ids }),
  delete: (plan: DeletePlan, protectedConfirmed: boolean, lastConfirmed: boolean) =>
    request<Status>('delete', {
      ids: plan.ids,
      token: plan.token,
      confirm: true,
      ...(protectedConfirmed && { confirmProtected: true }),
      ...(lastConfirmed && { confirmLast: true }),
    }),
  preview: (
    id: string,
    options: { query: string; kind?: Row['kind']; offset: number },
    signal: AbortSignal
  ) => read<Preview>('preview', signal, options, id),
  detail: (id: string, row: Row, signal: AbortSignal) =>
    read<{ revision: string; detail: Detail }>(
      'preview',
      signal,
      { focus: { kind: row.kind, id: row.id } },
      id
    ),
  restore: (id: string, revision: string, row?: Row) =>
    request<{ kind: Row['kind'] | 'library'; id: number; checkpoint?: string }>(
      'restore',
      { revision, kind: row?.kind ?? 'library', ...(row && { id: row.id }), confirm: true },
      id
    ),
}
