import test from 'node:test'
import assert from 'node:assert/strict'
import { focusArea, markDone } from '../src/board/focus.ts'
import { directionLegend } from '../src/board/directions/legend.ts'
import {
  buildDirections,
  countMaterials,
  memberships,
  retainPins,
} from '../src/board/directions/projection.ts'
import {
  assign,
  assignColors,
  assignmentGroups,
  colorGroups,
  directionLimit,
  materialChanges,
  materialImpact,
} from '../src/board/directions/editing.ts'

const tags = [1, 2, 3, 4].map((id) => ({
  id,
  name: ['Мир', '3D', 'Прочитать', 'В корзине'][id - 1],
  color: id === 1 ? '#965384' : '',
  trashed: id === 4 ? 1 : 0,
}))
const items = new Map([
  [11, { id: 11, tagIds: [1] }],
  [12, { id: 12, tagIds: [1, 2, 3] }],
  [13, { id: 13, tagIds: [2] }],
  [14, { id: 14, tagIds: [1, 2], trashed: 1 }],
  [15, { id: 15, tagIds: [1] }],
])
const card = (id, item, props) => ({ id, item, kind: 'card', ...props })
const note = (id, props) => ({ id, kind: 'note', ...props })
const wire = (id, props) => ({ id, from: id[0], to: id[1], ...props })
const pins = [{ tag: 2, color: '#32435a' }, { tag: 4 }, { tag: 1 }]
const scene = {
  nodes: [
    note('h', { common: true }),
    card('a', 11),
    card('b', 12, { done: true }),
    card('c', 13),
    card('d', 14),
    note('x'),
    note('y'),
    note('z'),
    note('l', { link: { board: 9 } }),
  ],
  edges: [
    wire('ha'),
    wire('hb'),
    wire('ab'),
    wire('bc'),
    wire('bx'),
    wire('by'),
    wire('cy'),
    wire('cz'),
    wire('bl'),
  ],
  pins,
}
const ids = (objects) => objects.map((n) => n.id)
const build = (s = scene) => buildDirections(s, items, tags)

test('A full PNG legend reserves room for long names and distinguishes the shared entry point', () => {
  const measure = { save() {}, restore() {}, measureText: (s) => ({ width: Array.from(s).length * 15 }) }
  const frame = { x: -72, y: -72, width: 500, height: 300 }
  const legend = (directions, common = false) =>
    directionLegend(frame, directions, common, '#222', '#fff', measure)
  assert.equal(legend([]), undefined)
  const short = legend(build())
  const shared = legend(build(), true)
  const long = legend(
    build().map((d) => ({ ...d, tag: { ...d.tag, name: '世界'.repeat(50) } })),
    true
  )
  assert.ok(shared.box.height > short.box.height)
  assert.ok(long.box.height > shared.box.height)
  assert.equal(long.box.y + long.box.height, frame.y + frame.height)
})

test('Only live pins, local color precedence and a single placed source for a shared lesson', () => {
  const directions = build()
  assert.deepEqual(
    directions.map((d) => [d.tag.name, d.color]),
    [
      ['3D', '#32435a'],
      ['Мир', '#965384'],
    ]
  )
  const [three, world] = directions
  assert.deepEqual(ids(world.scene.nodes), ['h', 'a', 'b', 'x'])
  assert.deepEqual(ids(world.scene.edges), ['ha', 'hb', 'ab', 'bx'])
  assert.deepEqual(ids(three.scene.nodes), ['h', 'b', 'c', 'x', 'z'])
  assert.deepEqual(ids(three.scene.edges), ['hb', 'bc', 'bx', 'cz'])
  assert.equal(three.scene.nodes[1], world.scene.nodes[2])
  assert.deepEqual(
    memberships(directions)
      .get('b')
      .map((d) => d.tag.id),
    [2, 1]
  )
  assert.deepEqual([...focusArea(world.scene, ['b'], 'all').nodes].sort(), ['a', 'b', 'h', 'x'])
  assert.deepEqual(build({ ...scene, pins: [] }), [])
  assert.deepEqual(buildDirections(scene, items), [])
})

test('Explicit endpoints neither widen an implicit branch nor silently pull in cross-wires', () => {
  const [three, world] = build({
    pins,
    nodes: [
      card('a', 11),
      card('b', 12),
      card('c', 13),
      note('x'),
      note('s', { tagIds: [1] }),
      note('t', { tagIds: [2] }),
    ],
    edges: [
      wire('ab', { tagIds: [2] }),
      wire('ac'),
      wire('bc'),
      wire('ca', { tagIds: [1] }),
      wire('cx'),
      wire('bs'),
      wire('bt'),
    ],
  })
  assert.deepEqual(ids(world.scene.nodes), ['a', 'b', 'c', 's'])
  assert.deepEqual(ids(world.scene.edges), ['ca', 'bs'])
  assert.deepEqual(ids(three.scene.nodes), ['a', 'b', 'c', 'x', 't'])
  assert.deepEqual(ids(three.scene.edges), ['ab', 'bc', 'cx', 'bt'])
  assert.deepEqual([...focusArea(world.scene, ['a'], 'all').nodes].sort(), ['a', 'c'])
  assert.deepEqual([...focusArea(world.scene, ['ab'], 'all').nodes], [])
})

test('Explicit active IDs win, including unpinned tags. Deleted bindings fall back to tags', () => {
  const [three, world] = build({
    pins,
    nodes: [
      card('a', 11, { tagIds: [2] }),
      card('b', 12, { tagIds: [3] }),
      card('c', 13, { tagIds: [4] }),
      note('h', { common: true, tagIds: [1] }),
    ],
    edges: [wire('ac', { tagIds: [4] }), wire('ch', { tagIds: [3] })],
  })
  assert.deepEqual(ids(world.scene.nodes), ['h'])
  assert.deepEqual(ids(three.scene.nodes), ['a', 'c', 'h'])
  assert.deepEqual(ids(three.scene.edges), ['ac'])
})

test('Only an unambiguous sticky follows a direct anchor, regardless of parallel wire order', () => {
  const nodes = [card('a', 11), note('b'), note('c'), note('d'), note('e'), note('f')]
  const edges = [wire('ab'), wire('ba'), wire('ac', { tagIds: [2] }), wire('ad'), wire('de'), wire('ef')]
  for (const list of [edges, edges.toReversed()]) {
    const [three, world] = build({ nodes, edges: list, pins })
    assert.deepEqual(ids(world.scene.nodes), ['a', 'b'])
    assert.deepEqual(ids(three.scene.nodes), ['a', 'c'])
  }
})

test('Shared progress counts unique, live cards only and respects a chosen plan', () => {
  const progress = (b) => !!b.done
  const [three, world] = build()
  for (const d of [three, world])
    assert.deepEqual(countMaterials(d.scene.nodes, items, progress), { done: 1, total: 2 })
  assert.deepEqual(countMaterials([...scene.nodes, card('again', 12)], items, progress), {
    done: 1,
    total: 3,
  })
  const plan = new Map([
    [12, false],
    [13, true],
  ])
  assert.deepEqual(
    countMaterials(world.scene.nodes, items, (b) => plan.get(b.item)),
    { done: 0, total: 1 }
  )
  assert.deepEqual(
    countMaterials(three.scene.nodes, items, (b) => plan.get(b.item)),
    { done: 1, total: 2 }
  )
  const updated = markDone(scene, new Set(['b']), false)
  assert.equal(countMaterials(build(updated)[1].scene.nodes, items, progress).done, 0)
  assert.equal(countMaterials(build(updated)[0].scene.nodes, items, progress).done, 0)
  assert.equal(scene.nodes[2].done, true)
})

test('Ordinary edits inherit the original pin list while an explicit empty list clears it', () => {
  const { nodes, edges } = scene
  assert.equal(retainPins({ nodes, edges }, scene).pins, pins)
  assert.deepEqual(retainPins({ nodes, edges, pins: [] }, scene), { nodes, edges })
  const reordered = { ...scene, pins: pins.toReversed() }
  assert.equal(retainPins(reordered, scene), reordered)
  const updated = assign(scene, new Set(['a', 'b', 'ab']), { tag: 2, checked: true })
  const changed = assign(updated, new Set(['b', 'ab']), { tag: 1, checked: true })
  assert.deepEqual(changed.nodes[2].tagIds, [2, 1])
  assert.deepEqual(changed.edges[2].tagIds, [2, 1])
  const common = assign(changed, new Set(['a', 'ab']), 'common')
  assert.equal(common.nodes[1].common, true)
  assert.equal(common.nodes[1].tagIds, undefined)
  assert.deepEqual(common.edges[2].tagIds, [2, 1])
  const reset = assign(common, new Set(['a', 'ab']), 'automatic')
  assert.deepEqual(reset.nodes[1], scene.nodes[1])
  assert.deepEqual(reset.edges[2], scene.edges[2])
  assert.deepEqual(scene.nodes[1].tagIds, undefined)
  assert.equal(directionLimit({ ...scene, pins: Array(129).fill({ tag: 1 }) }), true)
  assert.equal(directionLimit(scene), false)
})

test('Color preview normalizes legacy paints, skips neutral wires, counts shared materials and is idempotent', () => {
  const original = {
    ...scene,
    edges: [
      wire('ha'),
      wire('ab', { tone: 'mint' }),
      wire('bc', { tone: 'red', tagIds: [3] }),
      wire('cd', { tone: 'red' }),
      wire('bd', { tone: 'paper' }),
    ],
  }
  const groups = colorGroups(original, items)
  assert.deepEqual(
    groups.map((g) => [g.tone, ids(g.edges), [...g.materials], g.shared, g.assigned]),
    [
      ['green', ['ab'], [11, 12], [12], 0],
      ['red', ['bc', 'cd'], [12, 13], [12], 1],
    ]
  )
  const options = new Map([
    ['green', { tag: 2, color: '#acbdef' }],
    ['red', { tag: 5, color: '#ff0000' }],
  ])
  const after = assignColors(original, options)
  assert.deepEqual(after.pins, [...pins, { tag: 5, color: '#ff0000' }])
  assert.deepEqual(
    after.edges.map((w) => w.tagIds),
    [undefined, [2], [3, 5], [5], undefined]
  )
  assert.equal(assignColors(after, options), after)
  assert.equal(after.nodes, original.nodes)
  assert.deepEqual(
    materialChanges(groups, options, items),
    new Map([
      [2, new Set([11])],
      [5, new Set([12, 13])],
    ])
  )
  options.get('green').tag = 5
  assert.deepEqual(materialChanges(groups, options, items), new Map([[5, new Set([11, 12, 13])]]))
  assert.deepEqual(items.get(11).tagIds, [1])
})

test('A shared material must have room for the entire conversion before any tag is added', () => {
  const library = new Map(items)
  library.set(12, { id: 12, tagIds: Array.from({ length: 127 }, (_, i) => i + 1) })
  const changes = new Map([[128, new Set([11, 12])]])
  assert.deepEqual(materialImpact(changes, library), { count: 2, over: false })
  changes.set(129, new Set([12, 13]))
  assert.deepEqual(materialImpact(changes, library), { count: 3, over: true })
})

test('A single write keeps different color groups separate and deduplicates resolved IDs', () => {
  const changes = new Map([
    [6, new Set([11, 12])],
    [-1, new Set([12, 13])],
    [-2, new Set([11, 14])],
    [7, new Set()],
  ])
  const resolved = new Map([
    [-1, 8],
    [-2, 6],
  ])
  assert.deepEqual(assignmentGroups(changes, resolved), [
    { tag_id: 6, ids: [11, 12, 14] },
    { tag_id: 8, ids: [12, 13] },
  ])
  assert.deepEqual([...changes.get(6)], [11, 12])
})
