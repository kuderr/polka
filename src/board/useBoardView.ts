import { useEffect, useMemo, useRef, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import { toast } from 'sonner'
import { tr } from '../i18n.ts'
import type { Store } from '../useLibrary'
import type { Item } from '../model'
import type { BoardPosition } from './linkTypes'
import { buildDirections } from './directions/projection'
import { matchBlocks } from './find'
import { focusArea, markDone, type FocusDepth } from './focus'
import { pack, type Graph } from './Flow'
import type { Block } from './scene'
import type { BoardDocument } from './document'
import type { GraphActions } from './useGraph'

type Options = { progress: boolean; plan: number; depth: FocusDepth; hide: boolean }
const defaults: Options = { progress: false, plan: 0, depth: 'near', hide: false }
function optionsFor(key: string): Options {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      progress: v.progress === true,
      plan: Number.isSafeInteger(v.plan) && v.plan > 0 ? v.plan : 0,
      depth: v.depth === 'selection' || v.depth === 'all' ? v.depth : 'near',
      hide: v.hide === true,
    }
  } catch {
    return defaults
  }
}

type Area = Pick<ReturnType<typeof focusArea>, 'nodes' | 'edges'> & { roots?: Set<string> }
function visibleGraph(graph: Graph, area: Area, hide: boolean, targets?: Set<string>): Graph {
  // Presentation only. Graph actions and autosave always see the full scene.
  const excluded = { hidden: hide, selected: false, selectable: false, focusable: false }
  return {
    nodes: graph.nodes.map((n) => {
      if (area.nodes.has(n.id))
        return area.roots?.has(n.id) ? { ...n, className: n.className + ' focus-root' } : n
      const target = !!targets?.has(n.id)
      return {
        ...n,
        ...excluded,
        className: n.className + ' outside-focus' + (target ? ' focus-target' : ''),
        data: { ...n.data, outside: true },
        draggable: false,
        connectable: false,
        focusable: target,
        ariaLabel: target ? n.ariaLabel + ' · ' + tr('Фокус') : n.ariaLabel,
        domAttributes: target ? { 'aria-keyshortcuts': 'Space' } : { 'aria-hidden': true, inert: true },
      }
    }),
    edges: graph.edges.map((e) =>
      area.edges.has(e.id)
        ? e
        : {
            ...e,
            ...excluded,
            className: 'outside-focus',
            reconnectable: false,
            data: { wire: e.data!.wire, outside: true },
          }
    ),
  }
}

type Camera = {
  current: () => Viewport
  restore: (v: Viewport, instant?: boolean) => void
  fit: (nodes: Block[], instant?: boolean) => void
  frame: (nodes: Block[]) => Viewport | undefined
}
export function useBoardView(
  s: Store,
  doc: BoardDocument,
  g: GraphActions,
  items: ReadonlyMap<number, Item>,
  camera: Camera,
  initial?: BoardPosition
) {
  const key = 'polka.boardView.' + s.lib.identity + '.' + doc.file.id
  // Restore a returning board before React Flow measures it. A one-frame
  // unfiltered graph would expose hidden branches to the resize observer.
  const [options, set] = useState<Options>(
    () => initial?.options ?? (doc.file.id ? optionsFor(key) : defaults)
  )
  const { progress, depth, hide } = options
  const [roots, focus] = useState(initial?.roots)
  // These view layers never enter the document, history or draft.
  const original = useRef(initial?.original)
  const originalSelection = useRef(initial?.originalSelection)
  const directionOriginal = useRef(initial?.directionOriginal)
  const directionSelection = useRef(initial?.directionSelection)
  const directionCameras = useRef(new Map<number, Viewport>(initial?.directionCameras))
  const [directionId, changeDirection] = useState(initial?.direction)
  const scene = doc.file.scene
  const directions = useMemo(() => buildDirections(scene, items, s.lib.tags), [scene, items, s.lib.tags])
  const direction = directions.find((d) => d.tag.id === directionId)
  const scope = direction?.scene ?? scene
  const branch = useMemo(() => roots && focusArea(scope, roots, depth), [scope, roots, depth])
  const focused = !!branch?.roots.size
  const area = focused ? branch : direction?.area
  const targets = useMemo(
    () => (focused && !hide ? new Set(scope.nodes.map((n) => n.id)) : undefined),
    [focused, hide, scope]
  )
  const graph = useMemo(
    () => (area ? visibleGraph(g.graph, area, hide, targets) : g.graph),
    [g.graph, area, hide, targets]
  )
  const update = (values: Partial<Options>) => set((prev) => ({ ...prev, ...values }))
  useEffect(() => {
    try {
      if (doc.file.id) localStorage.setItem(key, JSON.stringify(options))
    } catch {
      /* The active view still works when local storage is unavailable. */
    }
  }, [key, options])
  function snapshot(): BoardPosition {
    return {
      viewport: camera.current(),
      selection: g.selection(),
      roots,
      options,
      original: original.current,
      originalSelection: originalSelection.current,
      direction: directionId,
      directionOriginal: directionOriginal.current,
      directionSelection: directionSelection.current,
      directionCameras: new Map(directionCameras.current),
    }
  }
  function restore(saved: BoardPosition, instant = false) {
    set(saved.options)
    focus(saved.roots)
    original.current = saved.original
    originalSelection.current = saved.originalSelection
    changeDirection(saved.direction)
    directionOriginal.current = saved.directionOriginal
    directionSelection.current = saved.directionSelection
    directionCameras.current = new Map(saved.directionCameras)
    g.select(saved.selection)
    camera.restore(saved.viewport, instant)
  }
  function visible() {
    if (!area) return scene
    return {
      ...scene,
      nodes: scope.nodes.filter((n) => area.nodes.has(n.id)),
      edges: scope.edges.filter((e) => area.edges.has(e.id)),
    }
  }
  function start(ids: Set<string>) {
    const visible = focusArea(scope, ids, depth)
    if (!visible.roots.size) return
    if (!original.current) {
      original.current = camera.current()
      originalSelection.current = ids
    }
    focus(visible.roots)
    camera.fit(scope.nodes.filter((n) => visible.nodes.has(n.id)))
  }
  // In-branch clicks are selected by React Flow first. Dimmed outside targets
  // cannot be selected normally; install their sole selection with the new root.
  // Neither path replaces the exit snapshot or moves the camera.
  function follow(id: string) {
    if (!branch?.roots.size || (branch.roots.size === 1 && branch.roots.has(id))) return
    if (!branch.nodes.has(id)) {
      if (!targets?.has(id)) return
      const next = new Set([id])
      g.select(next)
      focus(next)
      return
    }
    const selected = g.selection()
    if (selected.size === 1 && selected.has(id)) focus(selected)
  }
  function stop(restore = true) {
    const saved = original.current
    if (!saved) return
    if (restore) {
      camera.restore(saved)
      g.select(originalSelection.current ?? new Set())
    }
    original.current = undefined
    originalSelection.current = undefined
    focus(undefined)
  }
  function reset() {
    stop(false)
    directionOriginal.current = undefined
    directionSelection.current = undefined
    changeDirection(undefined)
  }
  function setDirection(tag?: number, anchor?: string) {
    const next = directions.find((d) => d.tag.id === tag)
    if (tag && !next) return
    if (tag === directionId) return
    const at = original.current ?? camera.current()
    if (directionId) directionCameras.current.set(directionId, at)
    if (!next) {
      const undo = directionOriginal.current
      g.select(directionSelection.current ?? new Set())
      reset()
      if (undo) camera.restore(undo)
      return
    }
    if (!directionOriginal.current) {
      directionOriginal.current = at
      directionSelection.current = originalSelection.current ?? g.selection()
    }
    stop(false)
    changeDirection(tag)
    const previous = directionCameras.current.get(next.tag.id)
    if (anchor && next.area.nodes.has(anchor)) {
      // A shared card is already on screen. Leave it under the pointer.
      g.select(new Set([anchor]))
    } else {
      if (previous) camera.restore(previous)
      else camera.fit(next.scene.nodes)
    }
  }
  // Confirming find is the only point at which a preview changes selection.
  // Choosing a different direction installs an appropriate view beneath Focus.
  function chooseResult(id: string, tag: number | undefined, saved: BoardPosition) {
    const next = directions.find((d) => d.tag.id === tag)
    const sceneForHit = next?.scene ?? scene
    const hit = matchBlocks(sceneForHit, id)
    if (!hit.length || (tag && !next)) return
    const selection = new Set([id])
    if (saved.direction !== tag) {
      const parent = saved.original ?? saved.viewport
      if (saved.direction) directionCameras.current.set(saved.direction, parent)
      const map = saved.directionOriginal ?? parent
      if (saved.roots) {
        original.current = next ? (camera.frame(next.scene.nodes) ?? map) : map
        originalSelection.current = next ? selection : saved.directionSelection
      }
      changeDirection(tag)
      directionOriginal.current = next ? map : undefined
      directionSelection.current = next ? (saved.directionSelection ?? saved.selection) : undefined
    }
    if (saved.roots) focus(focusArea(sceneForHit, selection, depth).roots)
    g.select(selection)
    camera.fit(hit, true)
  }
  function visitNeighbor(id: string) {
    if (!scope.nodes.some((node) => node.id === id)) return
    const selected = new Set([id])
    g.select(selected)
    if (focused) focus(selected)
  }
  function changeDepth(next: FocusDepth) {
    if (!roots) return
    const visible = focusArea(scope, roots, next)
    update({ depth: next })
    g.select(new Set(visible.roots))
    camera.fit(scope.nodes.filter((n) => visible.nodes.has(n.id)))
  }
  useEffect(() => {
    if (directionId && !direction) {
      setDirection()
      return
    }
    if (branch && !branch.roots.size) {
      stop()
      return
    }
    if (!area) return
    const selected = g.selection()
    // Never leave an invisible selection for a subsequent Delete.
    const retained = new Set([...selected].filter((id) => area.nodes.has(id) || area.edges.has(id)))
    if (retained.size !== selected.size) g.select(retained)
  }, [directionId, direction, branch, area, g.graph])

  const plan = options.plan && s.lib.plans.find((p) => p.id === options.plan)
  const steps = useMemo(() => {
    if (!plan || !progress) return
    const map = new Map<number, boolean>()
    for (const row of s.lib.steps) if (row.plan === plan.id) map.set(row.item, !!row.done)
    return map
  }, [plan, progress, s.lib.steps])
  const working = useRef(false)
  const marking = useMemo(() => {
    if (!progress || (options.plan && !plan)) return
    const isDone = (block: Block) =>
      block.kind !== 'card' || !block.item ? undefined : steps ? steps.get(block.item) : !!block.done
    // Select only the entries that will actually change. Undo must leave
    // already completed steps and all other lists alone.
    function change(ids: ReadonlySet<string>, done: boolean) {
      const current = pack(g.current.current)
      if (!plan) {
        const next = markDone(current, ids, done)
        if (next !== current) g.commit(next, g.selection())
        return
      }
      if (working.current) return
      const changed = current.nodes.filter((n) => ids.has(n.id) && isDone(n) === !done).map((n) => n.item!)
      if (!changed.length) return
      const apply = (done: boolean) => s.rpc('done', { plan: plan.id, ids: changed, done })
      working.current = true
      void s
        .run(
          () => apply(done),
          () => {
            toast.success(tr('Изменён список «{name}»', { name: plan.name }), {
              action: { label: tr('Отменить'), onClick: () => void s.run(() => apply(!done)) },
            })
          }
        )
        .finally(() => {
          working.current = false
        })
    }
    return { isDone, change }
  }, [progress, steps, options.plan, plan, g.commit, g.current, s.api, s.lib.generation])
  function completion(ids: ReadonlySet<string>) {
    if (!marking) return
    let any = false,
      done = true
    for (const {
      data: { block },
    } of g.current.current.nodes) {
      if (!ids.has(block.id)) continue
      const value = marking.isDone(block)
      if (value === undefined) continue
      any = true
      if (!value) {
        done = false
        break
      }
    }
    if (!any) return
    return { done, toggle: () => marking.change(ids, !done) }
  }
  return {
    options,
    update,
    area,
    graph,
    focused,
    roots,
    scope,
    directions,
    direction,
    setDirection,
    directionOriginal,
    snapshot,
    restore,
    visible,
    reset,
    chooseResult,
    visitNeighbor,
    start,
    follow,
    stop,
    changeDepth,
    marking,
    completion,
    original,
    plan,
    scene,
    lib: s.lib,
  }
}
export type BoardView = ReturnType<typeof useBoardView>
