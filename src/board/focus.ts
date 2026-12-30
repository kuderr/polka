import type { Scene } from './scene.ts'

export type FocusDepth = 'selection' | 'near' | 'all'

export function focusArea(scene: Scene, selection: Iterable<string>, depth: FocusDepth) {
  const roots = new Set<string>()
  const nodes = new Set<string>()
  const edges = new Set<string>()
  const area = { nodes, edges, roots }
  const selected = new Set(selection)
  selected.delete('')
  if (!selected.size) return area

  const neighbors = new Map<string, string[]>()
  for (const { id } of scene.nodes) {
    if (!id) continue
    neighbors.set(id, [])
    if (selected.has(id)) roots.add(id)
  }
  for (const { id, from, to } of scene.edges) {
    const a = neighbors.get(from),
      b = neighbors.get(to)
    if (!a || !b) continue
    if (selected.has(id)) {
      roots.add(from)
      roots.add(to)
    }
    if (depth !== 'selection') {
      a.push(to)
      b.push(from)
    }
  }
  if (!roots.size) return area
  for (const id of roots) nodes.add(id)
  if (depth !== 'selection') {
    // A Set iterator visits newly added nodes once. For one hop, iterate the
    // fixed roots instead so later edges cannot accidentally extend the search.
    for (const id of depth === 'near' ? roots : nodes) for (const next of neighbors.get(id)!) nodes.add(next)
  }
  // Keep cross-links between visible nodes, including links outside the search tree.
  for (const { id, from, to } of scene.edges) if (nodes.has(from) && nodes.has(to)) edges.add(id)
  return area
}

export function markDone(scene: Scene, ids: ReadonlySet<string>, done: boolean): Scene {
  if (!ids.size) return scene
  let nodes: Scene['nodes'] | undefined
  for (const [index, node] of scene.nodes.entries()) {
    if (node.kind !== 'card' || !ids.has(node.id) || !!node.done === done) continue
    nodes ??= scene.nodes.slice()
    const changed = { ...node }
    if (done) changed.done = true
    else delete changed.done
    nodes[index] = changed
  }
  return nodes ? { ...scene, nodes } : scene
}
