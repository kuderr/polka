import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import type { NodeChangeset, EdgeChangeset } from '@xyflow/react'
import type { BoardDocument } from './document'
import type { BoardUndo } from './linkTypes'
import { retainPins } from './directions/projection'
import { watchLanguage } from '../i18n.ts'
import { knownRatio } from '../imageMetrics'
import type { Item } from '../model'
import { edgeLabel, fromScene, nodeLabel, pack, type Graph, type CardNode, type LinkEdge } from './Flow'
import { boardCaption, fitImage, isBoardPhoto, setImageBackground, type ImageBackground } from './images'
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

export function useGraph(
  doc: BoardDocument,
  items: ReadonlyMap<number, Item>,
  initialSelection?: Set<string>,
  undo?: BoardUndo
) {
  const [graph, render] = useState(() => fromScene(doc.file.scene, initialSelection))
  const current = useRef(graph)
  // Never apply an inactive tab's edits over a newer scene from another client.
  const resume = undo && !doc.dirty && undo.board === doc.file.id && undo.version === doc.file.version
  const past = useRef<Scene[]>(resume ? undo.past : []),
    future = useRef<Scene[]>(resume ? undo.future : [])
  function captureUndo(): BoardUndo | undefined {
    if (!past.current.length && !future.current.length) return
    return { board: doc.file.id, version: doc.file.version, past: past.current, future: future.current }
  }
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
    (change: Scene, keep?: Set<string>, merge = false) => {
      const previous = doc.file.scene
      const scene = retainPins(change, previous)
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
      const resizing = changes.getByType('dimensions').filter((c) => c.resizing !== undefined)
      // React Flow scales the whole block. Keep the caption at its original
      // font size and anchor the opposite corner when dragging a top/left handle.
      // A regular measurement on load must never resize a saved board.
      for (const change of resizing) {
        const index = nodes.findIndex((n) => n.id === change.id)
        const node = nodes[index]
        const item = node?.data.block.item && items.get(node.data.block.item)
        if (!item || item.trashed || !item.cover) continue
        const ratio = knownRatio(item.cover)
        if (!ratio || !node.width || !node.height) continue
        if (change.resizing) {
          const caption = boardCaption(item).height
          const fit = fitImage(node.width, Math.max(1, node.height - caption), ratio)
          const width = Math.max(1, fit.w),
            height = Math.max(1, fit.h) + caption
          const old = current.current.nodes[index]
          const { x, y } = node.position
          node.position = {
            x: x === old.position.x ? x : x + node.width - width,
            y: y === old.position.y ? y : y + node.height - height,
          }
          node.width = width
          node.height = height
        }
        node.measured = { width: node.width, height: node.height }
      }
      const next = { ...current.current, nodes }
      // Commit handle drags in the pointer event. Otherwise React Flow's
      // ResizeObserver can flush a pending resize while measuring the same
      // node, leaving WebKit with undelivered notifications.
      if (resizing.length) flushSync(() => draw(next))
      else draw(next)
      if (
        resizing.some((c) => c.resizing === false) ||
        (!resizing.length && changes.getByType('position').some((c) => !c.dragging && c.position))
      )
        commit(pack(next))
    },
    [commit, draw, items]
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
  function background(color?: ImageBackground) {
    const ids = selection()
    const scene = pack(current.current)
    const next = setImageBackground(scene, ids, items, color)
    if (next !== scene) commit(next, ids)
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
    captureUndo,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
    add,
    remove,
    canDuplicate,
    clone,
    select,
    selection,
    paint,
    isPhoto: (block: Block) => isBoardPhoto(block, items),
    background,
    update,
    changeWire,
    commit,
  }
}
export type GraphActions = ReturnType<typeof useGraph>
