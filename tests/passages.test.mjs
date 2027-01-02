import test from 'node:test'
import assert from 'node:assert/strict'
import { passageMatcher } from '../src/passages.ts'

function passages(text, query) {
  const ranges = passageMatcher(query)(text)
  const result = []
  for (let i = 0; i < ranges.length; i += 2) result.push(text.slice(ranges[i], ranges[i + 1]))
  return result
}

test('Passages preserve original text after NFC, lowercase expansion and emoji', () => {
  const text = '🌘 Е\u0308жик, Café, I\u0307, ёжик, Cafe\u0301. 👩‍💻'
  assert.deepEqual(passages(text, 'ёжик CAFÉ i 👩'), [
    'Е\u0308жик',
    'Café',
    'I\u0307',
    'ёжик',
    'Cafe\u0301',
    '👩‍💻',
  ])
  assert.deepEqual(passageMatcher('СУМЕРКИ')('🌘 Е\u0308жик. Сумерки'), [10, 17])
  assert.deepEqual(passages('ΟΣ ος', 'ος'), ['ΟΣ', 'ος'])
  assert.deepEqual(passages('가가', '가'), ['가', '가'])
  assert.deepEqual(passages('İİ', 'i \u0307'), ['İ', 'İ'])
  assert.deepEqual(passages('가İ', '가 i'), ['가', 'İ'])
  assert.deepEqual(passages('👍🏼 🇯🇵', '👍 🇯'), ['👍🏼', '🇯🇵'])
})

test('Literal words count once per non-overlapping occurrence, longest first at a shared start', () => {
  assert.deepEqual(passages('Туман и туманы. *[ x.*', 'тум ТУМАН туман *[ x.*'), [
    'Туман',
    'туман',
    '*[',
    'x.*',
  ])
  assert.deepEqual(passages('aaaa', 'aa aaa a'), ['aaa', 'a'])
  assert.deepEqual(passages('Ничего', '  '), [])
  assert.deepEqual(passages('Ничего', '[a-z]{3}'), [])
})
