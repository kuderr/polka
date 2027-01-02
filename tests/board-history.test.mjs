import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareBoard, groups } from '../src/board/history.ts'
import { BoardDocument } from '../src/board/document.ts'

const a = { id: 'a', kind: 'card', item: 2, x: 0, y: 0, w: 230, h: 180 }
const b = { id: 'b', kind: 'note', text: 'Start', x: 330, y: 0, w: 200, h: 120 }
const scene = { nodes: [a, b], edges: [{ id: 'ab', from: 'a', to: 'b', start: 'r', end: 'l' }] }
const file = { id: 1, name: 'Board', scope: 0, version: 123, scene }
const snapshot = {
  changed: [],
  placements: { a: { live: 'a' }, b: { live: 'b' } },
  scene,
}

test('small edits share a clock group, names and destructive changes remain visible', () => {
  const points = [605, 604, 603, 602, 601, 599, 598, 597, 596, 595, 594].map((s, i) => ({
    saved: s * 1000,
    version: 100 - i,
    reason: 'auto',
    label: '',
  }))
  points[2].label = 'Review'
  points[6].reason = 'delete'
  points[8].reason = 'restore'
  points[9].reason = 'legacy'
  const result = groups(points)
  assert.deepEqual(
    result.map((g) => g.length),
    [2, 1, 2, 1, 1, 1, 1, 1, 1]
  )
  assert.deepEqual(result.flat(), points)
})

test('compare board defaults, marks, text-only changes, removals and stable IDs', () => {
  const canonical = {
    ...a,
    common: false,
    text: '',
    done: false,
    tagIds: [],
    points: [],
    tone: '',
    weight: 0,
  }
  const normalized = compareBoard(file, { ...snapshot, scene: { ...scene, nodes: [canonical, b] } })
  assert.equal(normalized.different, false)
  const text = compareBoard(file, { ...snapshot, changed: [2] })
  assert.equal(text.different, false)
  assert.ok(text.text.has(2))
  const progress = compareBoard(file, { ...snapshot, scene: { ...scene, nodes: [{ ...a, done: true }, b] } })
  assert.equal(progress.different, true)
  assert.deepEqual([...progress.changed], ['a'])
  const missing = compareBoard(
    { ...file, scene: { nodes: [{ ...a, id: 'new' }], edges: [] } },
    {
      ...snapshot,
      placements: { a: { live: 'new' }, b: {} },
    }
  )
  assert.deepEqual([...missing.removed], ['b'])
  assert.deepEqual([...missing.changed], ['a'])
  assert.ok(compareBoard(file, { ...snapshot, scene: { ...scene, edges: [] } }).different)
  assert.ok(compareBoard(file, { ...snapshot, scene: { ...scene, nodes: [b, a] } }).different)
  assert.ok(compareBoard(file, { ...snapshot, scene: { ...scene, pins: [{ tag: 1 }] } }).different)
})

test('naming a point advances only the saved head and cannot hide local edits', () => {
  const doc = new BoardDocument({}, 'library', file, () => {})
  doc.acceptCheckpoint(123, 456)
  assert.equal(doc.getSnapshot().version, 456)
  assert.equal(doc.file.scene, scene)
  doc.acceptCheckpoint(123, 567)
  assert.equal(doc.getSnapshot().version, 456)
  doc.edit({ ...scene, nodes: [a] })
  doc.acceptCheckpoint(456, 567)
  assert.equal(doc.getSnapshot().version, 456)
  assert.equal(doc.dirty, true)
  assert.deepEqual(doc.file.scene.nodes, [a])
  doc.discard()
})
