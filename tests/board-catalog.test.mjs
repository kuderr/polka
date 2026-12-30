import assert from 'node:assert/strict'
import test from 'node:test'
import { boardCatalog, boardGroups, favoriteBoardIds } from '../src/boardCatalog.ts'

const ids = (entries) => entries.map(({ board }) => board.id)

test('favorite preferences ignore invalid JSON, removed boards, duplicate IDs and mistyped values', () => {
  const valid = new Set([1, 2, 3])
  for (const raw of [null, '', '[1,', 'null', 'true', '1', '{"id":1}']) {
    assert.deepEqual(favoriteBoardIds(raw, valid), new Set())
  }
  const stars = favoriteBoardIds('[3, 9, "2", 3, null, [2], 1]', valid)
  assert.deepEqual(stars, new Set([1, 3]))
  stars.delete(1)
  assert.deepEqual(valid, new Set([1, 2, 3]))
})

test('localized roots and full folder paths distinguish boards with the same title', () => {
  const folders = [
    { id: 2, name: 'Été', parent: 1 },
    { id: 1, name: 'Проект', parent: 0 },
  ]
  const boards = [0, -1, 1, 2].map((scope, index) => ({ id: index + 1, scope, name: 'Съёмка' }))
  const entries = boardCatalog(boards, folders, 'Tous les éléments', 'Réception', 'fr')
  const locations = new Map(entries.map(({ board, parent }) => [board.scope, parent]))
  assert.deepEqual(
    locations,
    new Map([
      [0, 'Tous les éléments'],
      [-1, 'Réception'],
      [1, 'Проект'],
      [2, 'Проект › Été'],
    ])
  )
  const search = (query) => boardGroups(entries, new Set(), query, 1)
  assert.deepEqual(ids(search(' ÉTE\u0301  \t СЪЕМ  проек ').others), [4])
  assert.deepEqual(ids(search('récep').others), [2])
  assert.deepEqual(ids(search('éléments').others), [1])
  assert.deepEqual(search('СЪЁМКА отсутствует'), { favorites: [], local: [], others: [] })
})

test('board order compares numbers in names, then folders, then IDs, without reordering the library', () => {
  const folders = [
    { id: 1, parent: 0, name: 'Set 10' },
    { id: 2, parent: 0, name: 'Set 2' },
  ]
  const boards = [
    { id: 2, scope: 2, name: 'Scene 10' },
    { id: 1, scope: 1, name: 'Scene 2' },
    { id: 4, scope: 2, name: 'SCENE 2' },
    { id: 3, scope: 2, name: 'Scene 2' },
    { id: 5, scope: 1, name: 'Scene 1' },
  ]
  const original = structuredClone(boards)
  const entries = boardCatalog(boards, folders, 'All', 'Inbox', 'en')
  assert.deepEqual(ids(entries), [5, 3, 4, 1, 2])
  assert.deepEqual(boards, original)
  const { favorites, local, others } = boardGroups(entries, new Set([2, 5]), ' \n ', 2)
  assert.deepEqual(ids(favorites), [5, 2])
  assert.deepEqual(ids(local), [3, 4])
  assert.deepEqual(ids(others), [1])
  const filtered = boardGroups(entries, new Set([2, 5]), 'set 10', 2)
  assert.deepEqual(ids(filtered.favorites), [5, 2])
  assert.deepEqual(ids(filtered.others), [1])
  assert.deepEqual(filtered.local, [])
})

test('a missing or cyclic ancestor does not hide a board or repeat its folder in the path', () => {
  const folders = [
    { id: 1, name: 'A', parent: 2 },
    { id: 2, name: 'B', parent: 1 },
    { id: 3, name: 'C', parent: 99 },
  ]
  const boards = [1, 2, 3, 99].map((scope) => ({ id: scope, scope, name: 'Notes' }))
  const entries = boardCatalog(boards, folders, 'All', 'Inbox', 'en')
  assert.deepEqual(
    new Map(entries.map(({ board, parent }) => [board.id, parent])),
    new Map([
      [1, 'B › A'],
      [2, 'A › B'],
      [3, 'C'],
      [99, ''],
    ])
  )
})
