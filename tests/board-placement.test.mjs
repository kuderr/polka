import assert from 'node:assert/strict'
import test from 'node:test'
import { changePlacement, layoutPlacement, preparePlacement, showPlacement } from '../src/board/placement.ts'
import { bounds, makeCards, sceneLimit } from '../src/board/scene.ts'

const ink = { id: 'sketch', kind: 'ink', x: -300, y: -150, w: 600, h: 300 }
const board = { id: 7, name: 'Landscape', scope: 2, version: 3 }
const ref = { id: 'card', kind: 'card', x: 0, y: 0, w: 236, h: 202, item: 1 }
const scene = { nodes: [ref, ink], edges: [] }

test('compact placement preserves a clear drop and finds aligned space around occupied areas', () => {
  const center = { x: 0, y: 0 }
  const next = { nodes: [ink], edges: [] }
  const sizes = new Map(Array.from({ length: 5 }, (_, i) => [i + 1, { w: 230, h: 140 }]))
  const free = makeCards(next, [1], { x: -600, y: -440 }, sizes, 'nearby')
  assert.equal(free[0].x + free[0].w / 2, -600)
  assert.equal(free[0].y + free[0].h / 2, -440)
  for (let id = 1; id <= 5; id++) {
    const [card] = makeCards(next, [id], center, sizes, 'nearby')
    for (const n of next.nodes)
      assert.ok(
        card.x >= n.x + n.w || card.x + card.w <= n.x || card.y >= n.y + n.h || card.y + card.h <= n.y
      )
    next.nodes.push(card)
  }
  assert.ok(bounds(next.nodes).width < 1100)
  assert.deepEqual(makeCards(next, [2, 4], center, sizes, 'nearby'), [])
})

test('off-screen card batches respect ink, image dimensions and coordinate limits', () => {
  const sizes = new Map([[2, { w: 287.3, h: 170.4 }]])
  const batch = layoutPlacement(scene, [2, 3], sizes)
  assert.equal(batch[0].w, 287.3)
  assert.equal(batch[1].item, 3)
  assert.equal(bounds(batch).x, 400)
  const edge = { ...ref, x: 999_990, y: 999_990 }
  for (const nodes of [[edge], [ink, edge, { ...ref, x: -999_990 }]]) {
    const cards = layoutPlacement({ nodes, edges: [] }, [2, 3], sizes)
    assert.equal(sceneLimit({ nodes: cards, edges: [] }), '')
    for (const { x, y, w, h } of cards)
      for (const n of nodes) assert.ok(x > n.x + n.w || x + w < n.x || y > n.y + n.h || y + h < n.y)
  }
})

test('a stale library, a pending local draft or an unverified repeat cannot place or redirect', async (t) => {
  const drafts = {
    getItem(key) {
      return this[key]
    },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  Object.defineProperty(globalThis, 'localStorage', { value: drafts, configurable: true })
  const lib = {
    identity: 'library',
    boardPlacement: true,
    boards: [board],
    items: [
      { id: 1, title: 'Same' },
      { id: 2, title: 'Same' },
    ],
  }
  let online = true
  const calls = []
  const s = {
    latest: () => lib,
    activeBoardDocument: { current: null },
    refresh: async () => online,
    api: {
      rpc: async (op) => {
        calls.push(op)
        return { ...board, scene }
      },
    },
  }
  const prepare = (ids) => preparePlacement(s, lib.identity, board, ids, new AbortController().signal)
  const batch = await prepare([1, 2, 2])
  assert.deepEqual(batch.ids, [1, 2])
  assert.deepEqual(
    batch.cards.map((n) => n.item),
    [2]
  )
  const repeat = await prepare([1])
  assert.equal(repeat.anchor, ref.id)
  assert.equal((await changePlacement(s, repeat, 'add')).cards.length, 0)
  online = false
  await assert.rejects(() => changePlacement(s, repeat, 'add'))
  online = true
  lib.boards = [{ ...board, version: 4 }]
  await assert.rejects(() => changePlacement(s, repeat, 'add'))
  lib.boards = [board]
  drafts['polka.draft.library.2.7.other'] = JSON.stringify({ ...board, scene })
  await assert.rejects(() => prepare([1]))
  await assert.rejects(() => changePlacement(s, batch, 'undo'))
  delete drafts['polka.draft.library.2.7.other']
  lib.generation = 'replacement'
  await assert.rejects(() => changePlacement(s, batch, 'add'))
  await assert.rejects(() => changePlacement(s, batch, 'undo'))
  await assert.rejects(() => showPlacement(s, { visit: () => calls.push('visit') }, repeat))
  assert.deepEqual(calls, ['board', 'board'])

  // An unrelated active editor blocks navigation away from the edit but
  // doesn't prevent a versioned undo on a different board.
  delete lib.generation
  s.activeBoardDocument.current = { dirty: true, file: board }
  await assert.rejects(() => changePlacement(s, batch, 'undo'))
  s.activeBoardDocument.current.file = { ...board, id: 8 }
  await assert.rejects(() => showPlacement(s, { visit: () => calls.push('visit') }, repeat))
  await changePlacement(s, batch, 'undo')
  assert.deepEqual(calls.slice(2), ['board', 'placeBoardCards'])
})
