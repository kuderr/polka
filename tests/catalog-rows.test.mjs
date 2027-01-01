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

test('sparse tag rows join matching cards once in compact snapshots and named deltas', () => {
  const view = wire()
  view.items = [101, 80, 55, 6, 3].map((id) => [id, ...link.slice(1)])
  view.itemTags = [
    [3, 10],
    [3, 11],
    [55, 1],
    [101, 5],
    [101, 7],
    [101, 21],
  ]
  const decoded = decodeCatalog(view)
  assert.deepEqual(
    decoded.items.map((card) => [card.id, card.tagIds]),
    [
      [101, [5, 7, 21]],
      [80, undefined],
      [55, [1]],
      [6, undefined],
      [3, [10, 11]],
    ]
  )
  assert.equal('itemTags' in decoded, false)
  const delta = decodeCatalog({
    rev: 13,
    delta: true,
    items: [{ id: 101 }, { id: 55 }],
    itemTags: [[55, 99]],
  })
  assert.deepEqual(delta.items, [{ id: 101 }, { id: 55, tagIds: [99] }])
  const removed = decodeCatalog({ rev: 14, delta: true, items: [{ id: 55 }], itemTags: [] })
  assert.deepEqual(removed.items, [{ id: 55 }])
  assert.equal('itemTags' in removed, false)
  assert.deepEqual(decoded.items[2].tagIds, [1])
})

test('malformed, duplicate, dangling and out-of-order memberships cannot attach to another card', () => {
  for (const itemTags of [
    null,
    {},
    [null],
    [[]],
    [[4]],
    [[4, 1, 2]],
    [[4, 0]],
    [[4, -1]],
    [['4', 1]],
    [[4, 1.5]],
    [[4, '1']],
    [[4, Number.MAX_SAFE_INTEGER + 1]],
    [[3, 1]],
    [
      [4, 2],
      [4, 2],
    ],
    [
      [4, 5],
      [4, 4],
    ],
    [
      [4, 1],
      [2, 1],
    ],
  ]) {
    assert.throws(() => decodeCatalog({ rev: 1, items: [{ id: 4 }, { id: 2 }], itemTags }), /itemRows/)
  }
})

test('a negotiated excerpt works in positional and named rows without impersonating a full note', () => {
  const view = wire()
  view.bodyPreview = 2
  const preview = '🪐'.repeat(1024)
  for (const [v, body] of [
    [undefined, { preview, bytes: 8900 }],
    [1, { preview, bytes: 8900 }],
    [2, []],
    [2, { preview: 'too short', bytes: 8900 }],
    [2, { preview: 42, bytes: 8900 }],
    [2, { preview: 'a'.repeat(2049), bytes: 8900 }],
  ]) {
    const bad = wire()
    bad.bodyPreview = v
    bad.items[0][5] = body
    assert.throws(() => decodeCatalog(bad), /itemRows/)
  }
  for (const bytes of [undefined, -1, 0, '4097', 2048, NaN, 4097.5]) {
    const bad = structuredClone(view)
    bad.items[0][5] = { preview, bytes }
    assert.throws(() => decodeCatalog(bad), /itemRows/)
  }
  view.items[0][5] = { preview, bytes: 8900 }
  const [item] = decodeCatalog(view).items
  assert.equal(item.body, preview)
  assert.equal(item.bodyByteLength, 8900)
  assert.equal(item.bodyPartial, true)
  const [update] = decodeCatalog({
    rev: 2,
    delta: true,
    bodyPreview: 2,
    items: [{ id: item.id, body: { preview: 'ж'.repeat(1024), bytes: 4200 } }],
  }).items
  assert.equal(update.bodyByteLength, 4200)
  assert.equal(update.bodyPartial, true)
})
