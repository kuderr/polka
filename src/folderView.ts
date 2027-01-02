import type { Folder, Item } from './model'
import { ordered, type Sort } from './shelf.ts'

export type FolderMode = 'direct' | 'recursive'
export type SearchScope = 'library' | 'inbox' | 'trash' | FolderMode
export const DEFAULT_FOLDER_MODE: FolderMode = 'recursive'

export const folderModeKey = (identity: string | undefined, id: number) =>
  identity && id > 0 ? 'polka.folderMode.' + identity + '.' + id : undefined

export const readFolderMode = (value: string | null): FolderMode =>
  value === 'direct' || value === 'recursive' ? value : DEFAULT_FOLDER_MODE

type ChildFolder = { folder: Folder; count: number }

export function folderContents(folders: Folder[], items: Item[], parent: number) {
  const children = new Map<number, Folder[]>()
  for (const f of folders) {
    const siblings = children.get(f.parent)
    if (siblings) siblings.push(f)
    else children.set(f.parent, [f])
  }
  // Associate every descendant with its first folder below the current one.
  // Iterating the tree also works for deeply nested or out-of-order imports.
  const childFolders: ChildFolder[] = []
  const branch = new Map<number, ChildFolder>()
  for (const folder of children.get(parent) ?? []) {
    if (folder.id === parent || branch.has(folder.id)) continue
    const child = { folder, count: 0 }
    childFolders.push(child)
    const pending = [folder]
    while (pending.length) {
      const { id } = pending.pop()!
      if (id === parent || branch.has(id)) continue
      branch.set(id, child)
      for (const next of children.get(id) ?? []) pending.push(next)
    }
  }
  const cards: Item[] = []
  const direct: Item[] = []
  for (const item of items) {
    if (item.trashed) continue
    if (item.folder === parent) direct.push(item)
    else {
      const child = branch.get(item.folder)
      if (!child) continue
      child.count++
    }
    cards.push(item)
  }
  return { cards, direct, childFolders }
}

export function folderView(
  contents: ReturnType<typeof folderContents> | undefined,
  mode: FolderMode,
  search: SearchScope | undefined,
  onBoard: boolean
) {
  const childFolders = contents?.childFolders ?? []
  const canGroupFolders = childFolders.length > 0 && !search && !onBoard
  const showFolders = canGroupFolders && mode === 'direct'
  const direct = showFolders || search === 'direct'
  const source = direct ? contents?.direct : !search || search === 'recursive' ? contents?.cards : undefined
  return { childFolders, canGroupFolders, showFolders, source }
}

// The server stores one order per scope and accepts at most 200,000 existing IDs.
const ORDER_LIMIT = 200_000

export function canOrderFolder(cards: Item[], saved?: number[]) {
  if (cards.length > ORDER_LIMIT) return false
  if (!saved || cards.length + saved.length <= ORDER_LIMIT) return true
  const ids = new Set(saved)
  for (const card of cards) ids.add(card.id)
  return ids.size <= ORDER_LIMIT
}

export function directFolderOrder(
  cards: Item[],
  library: Item[],
  next: number[],
  sort: Sort,
  saved?: number[]
) {
  // Preserve dormant slots for moved or trashed cards. Old orders may omit
  // recent additions or refer to cards that no longer exist.
  const existing = new Set(library.map((item) => item.id))
  const previous = saved?.filter((id) => existing.delete(id))
  const additions = cards.filter((item) => existing.has(item.id))
  const before = ordered(additions, previous ? 'recent' : sort).map((item) => item.id)
  if (previous) for (const id of previous) before.push(id)
  const visible = new Set(next)
  let at = 0
  const ids = before.map((id) => (visible.has(id) ? next[at++] : id))
  if (at !== next.length || ids.length > ORDER_LIMIT) return
  return { ids, undo: previous ?? before }
}
