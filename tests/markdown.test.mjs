import test from 'node:test'
import assert from 'node:assert/strict'
import { markdown } from '../src/markdown.ts'

const notes = [
  { id: 1, title: 'One [link] & \\2', url: 'https://example.test/lesson(2)?more=1&last=2#p' },
  { id: 2, title: 'My **note**\n <a> / 字', url: '', body: 'private text', attachment: 'private-file' },
  { id: 3, title: 'Removed', url: 'https://example.test/removed', trashed: 1 },
  { id: 4, title: 'Local', url: 'file:///users/name/private' },
  { id: 5, title: 'Credentials', url: 'https://user:pass@private.example/' },
]
const first = String.raw`[One \[link\] \& \\2](https://example.test/lesson%282%29?more=1&last=2#p)`
const second = String.raw`My \*\*note\*\* \<a\> / 字`
test('Markdown contains only visible titles and HTTP(S) links in shelf order', () => {
  assert.equal(markdown(notes), ['- ' + first, '- ' + second, '- Local', '- Credentials'].join('\n'))
  assert.equal(markdown([]), '')
  assert.equal(
    markdown([{ title: '[go](javascript:open)', url: 'javascript:open' }]),
    '- \\[go\\](javascript:open)'
  )
})
test('a study list preserves order, status and skips trashed or missing items', () => {
  assert.equal(
    markdown(notes, [{ item: 2, done: 1 }, { item: 3 }, { item: 9 }, { item: 1, done: 0 }]),
    '- [x] ' + second + '\n- [ ] ' + first
  )
  assert.equal(markdown(notes, []), '')
})
test('share does not expose recognized access links or credentials in titles', () => {
  const token = 'x'.repeat(60)
  const base = 'https://example.test/a'
  for (const param of [
    '#clip=',
    '?X-Amz-Signature=',
    '?sig=',
    '?api_key=',
    '?%74oken=',
    '?%63lip=',
    '?%2563lip=',
    '?X-Amz-Credential=',
    '?apiKey=',
    '?v=1&KEY=',
  ]) {
    const url = base + param + token
    assert.equal(markdown([{ title: 'Private link', url }]), '- Private link')
    assert.equal(markdown([{ title: 'Web ' + url, url }]), '- …')
  }
  assert.equal(markdown([{ title: 'password = 435', url: '' }]), '- …')
  assert.equal(markdown([{ title: 'Secret: demo', url: '' }]), '- …')
  assert.equal(markdown([{ title: 'Demo · Secret: ' + token, url: '' }]), '- …')
  assert.equal(
    markdown([{ title: 'The Secret: A video tutorial', url: '' }]),
    '- The Secret: A video tutorial'
  )
  assert.equal(markdown([{ title: '2026', url: base }]), '- [2026](' + base + ')')
  assert.equal(markdown([{ title: 'a'.repeat(64), url: '' }]), '- …')
})
