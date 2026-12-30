import { useEffect, useMemo, useRef, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import { toast } from 'sonner'
import { tr } from '../i18n.ts'
import type { Store } from '../useLibrary'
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

type Area = ReturnType<typeof focusArea>
function visibleGraph(graph: Graph, area: Area, hide: boolean): Graph {
  // Presentation only. Graph actions and autosave always see the full scene.
  const excluded = { hidden: hide, selected: false, selectable: false, focusable: false }
  return {
    nodes: graph.nodes.map((n) =>
      area.nodes.has(n.id)
        ? n
        : {
            ...n,
            ...excluded,
            className: n.className + ' outside-focus',
            draggable: false,
            connectable: false,
            domAttributes: { 'aria-hidden': true, inert: true },
          }
    ),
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
  restore: (v: Viewport) => void
  fit: (nodes: Block[]) => void
}
export function useBoardView(s: Store, doc: BoardDocument, g: GraphActions, camera: Camera) {
  const key = 'polka.boardView.' + s.lib.identity + '.' + doc.file.id
  const [options, set] = useState<Options>(() => (doc.file.id ? optionsFor(key) : defaults))
  const { progress, depth, hide } = options
  const [roots, focus] = useState<Set<string>>()
  const original = useRef<Viewport>(undefined)
  const scene = doc.file.scene
  const area = useMemo(() => (roots ? focusArea(scene, roots, depth) : undefined), [scene, roots, depth])
  const graph = useMemo(
    () => (area?.roots.size ? visibleGraph(g.graph, area, hide) : g.graph),
    [g.graph, area, hide]
  )
  const update = (values: Partial<Options>) => set((prev) => ({ ...prev, ...values }))
  useEffect(() => {
    try {
      if (doc.file.id) localStorage.setItem(key, JSON.stringify(options))
    } catch {
      /* The active view still works when local storage is unavailable. */
    }
  }, [key, options])
  function start(ids: Set<string>) {
    const visible = focusArea(scene, ids, depth)
    if (!visible.roots.size) return
    if (!original.current) original.current = camera.current()
    focus(visible.roots)
    camera.fit(scene.nodes.filter((n) => visible.nodes.has(n.id)))
  }
  // React Flow applies selection before the click callback. Follow only a
  // single visible block, keeping the camera still for the next click.
  function follow(id: string) {
    if (!area?.nodes.has(id) || (area.roots.size === 1 && area.roots.has(id))) return
    const selected = g.selection()
    if (selected.size === 1 && selected.has(id)) focus(selected)
  }
  function stop(restore = true) {
    if (!original.current) return
    const saved = original.current
    original.current = undefined
    focus(undefined)
    if (restore) camera.restore(saved)
  }
  function changeDepth(next: FocusDepth) {
    if (!roots) return
    const visible = focusArea(scene, roots, next)
    update({ depth: next })
    g.select(new Set(visible.roots))
    camera.fit(scene.nodes.filter((n) => visible.nodes.has(n.id)))
  }
  useEffect(() => {
    if (!area) return
    if (!area.roots.size) {
      stop()
      return
    }
    const selected = g.selection()
    // Never leave an invisible selection for a subsequent Delete.
    const retained = new Set([...selected].filter((id) => area.nodes.has(id) || area.edges.has(id)))
    if (retained.size !== selected.size) g.select(retained)
  }, [area, g.graph])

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
