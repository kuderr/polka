import test from 'node:test'
import assert from 'node:assert/strict'
import { cardWindow, maxShelfHeight } from '../src/cardWindow.ts'

test('the card window maps scroll positions and keyboard targets to the same rows', () => {
  for (const [count, cols, stride] of [
    [121, 2, 275],
    [2003, 7, 303.5],
    [100000, 1, 430.46845],
    [100000, 1, 350.483],
    [100000, 3, 291.95],
    [100000, 1, 75],
    [400001, 5, 305.8],
  ]) {
    const height = 800
    const layout = cardWindow(count, cols, stride, height)
    const length = Math.ceil(count / cols) * stride
    const extent = Math.min(length, maxShelfHeight)
    let previous
    const positions = [0, 80, 900, 12000, extent * 0.72, extent - height, extent * 0.18]
    for (let i = 0; i < 2000; i++) positions.push(((extent - height) * i) / 1999)
    for (const y of positions) {
      if (y > extent - height) continue
      const shift = layout.offset(y)
      assert.ok(shift >= 0 && shift <= layout.overflow)
      const logical = y + shift
      const view = layout.range(logical, previous)
      const before = view.before - shift
      const after = view.after - view.overflow + shift
      const rows = Math.ceil((view.end - view.start) / cols)
      assert.ok(before >= -1e-6 && after >= -1e-6)
      assert.ok(Math.abs(before + rows * stride + after - extent) < 1e-6)
      assert.ok(before <= y + 0.01 && before + rows * stride >= y + height - 0.01)
      assert.ok(view.end - view.start <= 160)
      if (y === 0) assert.equal(view.start, 0)
      if (y === extent - height) assert.equal(view.end, count)
      previous = view
    }
    for (const index of [0, 5, Math.floor(count * 0.33), Math.floor(count * 0.65), count - 2, count - 1]) {
      const expected = Math.floor(index / cols) * stride
      const y = layout.positionFor(index, 92)
      assert.ok(Math.abs(y + layout.offset(y) + 92 - expected) < 1e-6)
      const view = layout.range(y + layout.offset(y))
      assert.ok(view.start <= index && view.end > index)
    }
  }
})

test('normal scroll steps reuse the same card nodes across the compression boundary', () => {
  for (const count of [10000, 100000]) {
    const layout = cardWindow(count, 1, 350, 800)
    const start = layout.range(0)
    assert.equal(layout.range(700, start), start)
    const y = layout.positionFor(Math.floor(count / 2), 76)
    const middle = layout.range(y + layout.offset(y))
    assert.equal(layout.range(y + 100 + layout.offset(y + 100), middle), middle)
    assert.equal(layout.offset(0), 0)
    assert.equal(layout.offset(Math.min(count * 350, maxShelfHeight) - 800), layout.overflow)
  }
})
