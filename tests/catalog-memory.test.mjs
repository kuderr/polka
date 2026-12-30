import test from 'node:test'
import assert from 'node:assert/strict'
import { empty, applyChanges, filterItems, releaseSearchText } from '../src/model.ts'

test('catalog deltas preserve order, reference identity and deletion semantics', () => {
  let seed = 913
  const random = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n
  for (let iteration = 0; iteration < 400; iteration++) {
    const ids = Array.from({ length: random(170) }, (_, i) => 500 - i)
    const base = Object.freeze(ids.filter(() => random(3) > 0).map((id) => ({ id, title: 'before' })))
    const items = Object.freeze(
      iteration % 3 === 0
        ? [{ id: random(200) + 310, title: 'changed' }]
        : ids.filter(() => random(4) === 0).map((id) => ({ id, title: 'changed' }))
    )
    const removed = iteration % 2 === 0 ? ids.filter(() => random(4) === 0) : []
    const state = { ...empty, items: base }
    const next = { ...state, rev: 7, items, removed, delta: true }
    const expected = new Map(base.map((item) => [item.id, item]))
    for (const id of removed) expected.delete(id)
    for (const item of items) expected.set(item.id, item)
    const sorted = [...expected.values()].sort((a, b) => b.id - a.id)
    const updated = applyChanges(state, next)
    assert.equal(updated.rev, 7)
    assert.equal(updated.items.length, sorted.length)
    for (let i = 0; i < sorted.length; i++) assert.equal(updated.items[i], sorted[i])
    assert.equal('removed' in updated, false)
    assert.equal('delta' in updated, false)
    if (!removed.length && !items.length) assert.equal(updated.items, base)
    assert.equal(applyChanges(state, state), state)
  }
})

test('normalization is reused during typing and released on idle and suspension', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.after(releaseSearchText)
  let reads = 0
  const record = {
    folder: 0,
    get title() {
      reads++
      return 'Ёлка'
    },
  }
  function search() {
    assert.equal(filterItems([record], 'елка', []).length, 1)
  }
  search()
  t.mock.timers.tick(25000)
  search()
  t.mock.timers.tick(6000)
  search()
  assert.equal(reads, 1)
  t.mock.timers.tick(30001)
  search()
  assert.equal(reads, 2)
  releaseSearchText()
  search()
  assert.equal(reads, 3)
})

test('long documents are searchable without caching a duplicate of their text', (t) => {
  t.after(releaseSearchText)
  let reads = 0
  const record = {
    folder: 0,
    get body() {
      reads++
      return 'x'.repeat(32768) + 'Финал'
    },
  }
  for (let n = 0; n < 2; n++) assert.equal(filterItems([record], 'финал', []).length, 1)
  assert.equal(reads, 2)
})
