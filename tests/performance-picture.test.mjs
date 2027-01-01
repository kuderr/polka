import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pictureLines } from '../src/board/pictureText.ts'

const units = (s) => Array.from(s).length

test('PNG text retains whole words, hard line breaks and supplementary characters', () => {
  assert.deepEqual(pictureLines('Общий урок для двух тем', 11, 3, units), ['Общий урок', 'для двух', 'тем'])
  assert.deepEqual(pictureLines('A\n\nB 🧊', 12, 4, units), ['A', '', 'B 🧊'])
  assert.deepEqual(pictureLines('資料と図面の構成', 3, 3, units), ['資料と', '図面の', '構成'])
  assert.deepEqual(pictureLines('🧊🧊🧊🧊', 3, 1, units), ['🧊🧊…'])
  assert.deepEqual(pictureLines('https://example.test/a', 8, 2, units), ['https://', 'example…'])
  assert.deepEqual(pictureLines('A', 0, 1, units), ['A'])
  assert.deepEqual(pictureLines('', 10, 4, units), [])
})

test('PNG export stops at the last visible line and bounds measurements for long notes', () => {
  let calls = 0
  let longest = 0
  const lines = pictureLines('🙂'.repeat(100000), 32, 4, (s) => {
    calls++
    longest = Math.max(longest, s.length)
    return units(s)
  })
  assert.deepEqual(lines, [...Array(3).fill('🙂'.repeat(32)), '🙂'.repeat(31) + '…'])
  assert.ok(calls < 40, 'Expected fewer than 40 calls to measureText, got ' + calls)
  assert.ok(longest <= 128, 'Hidden text must stay out of measureText')
})
