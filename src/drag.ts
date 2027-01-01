import type { TreeSource } from './TreeMove'

const types = {
  items: 'application/x-polka-items',
  step: 'application/x-polka-step',
  board: 'application/x-polka-on-board',
  tree: 'application/x-polka-tree',
} as const

type Kind = keyof typeof types
type Drag = { kind: Kind; ids: number[]; source?: TreeSource }
let active: Drag | undefined
const drops = new WeakMap<DataTransfer, Drag>()

// Some WebKit hosts pass only standard text formats to drop, even in the same window.
// Keep the original IDs in memory for just this gesture. Never infer them from plain text.
export function beginDrag(
  { dataTransfer: data, currentTarget }: Pick<React.DragEvent, 'dataTransfer' | 'currentTarget'>,
  kind: Kind,
  ids: number[],
  source?: TreeSource
) {
  data.setData(types[kind], ids.join(','))
  const drag = { kind, ids, source }
  active = drag
  const stop = new AbortController()
  function end(e: Event) {
    if (e.type === 'drop') {
      const transfer = (e as DragEvent).dataTransfer
      if (transfer) drops.set(transfer, drag)
    }
    active = undefined
    stop.abort()
  }
  // A virtual row can leave the document before dragend. Its event then
  // never reaches the window, so listen on the original node as well.
  currentTarget.addEventListener('dragend', end, { signal: stop.signal })
  for (const event of ['dragend', 'drop', 'dragstart', 'pointerdown', 'pagehide']) {
    window.addEventListener(event, end, { capture: true, signal: stop.signal })
  }
  return stop.signal
}

// Only this window knows the editor and library generation at drag start.
// Neither a foreign MIME payload nor a dropped string authorizes a move.
export function treeSource(data: DataTransfer) {
  return (drops.get(data) ?? active)?.source
}

export function dragKind(data: DataTransfer): Kind | undefined {
  const local = drops.get(data) ?? active
  if (local) return local.kind
  return (Object.keys(types) as Kind[]).find((key) => data.types.includes(types[key]))
}

export function dragIds(data: DataTransfer, kind: Kind = 'items'): number[] {
  const local = drops.get(data) ?? active
  if (local) return local.kind === kind ? local.ids : []
  const raw = data.getData(types[kind])
  return /^\d+(,\d+)*$/.test(raw) ? raw.split(',').map(Number) : []
}

export function acceptsMaterials(data: DataTransfer) {
  const kind = dragKind(data)
  return kind
    ? kind === 'items'
    : data.types.some((t) => ['Files', 'text/uri-list', 'text/plain'].includes(t))
}
