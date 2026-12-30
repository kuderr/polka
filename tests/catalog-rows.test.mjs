import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeCatalog } from '../src/catalogRows.ts'

const keys = [
  'id',
  'folder',
  'kind',
  'title',
  'url',
  'body',
  'description',
  'filename',
  'attachment',
  'cover',
  'size',
  'state',
  'created',
  'updated',
  'trashed',
  'manual',
  'originalCover',
]
const link = [
  4,
  2,
  'link',
  'Текст 🧊',
  'https://example.org/',
  'Line 1\n"Line 2"',
  'Description',
  '',
  '',
  'cover',
  0,
  'ready',
  100,
  200,
  0,
  3,
  'original',
]
const wire = () => ({
  rev: 12,
  instance: 'example',
  itemRows: 1,
  itemColumns: keys.slice(),
  items: [link.slice()],
})

test('the first catalog decodes all fields in place and preserves shelf order and metadata', () => {
  const response = wire()
  response.items.push(
    [3, 0, 'note', 'N', '', 'Body', '', '', '', '', 0, 'pending', 100, 101, 0, 0, ''],
    [
      2,
      0,
      'image',
      'I',
      '',
      '',
      '',
      'image.png',
      'file',
      'image',
      42,
      'fetching',
      102,
      103,
      0,
      1,
      'original',
    ],
    [1, 0, 'file', 'F', '', '', '', 'lesson.pdf', 'hash', '', 99, 'missing', 104, 105, 1, 0, '']
  )
  const before = response.items
  const expected = before.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i]])))
  const decoded = decodeCatalog(response)
  assert.equal(decoded.items, before)
  assert.deepEqual(decoded, { rev: 12, instance: 'example', items: expected })
  const empty = wire()
  empty.items = []
  assert.deepEqual(decodeCatalog(empty), { rev: 12, instance: 'example', items: [] })
})

test('older servers returning named cards need no second request or conversion', () => {
  const original = { rev: 4, items: [{ id: 7, title: 'Older card' }] }
  const item = original.items[0]
  assert.equal(decodeCatalog(original), original)
  assert.equal(original.items[0], item)
})

test('unsupported versions, incorrect column names and malformed positional rows are refused', () => {
  for (const change of [
    (data) => delete data.itemColumns,
    (data) => delete data.itemRows,
    (data) => {
      delete data.itemRows
      delete data.itemColumns
    },
    (data) => (data.itemRows = 2),
    (data) => (data.delta = true),
    (data) => data.itemColumns.reverse(),
    (data) => (data.itemColumns[3] = '__proto__'),
    (data) => data.itemColumns.pop(),
    (data) => delete data.items,
    (data) => data.items[0].pop(),
    (data) => (data.items[0][0] = '4'),
    (data) => (data.items[0][2] = 'unknown'),
    (data) => (data.items[0][5] = null),
    (data) => (data.items[0][11] = 'unknown'),
    (data) => (data.items[0] = {}),
  ]) {
    const data = wire()
    change(data)
    assert.throws(() => decodeCatalog(data), /itemRows/)
  }
})
