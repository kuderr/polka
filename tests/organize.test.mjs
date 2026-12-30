import test from 'node:test'
import assert from 'node:assert/strict'
import { ordered, rearrange, range, scopeOf } from '../src/shelf.ts'
import {
  emptyScene,
  makeCards,
  makeBlock,
  inkBlock,
  inkPath,
  sides,
  without,
  duplicate,
  sceneLimit,
} from '../src/board/scene.ts'
import { BoardDocument, freshBoard } from '../src/board/document.ts'

test('manual shelf order, mixed dates, numerical sort, Shift and unordered multi-drag', () => {
  const cards = [
    { id: 3, title: 'Урок 10', created: 1, updated: 5 },
    { id: 1, title: 'Урок 2', created: 2, updated: 3 },
    { id: 2, title: 'Урок 3', created: 3, updated: 4 },
  ]
  const ids = (v, o) => ordered(cards.slice(), v, o).map((i) => i.id)
  assert.deepEqual(ids('recent'), [2, 1, 3])
  assert.deepEqual(ids('old'), [3, 1, 2])
  assert.deepEqual(ids('updated'), [3, 2, 1])
  assert.deepEqual(ids('title'), [1, 2, 3])
  assert.deepEqual(ids('manual', [3, 1]), [2, 3, 1])
  const a = [1, 2, 3, 4, 5, 6]
  assert.deepEqual(rearrange(a, [4, 2], 5, true), [1, 3, 5, 2, 4, 6])
  assert.equal(rearrange(a, [2, 3], 2, true), a)
  assert.equal(rearrange(a, [66], 5, true), a)
  assert.deepEqual([...range(a, 5, 2)], [2, 3, 4, 5])
  assert.deepEqual([...range(a, 2, 3, [6])], [6, 2, 3])
  assert.equal(scopeOf({ type: 'inbox' }), -1)
})
test('new board cards are unique references, duplicates preserve only independent blocks', () => {
  const scene = emptyScene()
  scene.nodes = makeCards(scene, [4, 2, 4], { x: 0, y: 0 })
  assert.equal(scene.nodes.length, 2)
  const [a, b] = scene.nodes
  assert.deepEqual(sides(a, b), ['r', 'l'])
  const c = makeBlock('note', { x: 0, y: 220 }, 'mint')
  scene.nodes.push(c)
  scene.edges.push({ id: 'arrow', from: a.id, to: c.id })
  const add = makeCards(scene, [2, 4, 1], { x: 0, y: 0 })
  assert.equal(add.length, 1)
  assert.equal(add[0].item, 1)
  assert.equal(duplicate(scene, new Set([a.id, b.id, c.id])).scene.nodes.length, 4)
  assert.equal(without(scene, new Set([a.id])).edges.length, 0)
  const ink = inkBlock(
    [
      [10, 10],
      [100, 102],
      [87, 55],
    ],
    'blue',
    6
  )
  assert.equal(ink.x, 4)
  assert.match(inkPath(ink.points, 6), /^M.*Z$/)
  assert.equal(sceneLimit(scene), '')
  assert.ok(sceneLimit({ nodes: [{ ...a, w: 50000 }], edges: [] }))
})
test('autosave serializes create and update, collapsing intermediate positions', async () => {
  const writes = [],
    done = []
  const api = {
    rpc: async (op, body) => {
      writes.push({ op, body })
      return new Promise((r) => done.push(r))
    },
  }
  const saved = []
  const doc = new BoardDocument(api, 'one', freshBoard(0), (f) => saved.push(f))
  const scene = { nodes: [makeBlock('note', { x: 0, y: 0 }, 'mint')], edges: [] }
  doc.edit(scene)
  const first = doc.flush()
  for (let n = 0; n < 40; n++) doc.edit({ ...scene, nodes: [{ ...scene.nodes[0], x: n }] })
  assert.equal(writes.length, 1)
  done[0]({ id: 42, version: 1 })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(writes.length, 2)
  assert.equal(writes[1].body.id, 42)
  assert.equal(writes[1].body.version, 1)
  assert.equal(writes[1].body.scene.nodes[0].x, 39)
  done[1]({ id: 42, version: 2 })
  assert.equal(await first, true)
  assert.equal(doc.dirty, false)
  assert.equal(doc.getSnapshot().version, 2)
  assert.equal(saved.length, 2)
})
test('stale board write cannot replace a newer scene even after another edit', async () => {
  let count = 0
  const api = {
    rpc: async () => {
      count++
      throw Error('Доска изменилась в другом окне')
    },
  }
  const doc = new BoardDocument(api, 'two', { ...freshBoard(1), id: 10, version: 3 }, () => {})
  doc.edit(emptyScene())
  assert.equal(await doc.flush(), false)
  assert.equal(doc.getSnapshot().phase, 'conflict')
  doc.edit(emptyScene())
  assert.equal(await doc.flush(), false)
  assert.equal(count, 1)
  doc.discard()
})
