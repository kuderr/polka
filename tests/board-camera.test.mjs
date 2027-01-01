import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraRequests } from '../src/board/cameraRequests.ts'

const min = 0.001,
  max = 3.5

test('rapid zoom uses the intended target rather than intermediate rendered frames', () => {
  const requests = cameraRequests()
  let target
  for (let i = 0; i < 5; i++) {
    target = requests.zoom(1, 0.8 + i * 0.01, min, max)
    requests.begin(target)
  }
  assert.ok(Math.abs(target - 0.8 * 1.24 ** 5) < 1e-12)
  target = requests.zoom(-1, 1, min, max)
  requests.begin(target)
  assert.ok(Math.abs(target - 0.8 * 1.24 ** 4) < 1e-12)
})

test('an interrupted completion cannot clear a newer zoom target', () => {
  const requests = cameraRequests()
  const old = requests.begin(1.24)
  const latest = requests.begin(1.24 ** 2)
  requests.finish(old)
  assert.equal(requests.current(old), false)
  assert.equal(requests.current(latest), true)
  assert.ok(Math.abs(requests.zoom(-1, 0.3, min, max) - 1.24) < 1e-12)
  requests.finish(latest)
  assert.equal(requests.zoom(1, 0.5, min, max), 0.62)
})

test('gestures and unrelated camera commands invalidate reveal identity and pending zoom', () => {
  const requests = cameraRequests()
  const reveal = requests.begin()
  const zoom = requests.begin(2)
  assert.equal(requests.current(reveal), false)
  requests.begin()
  requests.finish(zoom)
  assert.equal(requests.current(zoom), false)
  assert.equal(requests.zoom(1, 0.5, min, max), 0.62)
})

test('a pan resets zoom before an interrupted completion and a new burst', () => {
  const requests = cameraRequests()
  const interrupted = requests.begin(1.24 ** 3)
  requests.begin()
  const rendered = 1.06109
  const target = requests.zoom(1, rendered, min, max)
  assert.equal(target, rendered * 1.24)
  const next = requests.begin(target)
  requests.finish(interrupted)
  assert.equal(requests.current(next), true)
  assert.equal(requests.zoom(1, rendered, min, max), target * 1.24)
})

test('zoom clamps the intended target and reset is exactly 100 percent', () => {
  const requests = cameraRequests()
  requests.begin(max)
  assert.equal(requests.zoom(1, 1, min, max), max)
  requests.begin(min)
  assert.equal(requests.zoom(-1, 1, min, max), min)
  assert.equal(requests.zoom(0, 0.3, min, max), 1)
})
