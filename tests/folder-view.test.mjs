import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_FOLDER_MODE,
  canOrderFolder,
  directFolderOrder,
  folderContents,
  folderModeKey,
  folderView,
  readFolderMode,
} from '../src/folderView.ts'
import { ordered, rearrange } from '../src/shelf.ts'

const folders = [
  { id: 4, parent: 2, name: 'Grandchild' },
  { id: 1, parent: 0, name: 'Project' },
  { id: 2, parent: 1, name: 'First' },
  { id: 3, parent: 1, name: 'Second' },
  { id: 5, parent: 1, name: 'Empty' },
  { id: 6, parent: 0, name: 'Other' },
]
const card = (id, folder, title, trashed = 0) => ({ id, folder, title, created: id, trashed })
const items = [
  card(1, 1, 'C'),
  card(2, 1, 'A'),
  card(3, 2, 'D'),
  card(4, 4, 'B'),
  card(5, 1, 'E'),
  card(6, 3, 'Trash', 100),
  card(7, 6, 'Other'),
  card(8, 0, 'Inbox'),
]
const ids = (rows) => rows.map((row) => row.id)

test('folder preferences are local to a library and folder, with a fallback for older clients', () => {
  assert.notEqual(folderModeKey('one', 2), folderModeKey('one', 3))
  assert.notEqual(folderModeKey('one', 2), folderModeKey('two', 2))
  assert.equal(folderModeKey(undefined, 2), undefined)
  assert.equal(folderModeKey('one', 0), undefined)
  assert.equal(readFolderMode('direct'), 'direct')
  assert.equal(readFolderMode('recursive'), 'recursive')
  for (const raw of [null, '', 'false', 'board', 'unknown'])
    assert.equal(readFolderMode(raw), DEFAULT_FOLDER_MODE)
})

test('one pass counts each active descendant in its immediate branch, including empty folders', () => {
  let visits = 0
  const entries = {
    *[Symbol.iterator]() {
      visits++
      yield* items
      yield card(9, 3, 'Second')
    },
  }
  const { cards, direct, childFolders } = folderContents(folders, entries, 1)
  assert.equal(visits, 1)
  assert.deepEqual(ids(cards), [1, 2, 3, 4, 5, 9])
  assert.deepEqual(ids(direct), [1, 2, 5])
  assert.deepEqual(
    childFolders.map(({ folder, count }) => [folder.id, count]),
    [
      [2, 2],
      [3, 1],
      [5, 0],
    ]
  )
})

test('deep unordered branches are traversed without recursion or repeated counts', () => {
  const chain = Array.from({ length: 12_000 }, (_, i) => ({ id: i + 2, parent: i + 1 })).reverse()
  chain.push({ id: 1, parent: 12_001 })
  const result = folderContents(chain, [card(1, 1), card(2, 12_001)], 1)
  assert.deepEqual(ids(result.direct), [1])
  assert.equal(result.childFolders.length, 1)
  assert.equal(result.childFolders[0].count, 1)
})

test('only the direct shelf groups folders, scoped searches return cards and boards use the whole tree', () => {
  const contents = folderContents(folders, items, 1)
  const view = (mode, search, board = false) => folderView(contents, mode, search, board)
  const grouped = view('direct')
  assert.equal(grouped.showFolders, true)
  assert.deepEqual(ids(grouped.source), [1, 2, 5])
  assert.equal(view('recursive').canGroupFolders, true)
  assert.equal(view('recursive').showFolders, false)
  assert.equal(view('recursive').source, contents.cards)
  assert.equal(view('direct', 'library').canGroupFolders, false)
  assert.equal(view('direct', 'library').source, undefined)
  assert.equal(view('direct', 'recursive').source, contents.cards)
  assert.equal(view('recursive', 'direct').source, contents.direct)
  assert.equal(view('direct', 'direct').showFolders, false)
  assert.equal(view('direct', undefined, true).canGroupFolders, false)
  assert.equal(view('direct', undefined, true).source, contents.cards)
  assert.equal(folderView(undefined, 'direct', undefined, false).showFolders, false)
  const leaf = folderView(folderContents(folders, items, 4), 'direct', undefined, false)
  assert.equal(leaf.canGroupFolders, false)
  assert.deepEqual(ids(leaf.source), [4])
})

test('a direct group drag fills just its old slots and undo restores the exact stored order', () => {
  const { cards, direct } = folderContents(folders, items, 1)
  const saved = [1, 3, 2, 4, 5]
  const visible = ids(ordered(direct.slice(), 'manual', saved))
  const next = rearrange(visible, [5, 2], 1, false)
  const result = directFolderOrder(cards, items, next, 'manual', saved)
  assert.deepEqual(result.ids, [2, 3, 5, 4, 1])
  assert.deepEqual(result.undo, saved)
  assert.deepEqual(ids(ordered(cards.slice(), 'manual', result.undo)), [1, 3, 2, 4, 5])
  assert.deepEqual(ids(ordered(direct.slice(), 'manual', result.ids)), next)
})

test('a new order starts in the displayed sort while a saved custom order keeps its hidden slots', () => {
  const { cards, direct } = folderContents(folders, items, 1)
  const next = rearrange(ids(ordered(direct.slice(), 'title')), [5], 2, false)
  const first = directFolderOrder(cards, items, next, 'title')
  assert.deepEqual(first.ids, [5, 4, 2, 3, 1])
  assert.deepEqual(first.undo, [2, 4, 1, 3, 5])
  const saved = [1, 3, 2, 4, 5]
  assert.deepEqual(directFolderOrder(cards, items, next, 'title', saved), {
    ids: [5, 3, 2, 4, 1],
    undo: saved,
  })
  assert.deepEqual(ids(cards), [1, 2, 3, 4, 5])
})

test('new cards sort first, moved and trashed IDs keep their slots, and invalid IDs cannot reach undo', () => {
  const { cards } = folderContents(folders, items, 1)
  const saved = [3, 1, 7, 2, 6, 3, 999]
  const result = directFolderOrder(cards, items, [1, 2, 5], 'manual', saved)
  assert.deepEqual(result.ids, [1, 4, 3, 2, 7, 5, 6])
  assert.deepEqual(result.undo, [3, 1, 7, 2, 6])
  assert.deepEqual(ids(ordered(cards.slice(), 'manual', result.undo)), [5, 4, 3, 1, 2])
  assert.equal(directFolderOrder(cards, items, [1, 2, 999], 'manual', saved), undefined)
})

test('the 200,000 ID server limit covers hidden slots as well as visible cards', () => {
  const full = Array.from({ length: 200_000 }, (_, i) => ({ id: i + 1 }))
  assert.equal(canOrderFolder(full, [1, 2, 3]), true)
  assert.equal(canOrderFolder(full, [200_001]), false)
  assert.equal(canOrderFolder([...full, { id: 200_001 }]), false)
})
