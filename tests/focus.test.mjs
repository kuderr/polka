import assert from 'node:assert/strict'
import test from 'node:test'
import { focusArea, markDone } from '../src/board/focus.ts'
import { without } from '../src/board/scene.ts'

const block = (id, kind, props = {}) => ({ id, kind, x: 0, y: 0, w: 240, h: 150, ...props })
const wire = (id, from, to) => ({ id, from, to, start: 'r', end: 'l' })
const scene = {
  nodes: [
    block('start', 'card', { item: 12 }),
    block('shape', 'rect'),
    block('note', 'note'),
    block('far', 'card', { item: 22, done: true }),
    block('island', 'ellipse'),
    block('end', 'card', { item: 32 }),
    block('solo', 'ink'),
  ],
  edges: [
    wire('out', 'start', 'shape'),
    wire('in', 'note', 'start'),
    wire('cross', 'shape', 'note'),
    wire('next', 'shape', 'far'),
    wire('separate', 'end', 'island'),
    wire('dangling', 'start', 'missing'),
    wire('broken', 'missing', 'solo'),
  ],
}

function check(selected, depth, roots, nodes, edges) {
  assert.deepEqual(focusArea(scene, selected, depth), {
    roots: new Set(roots),
    nodes: new Set(nodes),
    edges: new Set(edges),
  })
}

test('focus keeps the exact selection and takes both ends of a selected wire as roots', () => {
  check(['start'], 'selection', ['start'], ['start'], [])
  const roots = ['start', 'shape', 'note']
  check(new Set(['start', 'cross']), 'selection', roots, roots, ['out', 'in', 'cross'])
  check(['next'], 'selection', ['shape', 'far'], ['shape', 'far'], ['next'])
})

test('one hop follows either direction and includes links between neighbors', () => {
  check(['start'], 'near', ['start'], ['start', 'shape', 'note'], ['out', 'in', 'cross'])
  check(
    ['out'],
    'near',
    ['start', 'shape'],
    ['start', 'shape', 'note', 'far'],
    ['out', 'in', 'cross', 'next']
  )
})

test('full focus crosses shapes and cycles and combines separate components from one iterable', () => {
  function* roots() {
    yield* ['far', 'far', 'island', 'missing']
  }
  check(
    roots(),
    'all',
    ['far', 'island'],
    ['start', 'shape', 'note', 'far', 'island', 'end'],
    ['out', 'in', 'cross', 'next', 'separate']
  )
  check(['solo'], 'all', ['solo'], ['solo'], [])
})

test('dangling wires, unknown IDs and empty roots are ignored at every depth', () => {
  for (const depth of ['selection', 'near', 'all']) {
    check([], depth, [], [], [])
    check(['', 'absent', 'dangling', 'broken'], depth, [], [], [])
  }
})

test('deleting roots recalculates the visible graph without losing roots needed by undo', () => {
  const before = focusArea(scene, ['out', 'island'], 'all')
  const edited = without(scene, new Set(['shape', 'island']))
  assert.deepEqual(focusArea(edited, before.roots, 'all'), {
    roots: new Set(['start']),
    nodes: new Set(['start', 'note']),
    edges: new Set(['in']),
  })
  assert.equal(focusArea(without(edited, new Set(['start'])), before.roots, 'all').nodes.size, 0)
  assert.deepEqual(focusArea(scene, before.roots, 'all'), before)
})

test('a board-sized chain is traversed without recursion or dependence on wire order', () => {
  const nodes = Array.from({ length: 3000 }, (_, i) => block(String(i), 'diamond'))
  const edges = nodes
    .slice(1)
    .map(({ id }, index) => wire('e' + id, id, String(index)))
    .reverse()
  const area = focusArea({ nodes, edges }, ['0'], 'all')
  assert.equal(area.nodes.size, nodes.length)
  assert.equal(area.edges.size, edges.length)
  assert.deepEqual(area.roots, new Set(['0']))
})

test('markDone changes only selected card nodes and shares untouched data with undo history', () => {
  const selected = new Set(['start', 'far', 'shape', 'note', 'solo', 'in', '32'])
  const result = markDone(scene, selected, true)
  assert.notEqual(result, scene)
  assert.notEqual(result.nodes, scene.nodes)
  assert.equal(result.edges, scene.edges)
  assert.deepEqual(result.nodes[0], { ...scene.nodes[0], done: true })
  assert.equal(Object.hasOwn(scene.nodes[0], 'done'), false)
  for (let i = 1; i < result.nodes.length; i++) assert.equal(result.nodes[i], scene.nodes[i])
  assert.equal(markDone(result, selected, true), result)
  assert.equal(markDone(scene, new Set(['shape', 'in', '12']), true), scene)
  assert.equal(markDone(scene, new Set(), false), scene)
  const reverted = markDone(result, new Set(['start']), false)
  assert.deepEqual(reverted, scene)
  assert.equal(Object.hasOwn(reverted.nodes[0], 'done'), false)
  assert.equal(result.nodes[0].done, true)
  assert.equal(markDone(reverted, new Set(['start']), false), reverted)
})
