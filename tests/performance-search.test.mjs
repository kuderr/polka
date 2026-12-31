import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChanges, empty, releaseSearchText } from '../src/model.ts'
import { shelfSearch } from '../src/shelfSearch.ts'
import { filterByTagQuery } from '../src/tags.ts'

const shelf = () => ({
  ...empty,
  rev: 1,
  folders: [{ id: 1, parent: 0, name: 'Проект' }],
  tags: [
    { id: 1, name: 'Небо' },
    { id: 2, name: 'Две темы' },
  ],
  items: Array.from({ length: 100 }, (_, i) => ({
    id: 100 - i,
    title: 'Урок ' + i,
    folder: 0,
    url: '',
    body: '',
    description: '',
    filename: '',
  })),
})

test('refinement revisits only possible matches, including incomplete notes', (t) => {
  t.after(releaseSearchText)
  const lib = shelf()
  const [first, second, third] = lib.items
  first.body = 'Ориентир слева'
  second.body = 'Ориентир справа'
  third.body = 'Краткий текст'
  third.bodyPartial = true
  let reads = 0
  Object.defineProperty(lib.items[88], 'folder', {
    get: () => {
      reads++
      return 0
    },
  })
  const search = shelfSearch(lib.items, lib)
  const rows = search('ориен')
  assert.deepEqual(rows, [first, second])
  rows.reverse()
  assert.equal(reads, 1)
  assert.deepEqual(search('ОРИЕНтир'), [first, second])
  assert.deepEqual(search('ориентир с'), [first, second])
  assert.deepEqual(search('ориентир с', new Map([[third.id, new Set(['ориентир', 'с'])]])), [
    first,
    second,
    third,
  ])
  assert.deepEqual(search('ориентир с', new Map()), [first, second])
  assert.equal(reads, 1)
  assert.deepEqual(search('ориентир сп'), [second])
  assert.deepEqual(search('ориентир'), [first, second])
  assert.equal(reads, 2)
})

test('hash signs, edits, Unicode normalization and query clearing agree with a fresh scan', (t) => {
  t.after(releaseSearchText)
  const lib = shelf()
  const [a, b, c, d] = lib.items
  a.title = 'C# урок'
  a.tagIds = [2]
  b.title = 'C# опыт'
  b.tagIds = [1]
  c.title = 'Café Солнце ΟΣΟΣ'
  c.tagIds = [1, 2]
  d.title = 'Ёлка'
  d.folder = 1
  const search = shelfSearch(lib.items, lib)
  const ids = (rows) => rows.map((item) => item.id)
  const source = ids(lib.items)
  for (const q of [
    'C',
    'C#',
    'C# #небо',
    '#"Две темы"',
    '#небо',
    '#небо #нет',
    '#небо #«нет»',
    'Солнце',
    'Солнце #небо',
    'Солнце  #небо  #"Две темы"',
    '#',
    'C#',
    '',
    '  ',
    'ПРО',
    'проект ё',
    'проект ел',
    'елка',
    'ёж',
    'Caf',
    'Cafe',
    'Cafe\u0301',
    'Ο',
    'ΟΣ',
    'ΟΣΟ',
    'ΟΣΟΣ',
    'a'.repeat(513),
    'C#',
  ]) {
    const expected = filterByTagQuery(lib.items, q, lib)
    const actual = search(q)
    assert.deepEqual(ids(actual), ids(expected), q)
    // The shelf sorts in place. Never mutate the source or a cached subset.
    actual.reverse()
    assert.deepEqual(ids(lib.items), source)
  }
})

test('fresh snapshots use replacement, edited and removed rows and current folder names', (t) => {
  t.after(releaseSearchText)
  const lib = shelf()
  const [a, b, c, d] = lib.items
  a.title = 'Ориентир'
  b.bodyPartial = true
  c.folder = 1
  const initial = shelfSearch(lib.items, lib)
  assert.deepEqual(initial('ори'), [a])
  assert.deepEqual(initial('ориентир', new Map([[b.id, new Set(['ориентир'])]])), [a, b])
  const edited = applyChanges(lib, {
    ...lib,
    delta: true,
    rev: 2,
    removed: [a.id],
    items: [
      { ...b, body: 'Обновлено', bodyPartial: false },
      { ...d, body: 'Ориентир' },
    ],
    folders: [{ ...lib.folders[0], name: 'Ориентир' }],
  })
  const next = shelfSearch(edited.items, edited)
  assert.deepEqual(
    next('ориентир').map((item) => item.id),
    [c.id, d.id]
  )
  assert.deepEqual(
    next('обновлено').map((item) => item.id),
    [b.id]
  )
  const reset = shelf()
  assert.deepEqual(shelfSearch(reset.items, reset)('ориентир'), [])
})
