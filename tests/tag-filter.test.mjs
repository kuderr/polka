import test from 'node:test'
import assert from 'node:assert/strict'
import {
  changeCollections,
  readCollections,
  collectionKey,
  materialFilter,
  missingTarget,
  newRule,
} from '../src/collectionRules.ts'
import {
  affectedItems,
  cleanTag,
  countTags,
  filterByTagQuery,
  itemTags,
  matchTags,
  parseTagQuery,
  suggestTagQuery,
  tagKey,
  tagQuery,
  validTag,
} from '../src/tags.ts'

const tags = [
  { id: 1, name: 'Мир' },
  { id: 2, name: 'Свет и туман' },
  { id: 3, name: 'Убрано', trashed: 1 },
  { id: 4, name: 'Café' },
  { id: 5, name: '3D' },
  { id: 6, name: 'Он сказал "да" \\ и ушёл' },
]
const items = [
  { id: 1, title: 'Туман', body: '', tagIds: [1, 2] },
  { id: 2, title: 'Туман #мир', body: '#Свет', tagIds: [2] },
  { id: 3, title: 'Свет', body: 'Туман', tagIds: [1, 3] },
  { id: 4, title: 'Материал', body: '#мир туман', tagIds: [3] },
  { id: 5, title: 'Код C#', body: '' },
].map((item) => ({ description: '', url: '', filename: '', folder: 0, kind: 'note', ...item }))

test('Tag labels retain display spelling, use Unicode normalization and count code points', () => {
  assert.equal(cleanTag('  #  Мир  '), 'Мир')
  assert.equal(tagKey(' #ＣＡＦＥ\u0301 '), tagKey('Café'))
  assert.ok(validTag('🙂'.repeat(100)))
  assert.ok(!validTag('🙂'.repeat(101)))
  for (const name of ['#', '', 'test\nname', '# #name']) assert.ok(!validTag(cleanTag(name)))
})

test('Only explicit tag tokens narrow text search, including quoted names and literal # in URLs and code', () => {
  for (const tag of tags.filter((t) => !t.trashed))
    assert.deepEqual(parseTagQuery(tagQuery(tag.name), tags), { ids: [tag.id], text: '', missing: false })
  assert.deepEqual(
    parseTagQuery(' #мир урок  #"Свет и туман" #МИР   C# https://example.test/x#fragment ', tags),
    {
      ids: [1, 2],
      text: 'урок C# https://example.test/x#fragment',
      missing: false,
    }
  )
  assert.deepEqual(parseTagQuery('#ＣＡＦＥ\u0301 #３Ｄ', tags), { ids: [4, 5], text: '', missing: false })
  assert.deepEqual(parseTagQuery('#мир', undefined), { ids: [], text: '#мир', missing: false })
  const matches = (query) => filterByTagQuery(items, query, { tags, folders: [] }).map((i) => i.id)
  assert.deepEqual(matches('#мир туман'), [1, 3])
  assert.deepEqual(matches('#мир #"Свет и туман"'), [1])
  assert.deepEqual(matches('#незнакомый туман'), [])
  assert.deepEqual(matches('#Убрано'), [])
  assert.deepEqual(matches('C#'), [5])
})

test('Suggestions complete the final token, quote spaces, exclude deleted and already selected tags', () => {
  assert.equal(suggestTagQuery('Урок #мир #све', tags)[0].query, 'Урок #мир #"Свет и туман" ')
  assert.equal(suggestTagQuery('Урок #"Свет и', tags)[0].query, 'Урок #"Свет и туман" ')
  assert.deepEqual(suggestTagQuery('#МИР #мир', tags), [])
  assert.deepEqual(suggestTagQuery('C#', tags), [])
  assert.deepEqual(suggestTagQuery('https://example.test/#', tags), [])
  assert.deepEqual(
    suggestTagQuery('#', tags).map(({ tag }) => tag.id),
    [1, 2, 4, 5, 6]
  )
})

test('Any, all, untagged and compact summaries ignore removed memberships and keep incoming order', () => {
  const match = (mode, ids) => items.filter(matchTags({ mode, ids }, tags)).map((i) => i.id)
  assert.deepEqual(match('all', [1, 2]), [1])
  assert.deepEqual(match('any', [1, 2]), [1, 2, 3])
  assert.deepEqual(match('untagged', []), [4, 5])
  assert.deepEqual(match('all', []), [1, 2, 3, 4, 5])
  assert.deepEqual(
    itemTags(items[2], tags).map((tag) => tag.id),
    [1]
  )
  assert.deepEqual(
    [...countTags(items, tags)],
    [
      [1, 2],
      [2, 2],
    ]
  )
  assert.deepEqual(items[2].tagIds, [1, 3])
})

test('Bulk previews count changed cards once across mixed memberships', () => {
  const both = { ids: [1, 2], names: [] }
  assert.equal(affectedItems(items, both, true), 3)
  assert.equal(affectedItems(items, both, false), 4)
  assert.equal(affectedItems(items, { ids: [], names: ['Новый'] }, false), 5)
  assert.equal(affectedItems(items, { ids: [], names: [] }, false), 0)
})

test('Completions prioritize exact matches and prefixes over unrelated substrings', () => {
  const similar = [
    { id: 1, name: 'Другая тема' },
    { id: 2, name: 'Мировой' },
    { id: 3, name: 'Мир' },
  ]
  assert.deepEqual(
    suggestTagQuery('#м', similar).map(({ tag }) => tag.id),
    [2, 3, 1]
  )
  assert.deepEqual(
    suggestTagQuery('#мир', similar).map(({ tag }) => tag.id),
    [3, 2]
  )
})

test('A saved filter retains only explicit constraints and resolves renamed tags by ID', () => {
  const criteria = newRule({ type: 'folder', id: 41 }, 'image', { mode: 'any', ids: [1, 2] }, false)
  const rule = { ...criteria, name: 'Warm light', id: 81, version: 12, addedDays: 7 }
  assert.deepEqual(materialFilter(rule, 'Europe/Paris', 123), {
    folder: 41,
    include_subfolders: false,
    kind: 'image',
    tag_mode: 'any',
    tag_ids: [1, 2],
    added_days: 7,
    time_zone: 'Europe/Paris',
    as_of_ms: 123,
  })
  const folders = [{ id: 41, name: 'Renamed' }]
  assert.equal(
    missingTarget(rule, { folders, tags: tags.map((t) => ({ ...t, name: 'New tag ' + t.id })) }),
    undefined
  )
  assert.equal(missingTarget(rule, { folders: [], tags }), 'folder')
  assert.equal(missingTarget(rule, { folders, tags: tags.slice(1) }), 'tag')
  const inbox = newRule({ type: 'inbox', id: 0 }, '', { mode: 'untagged', ids: [] }, true)
  assert.deepEqual(materialFilter(inbox, 'UTC', 0), { folder: 0, tag_mode: 'untagged', tag_ids: [] })
  const all = newRule({ type: 'all', id: 0 }, '', { mode: 'all', ids: [] }, false)
  assert.deepEqual(materialFilter(all, 'UTC', 0), { tag_mode: 'any', tag_ids: [] })
})

test('Device rules preserve IDs and unrelated edits, reject stale writes and never accept damaged filters', () => {
  const a = {
    ...newRule({ type: 'all', id: 0 }, 'note', { mode: 'all', ids: [1, 2] }, true),
    name: 'One',
    id: 11,
    version: 1,
  }
  const b = { ...a, id: 12, name: 'Two' }
  const edited = { ...a, version: 2, name: 'New', addedDays: 7 }
  const initial = changeCollections([b], undefined, a)
  assert.deepEqual(readCollections(JSON.stringify(initial)), [b, a])
  assert.deepEqual(changeCollections(initial, a, edited), [b, edited])
  assert.equal(changeCollections(initial, undefined, a), undefined)
  assert.equal(changeCollections([edited], a, edited), undefined)
  assert.equal(changeCollections([edited], a, undefined), undefined)
  assert.deepEqual(changeCollections([b, edited], edited, undefined), [b])
  assert.notEqual(collectionKey('first'), collectionKey('second'))
  assert.deepEqual(readCollections(null), [])
  for (const broken of [
    'oops',
    'null',
    '[null]',
    JSON.stringify([a, a]),
    ...[
      { requiresNewerClient: true },
      { tags: { mode: 'any', ids: [1], except: [2] } },
      { folder: -2 },
      { tags: undefined },
      { tags: { mode: 'any', ids: [1, 1] } },
      { tags: { mode: 'untagged', ids: [1] } },
      { kind: 'other' },
      { addedDays: 8 },
    ].map((fields) => JSON.stringify([{ ...a, ...fields }])),
  ])
    assert.equal(readCollections(broken), undefined)
})
