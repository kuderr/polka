import test from 'node:test'
import assert from 'node:assert/strict'
import { cardDocument } from '../src/cardDocument.ts'
import { cardReference, markdown } from '../src/markdown.ts'

const card = { id: 8, title: 'Первый класс C++', body: '', url: '' }

test('a full Markdown file preserves the original body and only the selected public fields', () => {
  const url = 'https://example.org/class(v2)?lang=ru&t=40#demo'
  const body = [
    '1. Read  ',
    '2. Practice',
    '3. Check',
    '',
    '- [X] One',
    '- [ ] Two',
    '~~~text',
    '- [x] Literal',
    '~~~',
    '## Resources',
    '- [first](https://example.org/1)',
    '- [first](https://example.org/1)',
    '',
    '',
  ].join('\r\n')
  const item = {
    ...card,
    body,
    url,
    description: 'private preview',
    attachment: 'local attachment hash',
    cover: '/private/cover.jpg',
    filename: 'local-filename.pdf',
  }
  const header = '# Первый класс C++\n\n<' + url + '>\n\n'
  assert.deepEqual(cardDocument(item), {
    name: 'Первый класс C++.md',
    text: header + body,
    sensitive: false,
    omitted: false,
  })
  assert.equal(cardDocument(item, ['Свет', 'Advanced 3D']).text, header + '#Свет · #Advanced 3D\n\n' + body)
  assert.equal(cardDocument(card).text, '# Первый класс C++\n')
  assert.equal(cardDocument({ ...card, url }).text, header.slice(0, -1))
  assert.equal(cardDocument({ ...card, body }).text, '# Первый класс C++\n\n' + body)
  assert.throws(() => cardDocument({ ...card, body, bodyPartial: true }))
  assert.equal(markdown([item]), '- [Первый класс C++](https://example.org/class%28v2%29?lang=ru&t=40#demo)')
})

test('filenames are safe on desktop and stay within the UTF-8 limit without splitting a code point', () => {
  const name = (title) => cardDocument({ ...card, title }).name
  for (const title of [
    '..',
    'NUL',
    'con.txt',
    'LPT¹.md',
    'aux',
    '...  ',
    'COM9.',
    'prn .file',
    'Secret: abc',
  ])
    assert.equal(name(title), 'Polka-8.md')
  assert.equal(name('../Résumé / 音楽?\u202e.md'), 'Résumé 音楽.md')
  assert.equal(name('Lesson.MD'), 'Lesson.md')
  const long = '学' + '🎨'.repeat(240)
  const file = cardDocument({ ...card, title: long })
  assert.equal(file.name, '学' + '🎨'.repeat(49) + '.md')
  assert.ok(Buffer.byteLength(file.name) <= 203)
  assert.equal(file.text, '# ' + long + '\n')
})

test('sensitive notes are flagged without silent rewrites, private sources are omitted', () => {
  for (const url of [
    'file:///path/to/source',
    'http://localhost:5000/api/media',
    'http://127.0.0.1/api/media',
    'https://example.org/#pass=demo',
    'https://example.org/?%63lip=demo',
    'https://example.org/?expires=42&signature=demo',
    'https://user:pass@example.org',
    'https://vimeo.com/123456/secret',
    'https://example.org/?session_id=1234',
    'javascript:open()',
  ]) {
    const file = cardDocument({ ...card, url })
    assert.equal(file.text, '# Первый класс C++\n')
    assert.ok(file.omitted)
    if (url.startsWith('http') || url.startsWith('file:')) {
      const body = 'See <' + url + '>'
      const original = cardDocument({ ...card, body })
      assert.ok(original.sensitive, url)
      assert.ok(original.text.endsWith(body))
    }
  }
  const body = '[private link](https://example.org/?token=demo)'
  const file = cardDocument({ ...card, body })
  assert.ok(file.sensitive)
  assert.ok(file.text.endsWith(body))
  assert.ok(cardDocument(card, ['Secret: personal']).sensitive)
  assert.equal(
    cardDocument({ ...card, title: '<script>\n## not a heading' }).text,
    '# \\<script\\> \\#\\# not a heading\n'
  )
})

test('an agent reference uses an opaque library generation and the exact optional occurrence', () => {
  const generation = 'abcd'.repeat(8)
  const anchor = { board: 3, node: 'lesson-1_2' }
  const plain = 'Polka · library_id=' + generation + ' · material_id=8'
  assert.equal(cardReference(generation, 8), plain)
  assert.equal(cardReference(generation, 8, anchor), plain + ' · board_id=3 · node_id=lesson-1_2')
  for (const invalid of ['', undefined, 'https://localhost', 'a'.repeat(64), 'library with spaces'])
    assert.equal(cardReference(invalid, 8), undefined)
  for (const invalid of [0, -1, 0.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(cardReference(generation, invalid), undefined)
    assert.equal(cardReference(generation, 8, { ...anchor, board: invalid }), undefined)
  }
  for (const node of ['', undefined, null, 'a/b', '\n', 'x'.repeat(73), 'e'.repeat(64), 'ghp_abcdefghij'])
    assert.equal(cardReference(generation, 8, { ...anchor, node }), undefined)
})
