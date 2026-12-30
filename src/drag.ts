const types = {
  items: 'application/x-polka-items',
  step: 'application/x-polka-step',
  board: 'application/x-polka-on-board',
} as const

type Kind = keyof typeof types
type Drag = { kind: Kind; ids: number[] }
let active: Drag | undefined
const drops = new WeakMap<DataTransfer, Drag>()

// Some WebKit hosts pass only standard text formats to drop, even in the same window.
// Keep the original IDs in memory for just this gesture. Never infer them from plain text.
export function beginDrag(data: DataTransfer, kind: Kind, ids: number[]) {
  data.setData(types[kind], ids.join(','))
  const drag = { kind, ids }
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
  for (const event of ['dragend', 'drop', 'dragstart', 'pointerdown', 'pagehide']) {
    window.addEventListener(event, end, { capture: true, signal: stop.signal })
  }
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
