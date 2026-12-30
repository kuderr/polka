import { alias, type BoardInfo, type Folder } from './model.ts'

export function favoriteBoardIds(raw: string | null, valid: Set<number>) {
  try {
    const ids: unknown = JSON.parse(raw || '[]')
    if (Array.isArray(ids)) return new Set<number>(ids.filter((id) => valid.has(id)))
  } catch {
    // A broken local preference must never block access to the board.
  }
  return new Set<number>()
}

export function boardCatalog(
  boards: BoardInfo[],
  folders: Folder[],
  everywhere: string,
  inbox: string,
  locale: string
) {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const paths = new Map<number, string>([
    [-1, inbox],
    [0, everywhere],
  ])
  function path(scope: number) {
    const known = paths.get(scope)
    if (known !== undefined) return known
    let current = scope
    const names: string[] = []
    const seen = new Set<number>()
    while (current && !seen.has(current)) {
      seen.add(current)
      const folder = byId.get(current)
      if (!folder) break
      names.push(folder.name)
      current = folder.parent
    }
    const value = names.reverse().join(' › ')
    paths.set(scope, value)
    return value
  }
  const order = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
  return boards
    .map((board) => {
      const parent = path(board.scope)
      return { board, parent, terms: alias(board.name + ' ' + parent) }
    })
    .sort(
      (a, b) =>
        order.compare(a.board.name, b.board.name) ||
        order.compare(a.parent, b.parent) ||
        a.board.id - b.board.id
    )
}

export type BoardEntry = ReturnType<typeof boardCatalog>[number]
export function boardGroups(entries: BoardEntry[], stars: Set<number>, query: string, scope: number) {
  const words = alias(query.trim()).split(/\s+/).filter(Boolean)
  const favorites: BoardEntry[] = []
  const local: BoardEntry[] = []
  const others: BoardEntry[] = []
  for (const entry of entries) {
    if (!words.every((word) => entry.terms.includes(word))) continue
    const group = stars.has(entry.board.id) ? favorites : entry.board.scope === scope ? local : others
    group.push(entry)
  }
  return { favorites, local, others }
}
