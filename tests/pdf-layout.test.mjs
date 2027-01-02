import test from 'node:test'
import assert from 'node:assert/strict'
import { pageTrack } from '../src/pdfLayout.ts'
import { maxShelfHeight } from '../src/cardWindow.ts'

test('Continuous PDF pages retain their reading line when a previous page changes height', () => {
  const ordinary = pageTrack(5, 400, 800)
  const mixed = pageTrack(
    5,
    400,
    800,
    new Map([
      [4, 1200],
      [1, 200],
      [2, 600],
      [5, 240],
    ])
  )
  const { page, offset } = ordinary.locate(2600)
  assert.equal(page, 4)
  assert.equal(offset, 0.25)
  assert.equal(mixed.position(page, offset), 1900)
  assert.equal(mixed.position(5), 2800)
  assert.equal(mixed.height, 3200)
  assert.deepEqual(mixed.locate(1900), { first: 3, last: 5, shift: 0, page: 4, offset: 0.25 })
  assert.equal(mixed.locate(2780).page, 5)
  assert.equal(mixed.position(5, mixed.locate(2780).offset), 2780)
  assert.equal(mixed.locate(-25).page, 1)
  assert.equal(mixed.locate(9999).page, 5)
})

test('A thumbnail rail ends at its last row even when all pages fit together', () => {
  const short = pageTrack(3, 700, 140, undefined, false)
  assert.equal(short.height, 700)
  assert.equal(short.locate(0).last, 3)
  const tall = pageTrack(300, 700, 140, undefined, false)
  assert.equal(tall.height, 42000)
  assert.equal(tall.locate(41300).last, 300)
  assert.equal(tall.locate(41300).first, 295)
})

test('A very long PDF stays within CSS limits with a bounded window around the target', () => {
  const large = pageTrack(
    100000,
    580,
    1050,
    new Map([
      [1001, 350],
      [99999, 2800],
    ])
  )
  assert.equal(large.height, maxShelfHeight)
  for (const n of [1, 1000, 1001, 1002, 49000, 99999, 100000]) {
    const y = large.position(n)
    const { first, last, shift, page } = large.locate(y)
    assert.equal(page, n)
    assert.ok(first <= n && last >= n)
    assert.ok(last - first <= 4)
    assert.ok(Math.abs(large.top(n) - shift - y) < 1e-6)
  }
})
