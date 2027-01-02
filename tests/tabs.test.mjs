import test from 'node:test'
import assert from 'node:assert/strict'
import { all, empty } from '../src/model.ts'
import { boardLocation, catalog, closeTab, keyOf, openTab, reconcile, startTabs } from '../src/tabs/places.ts'

const folder = (id) => ({ type: 'folder', id })
const board = (id, scope = 1) => boardLocation({ id, scope })
const lib = {
  ...empty,
  folders: [
    { id: 1, parent: 0, name: 'Spring' },
    { id: 2, parent: 0, name: 'Summer' },
    { id: 3, parent: 1, name: 'Forest' },
    { id: 4, parent: 2, name: 'Forest' },
  ],
  boards: [
    { id: 1, name: 'Light', scope: 3 },
    { id: 2, name: 'Light', scope: 4 },
  ],
}
const order = (tabs) => tabs.open.map(({ to }) => keyOf(to))
const active = (tabs) => tabs.open.find(({ to }) => keyOf(to) === tabs.recent[0])

test('Explicit opening keeps one tab per ID, returns to the most recent place and restores in order', () => {
  let tabs = startTabs(all)
  assert.equal(openTab(tabs, all), tabs)
  assert.equal(closeTab(tabs, 'all:0'), tabs)
  tabs = openTab(tabs, folder(1), 'start')
  tabs = openTab(tabs, board(1), 'folder state')
  tabs = openTab(tabs, board(2), 'first camera')
  tabs = openTab(tabs, folder(1), 'second camera')
  assert.deepEqual(order(tabs), ['all:0', 'folder:1', 'board:1', 'board:2'])
  assert.equal(active(tabs).state, 'folder state')
  tabs = closeTab(tabs, 'board:1')
  assert.equal(active(tabs).state, 'folder state')
  tabs = closeTab(tabs, 'folder:1', 'new search')
  assert.equal(active(tabs).state, 'second camera')
  assert.deepEqual(
    tabs.closed.map((item) => item.state),
    ['new search', 'first camera']
  )
  tabs = openTab(tabs, tabs.closed[0].to, 'next camera', 'restore')
  assert.equal(active(tabs).state, 'new search')
  tabs = openTab(tabs, tabs.closed[0].to, 'new search', 'restore')
  assert.equal(active(tabs).state, 'first camera')
  assert.deepEqual(order(tabs), ['all:0', 'folder:1', 'board:1', 'board:2'])
  assert.equal(tabs.closed.length, 0)
})

test('Background open, in-place navigation, deletion and manual revisits never revive a stale tab', () => {
  let tabs = openTab(startTabs(all), board(1), undefined, 'background')
  assert.equal(openTab(tabs, board(1), undefined, 'background'), tabs)
  assert.equal(tabs.recent[0], 'all:0')
  tabs = reconcile(tabs, lib, folder(2))
  assert.deepEqual(order(tabs), ['folder:2', 'board:1'])
  tabs = closeTab(tabs, 'board:1')
  tabs = reconcile(tabs, lib, board(1))
  assert.equal(tabs.closed.length, 0)
  tabs = openTab(tabs, board(2), 'old selection')
  tabs = openTab(tabs, folder(3), 'old camera')
  tabs = closeTab(tabs, 'board:2')
  tabs = reconcile(tabs, { ...lib, boards: [] }, folder(3))
  assert.deepEqual(order(tabs), ['folder:3'])
  assert.deepEqual(tabs.recent, ['folder:3'])
  assert.deepEqual(tabs.closed, [])
})

test('Closed history keeps at most ten places and drops an explicit visit', () => {
  let tabs = startTabs(all)
  for (let id = 1; id <= 11; id++) {
    tabs = openTab(tabs, folder(id), 'start')
    tabs = closeTab(tabs, keyOf(folder(id)), 'private search ' + id)
  }
  assert.equal(tabs.closed.length, 10)
  assert.equal(tabs.closed.at(-1).to.id, 2)
  tabs = openTab(tabs, folder(4), 'start')
  assert.equal(tabs.closed.length, 9)
  assert.equal(active(tabs).state, undefined)
})

test('Falling back to an open place keeps its position and saved state', () => {
  let tabs = openTab(startTabs(all), board(2), 'search')
  tabs = openTab(tabs, folder(3), 'camera')
  tabs = reconcile(tabs, { ...lib, folders: lib.folders.filter((f) => f.id !== 3) }, all)
  assert.deepEqual(order(tabs), ['all:0', 'board:2'])
  assert.equal(active(tabs).state, 'search')
  assert.deepEqual(tabs.recent, ['all:0', 'board:2'])
})

test('Current paths disambiguate equal folder and board names after moves and renames', () => {
  const { describe } = catalog(lib)
  assert.equal(describe(folder(3)).parent, 'Spring')
  assert.equal(describe(folder(4)).parent, 'Summer')
  assert.equal(describe(board(1)).parent, 'Spring › Forest')
  assert.equal(describe(board(2)).parent, 'Summer › Forest')
  const renamed = catalog({ ...lib, boards: [{ id: 1, scope: 2, name: 'Night' }] })
  assert.equal(renamed.describe(board(1)).name, 'Night')
  assert.equal(renamed.describe(board(1)).parent, 'Summer')
  assert.equal(keyOf(board(1)), keyOf(board(1, 2)))
  assert.notEqual(keyOf(board(0)), keyOf(board(0, 2)))
})
