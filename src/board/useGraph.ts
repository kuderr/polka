import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { NodeChangeset, EdgeChangeset } from '@xyflow/react'
import type { BoardDocument } from './document'
import { watchLanguage } from '../i18n.ts'
import { edgeLabel, fromScene, nodeLabel, pack, type Graph, type CardNode, type LinkEdge } from './Flow'
import {
  duplicate,
  recolor,
  sceneLimit,
  without,
  type Block,
  type Scene,
  type Tone,
  type Wire,
} from './scene'

export function useGraph(doc: BoardDocument) {
  const [graph, render] = useState(() => fromScene(doc.file.scene))
  const current = useRef(graph)
  const past = useRef<Scene[]>([]),
    future = useRef<Scene[]>([])
  const [editing, edit] = useState('')
  const writing = useRef('')
  const [version, advance] = useState(0)
  const selection = () =>
    new Set([...current.current.nodes, ...current.current.edges].filter((n) => n.selected).map((n) => n.id))
  const draw = useCallback((g: Graph) => {
    current.current = g
    render(g)
  }, [])
  // Refresh only the display labels. Keep selection, in-progress edits and history intact.
  useEffect(
    () =>
      watchLanguage(() => {
        const { nodes, edges } = current.current
        draw({
          nodes: nodes.map((n) => ({ ...n, ariaLabel: nodeLabel(n.data.block) })),
          edges: edges.map((e) => ({ ...e, ariaLabel: edgeLabel(e.data?.wire) })),
        })
      }),
    [draw]
  )
  const commit = useCallback(
    (scene: Scene, keep?: Set<string>, merge = false) => {
      const previous = doc.file.scene
      const err = sceneLimit(scene)
      if (err) {
        toast.error(err)
        draw(fromScene(previous))
        return false
      }
      if (!merge) {
        past.current.push(previous)
        if (past.current.length > 65) past.current.shift()
      }
      future.current = []
      if (keep) draw(fromScene(scene, keep))
      doc.edit(scene)
      advance((n) => n + 1)
      return true
    },
    [doc, draw]
  )
  const onNodesChange = useCallback(
    (changes: NodeChangeset<CardNode>) => {
      const nodes = changes.applyTo(current.current.nodes)
      const next = { ...current.current, nodes }
      draw(next)
      const all = changes.toArray()
      if (
        all.some(
          (c) =>
            (c.type === 'position' && !c.dragging && c.position) ||
            (c.type === 'dimensions' && c.resizing === false)
        )
      )
        commit(pack(next))
    },
    [commit, draw]
  )
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<LinkEdge>) => {
      draw({ ...current.current, edges: changes.applyTo(current.current.edges) })
    },
    [draw]
  )
  const finish = useCallback(() => {
    edit('')
    writing.current = ''
  }, [])
  const write = useCallback(
    (id: string, text: string) => {
      const graph = current.current
      const index = graph.nodes.findIndex((n) => n.id === id)
      if (index < 0) return
      const nodes = graph.nodes.slice(),
        node = nodes[index]
      const b = node.data.block
      let h = b.h
      if (b.kind === 'note' || b.kind === 'text') {
        const width = Math.max(1, Math.floor((node.width || b.w) / (b.kind === 'note' ? 9 : 12)))
        const lines = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0)
        h = Math.min(3000, Math.max(node.height || b.h, lines * (b.kind === 'note' ? 23 : 30) + 34))
      }
      const block = { ...b, text, h }
      nodes[index] = { ...node, height: h, data: { block }, ariaLabel: nodeLabel(block) }
      const next = { ...graph, nodes }
      draw(next)
      commit(pack(next), undefined, writing.current === id)
      writing.current = id
    },
    [commit, draw]
  )
  function history(redo = false) {
    finish()
    const source = redo ? future : past,
      target = redo ? past : future
    const scene = source.current.pop()
    if (!scene) return
    target.current.push(doc.file.scene)
    draw(fromScene(scene))
    doc.edit(scene)
    advance((n) => n + 1)
  }
  function select(ids: Set<string>) {
    const toggle = <T extends { id: string; selected?: boolean }>(n: T) =>
      !!n.selected === ids.has(n.id) ? n : { ...n, selected: ids.has(n.id) }
    draw({ nodes: current.current.nodes.map(toggle), edges: current.current.edges.map(toggle) })
  }
  function remove(ids = selection()) {
    if (!ids.size) return
    finish()
    commit(without(pack(current.current), ids), new Set())
  }
  function add(blocks: Block[], type = false) {
    if (!blocks.length) return
    const scene = pack(current.current)
    if (commit({ ...scene, nodes: scene.nodes.concat(blocks) }, new Set(blocks.map((b) => b.id))) && type) {
      writing.current = blocks[0].id
      edit(blocks[0].id)
    }
  }
  // Cards are unique on a board. Never duplicate just part of a mixed selection.
  function canDuplicate(nodes = current.current.nodes.filter((n) => n.selected)) {
    return nodes.length > 0 && nodes.every((n) => n.data.block.kind !== 'card')
  }
  function clone() {
    if (!canDuplicate()) return
    const { scene, created } = duplicate(pack(current.current), selection())
    if (created.size) commit(scene, created)
  }
  function paint(tone: Tone) {
    const ids = selection()
    commit(recolor(pack(current.current), ids, tone), ids)
  }
  function update(block: Partial<Block>, wire: Partial<Wire>) {
    const ids = selection(),
      scene = pack(current.current)
    commit(
      {
        nodes: scene.nodes.map((n) => (ids.has(n.id) ? { ...n, ...block } : n)),
        edges: scene.edges.map((w) => (ids.has(w.id) ? { ...w, ...wire } : w)),
      },
      ids
    )
  }
  function changeWire(w: Wire) {
    const scene = pack(current.current)
    const edges = scene.edges.some((e) => e.id === w.id)
      ? scene.edges.map((e) => (e.id === w.id ? w : e))
      : scene.edges.concat(w)
    commit({ ...scene, edges }, new Set([w.id]))
  }
  return {
    graph,
    current,
    version,
    onNodesChange,
    onEdgesChange,
    edit,
    editing,
    finish,
    write,
    history,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
    add,
    remove,
    canDuplicate,
    clone,
    select,
    selection,
    paint,
    update,
    changeWire,
    commit,
  }
}
export type GraphActions = ReturnType<typeof useGraph>
