import assert from 'node:assert/strict'
import test from 'node:test'
import { anchorAt, anchorImageLimit, anchorImages, anchorSketch } from '../src/board/anchorPreview.ts'
import { getBezierPath, getSmoothStepPath, getViewportForBounds, Position } from '@xyflow/react'
import { overviewBounds, overviewConnections, overviewLayout, overviewRoute } from '../src/board/overview.ts'

const entry = (id, item, x = 0) => ({
  name: 'Card ' + id,
  terms: id,
  block: { id, kind: 'card', item, x, y: 0, w: 220, h: 160 },
})
const cover = 'a'.repeat(64)

test('anchor preview includes a one-node board and keeps graph geometry in exactly two paths', () => {
  const entries = [entry('one', 1)]
  const scene = { nodes: entries.map((e) => e.block), edges: [] }
  const sketch = anchorSketch(scene, entries)
  assert.equal(sketch.boxes, 'M0 0h220v160h-220Z')
  assert.equal(sketch.wires, '')
  assert.equal(sketch.viewBox, '-32 -32 284 224')
  assert.equal(anchorSketch(scene, []), undefined)
  const many = Array.from({ length: 3000 }, (_, i) => entry('card-' + i, i + 1, i * 280))
  const edges = Array.from({ length: 2999 }, (_, i) => ({ from: 'card-' + i, to: 'card-' + (i + 1) }))
  edges.push({ from: 'missing', to: 'card-0' })
  const large = anchorSketch({ nodes: many.map((e) => e.block), edges }, many)
  assert.equal((large.boxes.match(/M/g) || []).length, 3000)
  assert.equal((large.wires.match(/M/g) || []).length, 2999)
  assert.doesNotMatch(large.wires, /undefined|NaN/)
})

test('anchor hit testing uses scene coordinates, topmost matching geometry and empty space', () => {
  const back = entry('back', 1, -900)
  back.block.y = -400
  const front = entry('front', 2, -850)
  front.block.y = -350
  const entries = [back, front]
  const before = structuredClone(entries)
  assert.equal(anchorAt(entries, -880, -380), back)
  assert.equal(anchorAt(entries, -800, -300), front)
  assert.equal(anchorAt(entries, -630, -190), front, 'Block edges are included')
  assert.equal(anchorAt(entries, -629, -190), undefined)
  assert.equal(anchorAt(entries, 0, 0), undefined)
  assert.equal(anchorAt([], -800, -300), undefined)
  assert.equal(anchorAt([back], -800, -300), back, 'Filtered-out blocks cannot be picked')
  assert.deepEqual(entries, before)
  const many = Array.from({ length: 3000 }, (_, i) => entry('wide-' + i, i + 1, -10000 + i * 280))
  const last = many.at(-1)
  assert.equal(anchorAt(many, last.block.x + 110, 80), last)
  assert.equal(anchorAt(many, last.block.x - 20, 80), undefined)
})

test('authorized cover layer is bounded, prioritizes the active image, and has no shared cache', () => {
  const entries = Array.from({ length: 80 }, (_, i) => entry('card-' + i, i + 1))
  const items = new Map(entries.map((e) => [e.block.item, { id: e.block.item, cover }]))
  const before = structuredClone(entries)
  assert.equal(anchorImages(entries, items).length, anchorImageLimit)
  const selected = anchorImages(entries, items, 'card-70')
  assert.equal(selected.length, anchorImageLimit)
  assert.equal(selected[0].block.id, 'card-70')
  assert.equal(new Set(selected.map((e) => e.block.id)).size, anchorImageLimit)
  items.set(71, { id: 71, cover, trashed: 1 })
  assert.equal(
    anchorImages(entries, items, 'card-70').some((e) => e.block.id === 'card-70'),
    false
  )
  assert.deepEqual(anchorImages(entries, new Map()), [])
  items.set(1, { id: 1, cover: 'https://external.invalid/image.png' })
  assert.equal(
    anchorImages(entries, items).some((e) => e.block.id === 'card-0'),
    false
  )
  const newLibrary = new Map([[1, { id: 1, cover: 'b'.repeat(64) }]])
  assert.equal(anchorImages(entries, newLibrary)[0].hash, 'b'.repeat(64))
  assert.deepEqual(entries, before)
})

test('overview preserves reciprocal, self and same-depth directions without duplicating boards', () => {
  const block = (id, board, node) => ({ id, kind: 'note', link: { board, ...(node ? { node } : {}) } })
  const maps = [
    {
      id: 1,
      name: 'One',
      depth: 0,
      scene: {
        nodes: [block('a', 2), block('a2', 2, 'target'), block('self', 1), block('gone', 99)],
        edges: [],
      },
    },
    { id: 2, name: 'Two', depth: 1, scene: { nodes: [block('back', 1), block('side', 3)], edges: [] } },
    { id: 3, name: 'Three', depth: 1, scene: { nodes: [block('reverse', 2)], edges: [] } },
  ]
  const before = structuredClone(maps)
  const pairs = overviewConnections(maps)
  assert.deepEqual(
    pairs.map((p) => p.id),
    ['1-2', '1-1', '2-1', '2-3', '3-2']
  )
  assert.deepEqual(
    pairs[0].nodes.map((n) => n.id),
    ['a', 'a2']
  )
  assert.equal(pairs[0].nodes[1].link.node, 'target')
  assert.deepEqual(overviewConnections([]), [])
  assert.deepEqual(maps, before)
})

for (const compact of [false, true]) {
  test(`overview fit includes exactly the outside self lane (${compact ? 'compact' : 'wide'})`, () => {
    const board = {
      id: 1,
      depth: 0,
      scene: {
        nodes: [{ id: 'self', kind: 'note', x: 0, y: 0, w: 220, h: 420, link: { board: 1 } }],
        edges: [],
      },
    }
    const groups = overviewLayout([board], compact)
    const before = structuredClone(groups)
    const [{ x, y, width, height }] = groups
    assert.equal(width, 332)
    const box = overviewBounds(groups, compact)
    assert.deepEqual(box, { x, y, width: width + (compact ? 0 : 48), height: height + (compact ? 48 : 0) })
    // React Flow's 6-unit handles extend 3 units past the board. Include the
    // outer half of the 3-unit path stroke when checking screen visibility.
    const outside = compact
      ? { x: x + width * 0.65, y: y + height + 48 + 3 + 1.5 }
      : { x: x + width + 48 + 3 + 1.5, y: y + height * 0.65 }
    const stageHeight = compact ? 490 : 760
    const old = getViewportForBounds({ x, y, width, height }, 360, stageHeight, 0.001, 1.15, '3%')
    assert.ok(
      compact ? old.y + outside.y * old.zoom > stageHeight : old.x + outside.x * old.zoom > 360,
      'Fitting only the board must reproduce the narrow-stage clipping'
    )
    for (const padding of ['3%', '5%']) {
      const view = getViewportForBounds(box, 360, stageHeight, 0.001, 1.15, padding)
      assert.ok(view.x + outside.x * view.zoom < 360)
      assert.ok(view.y + outside.y * view.zoom < stageHeight)
    }
    assert.deepEqual(groups, before, 'Fit bounds must not modify the layout or scene')
    // No speculative margin for non-self links, and no global padding when a
    // self lane is already inside another board's rectangle.
    const plain = overviewLayout([{ ...board, scene: { nodes: [], edges: [] } }], compact)
    assert.deepEqual(overviewBounds(plain, compact), {
      x: plain[0].x,
      y: plain[0].y,
      width: plain[0].width,
      height: plain[0].height,
    })
    const covering = { ...groups[0], board: plain[0].board, width: width + 100, height: height + 100 }
    assert.deepEqual(overviewBounds([...groups, covering], compact), {
      x,
      y,
      width: covering.width,
      height: covering.height,
    })
  })

  test(`overview routes leave self-link bounds and separate reciprocal lanes (${compact ? 'compact' : 'wide'})`, () => {
    const block = (id, board) => ({ id, kind: 'note', x: 0, y: 0, w: 500, h: 200, link: { board } })
    const maps = [
      { id: 1, name: 'One', depth: 0, scene: { nodes: [block('out', 2), block('self', 1)], edges: [] } },
      { id: 2, name: 'Two', depth: 1, scene: { nodes: [block('back', 1), block('side', 3)], edges: [] } },
      { id: 3, name: 'Three', depth: 1, scene: { nodes: [block('reverse', 2)], edges: [] } },
    ]
    const groups = new Map(overviewLayout(maps, compact).map((group) => [group.board.id, group]))
    const endpoint = (group, handle) => {
      const forward = handle.startsWith('forward')
      const end = handle.endsWith('out') ? forward : !forward
      return compact
        ? {
            x: group.x + group.width * (forward ? 0.35 : 0.65),
            y: group.y + (end ? group.height : 0),
            position: end ? Position.Bottom : Position.Top,
          }
        : {
            x: group.x + (end ? group.width : 0),
            y: group.y + group.height * (forward ? 0.35 : 0.65),
            position: end ? Position.Right : Position.Left,
          }
    }
    const paths = new Map()
    for (const pair of overviewConnections(maps)) {
      const from = groups.get(pair.source.id)
      const to = groups.get(pair.target.id)
      const route = overviewRoute(from, to, compact)
      const a = endpoint(from, route.sourceHandle)
      const b = endpoint(to, route.targetHandle)
      const [path, x, y] = (route.type === 'smoothstep' ? getSmoothStepPath : getBezierPath)({
        sourceX: a.x,
        sourceY: a.y,
        sourcePosition: a.position,
        targetX: b.x,
        targetY: b.y,
        targetPosition: b.position,
        ...route.pathOptions,
      })
      assert.doesNotMatch(path, /undefined|NaN/)
      paths.set(pair.id, { path, x, y })
      if (pair.source.id !== pair.target.id) continue
      assert.equal(route.type, 'smoothstep')
      assert.equal(route.sourceHandle, 'forward-out')
      assert.equal(route.targetHandle, 'back-in')
      // L endpoints lie on the actual path, unlike Bezier control points.
      const outside = [...path.matchAll(/L\s*([-\d.]+)[ ,]+([-\d.]+)/g)].some(([, x, y]) =>
        compact ? Number(y) > from.y + from.height : Number(x) > from.x + from.width
      )
      assert.ok(outside, `Self-link must leave its board's bounding box: ${path}`)
    }
    assert.equal(new Set([...paths.values()].map(({ path }) => path)).size, 5)
    for (const [forward, back] of [
      ['1-2', '2-1'],
      ['2-3', '3-2'],
    ]) {
      const a = paths.get(forward),
        b = paths.get(back)
      assert.notDeepEqual([a.x, a.y], [b.x, b.y], `${forward} and ${back} must not retrace the same lane`)
    }
  })
}
