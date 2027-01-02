import assert from 'node:assert/strict'
import test from 'node:test'
import {
  actions,
  bindingIssue,
  cardInfoKey,
  codeFor,
  decodeBindings,
  defaults,
  resolveShortcut,
  shortcutGroups,
  tabCommand,
  tabIndex,
  tabNumbers,
} from '../src/shortcuts.ts'

const additions = {
  inbox: 'Shift+KeyU',
  nextItem: 'KeyJ',
  previousItem: 'KeyK',
  openItem: 'KeyI',
  shelfSelect: 'KeyX',
  shelfMove: 'KeyM',
  shelfToday: 'Shift+KeyT',
  zenCard: 'KeyZ',
  editCard: 'Shift+KeyE',
  markDone: 'KeyG',
  boardFind: 'Mod+KeyF',
  boardFocus: 'KeyF',
  boardFocusToggle: 'Shift+KeyF',
  previousNeighbor: 'BracketLeft',
  nextNeighbor: 'BracketRight',
}

test('Settings list every binding exactly once, including shared shelf and study actions', () => {
  assert.deepEqual(Object.values(shortcutGroups).flat().sort(), [...actions].sort())
  for (const native of [true, false]) {
    const keys = defaults(native)
    for (const [id, key] of Object.entries(additions)) assert.equal(keys[id], key)
  }
})

test('Explicit shortcuts take precedence over implicit desktop and web defaults', () => {
  for (const native of [true, false]) {
    const keys = defaults(native)
    const read = (edits) => decodeBindings(JSON.stringify(edits), native)
    for (const [id, key] of Object.entries({ ...additions, gallery: keys.gallery })) {
      const edits = { search: key, select: 'KeyH', pan: 'KeyV', sidebar: '' }
      const restored = read(edits)
      assert.deepEqual(restored, { ...keys, ...edits, [id]: '' }, id)
      assert.deepEqual(bindingIssue(id, key, restored, '', native), { issue: 'conflict', other: 'search' })
      assert.equal(bindingIssue(id, key, { ...restored, search: '' }, '', native), undefined)
    }
    const edits = { add: 'KeyJ', search: 'KeyK', note: 'KeyF', gallery: '', redo: 'KeyG' }
    assert.deepEqual(read(edits), {
      ...keys,
      ...edits,
      nextItem: '',
      previousItem: '',
      boardFocus: '',
      markDone: '',
    })
    const swapped = { nextItem: 'KeyK', previousItem: 'KeyJ', editCard: '', boardFocus: 'KeyU' }
    assert.deepEqual(read(swapped), { ...keys, ...swapped })
    assert.deepEqual(read({ unknown: 'KeyJ' }), keys)
    // An obsolete preview binding cannot claim Q or discard unrelated preferences.
    assert.deepEqual(read({ quickPreview: 'KeyQ', note: 'KeyQ', shelfSelect: 'KeyL' }), {
      ...keys,
      note: 'KeyQ',
      shelfSelect: 'KeyL',
    })
  }
})

test('Full screen uses physical Z without overriding card details, undo or redo', () => {
  assert.ok(shortcutGroups.card.includes('zenCard'))
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
  const press = { code: 'KeyZ', key: 'я' }
  assert.equal(resolveShortcut(press), 'zenCard')
  assert.equal(resolveShortcut({ ...press, ...mod }), 'undo')
  assert.equal(resolveShortcut({ ...press, ...mod, shiftKey: true }), 'redo')
  assert.equal(resolveShortcut({ ...press, shiftKey: true }), undefined)
  for (const native of [true, false]) {
    const keys = defaults(native)
    const remapped = { ...keys, openItem: '', undo: '', redo: '' }
    for (const key of ['KeyI', 'Mod+KeyZ', 'Mod+Shift+KeyZ', 'Ctrl+KeyZ', 'Ctrl+Shift+KeyZ', 'Mod+KeyY'])
      assert.deepEqual(bindingIssue('zenCard', key, remapped, '', native), { issue: 'reserved' })
    for (const zenCard of ['', 'Shift+KeyZ'])
      assert.deepEqual(decodeBindings(JSON.stringify({ zenCard }), native), { ...keys, zenCard })
  }
})

test('Space remains reserved for selection and board panning across shortcut profiles', () => {
  for (const native of [true, false]) {
    const keys = defaults(native)
    for (const id of ['nextItem', 'previousItem', 'openItem']) {
      assert.deepEqual(bindingIssue(id, 'Space', keys, '', native), { issue: 'reserved' })
      assert.deepEqual(decodeBindings(JSON.stringify({ [id]: 'Space' }), native), keys)
    }
  }
})

test('Board find is independent of library search and can be disabled or reassigned', () => {
  assert.ok(shortcutGroups.board.includes('boardFind'))
  for (const native of [true, false]) {
    const keys = defaults(native)
    assert.equal(codeFor({ code: 'KeyF', ctrlKey: true }, false), keys.boardFind)
    assert.equal(codeFor({ code: 'KeyF', metaKey: true }, true), keys.boardFind)
    assert.equal(keys.search, 'Mod+KeyK')
    assert.deepEqual(bindingIssue('boardFind', keys.search, keys, '', native), {
      issue: 'conflict',
      other: 'search',
    })
    for (const boardFind of ['', 'Shift+KeyY']) {
      assert.deepEqual(decodeBindings(JSON.stringify({ boardFind }), native), { ...keys, boardFind })
    }
  }
})

test('Board directions, Back and tags are opt-in and respect existing physical key assignments', () => {
  for (const native of [true, false]) {
    const keys = defaults(native)
    for (const id of ['boardDirections', 'boardBack', 'tags']) {
      assert.equal(keys[id], '')
      assert.deepEqual(bindingIssue(id, 'BracketLeft', keys, '', native), {
        issue: 'conflict',
        other: 'previousNeighbor',
      })
      assert.deepEqual(decodeBindings(JSON.stringify({ [id]: 'KeyY' }), native), { ...keys, [id]: 'KeyY' })
    }
  }
  assert.equal(resolveShortcut({ code: 'BracketLeft', key: 'х' }), 'previousNeighbor')
  assert.equal(resolveShortcut({ code: 'BracketRight', key: 'ъ' }), 'nextNeighbor')
})

test('New commands use physical codes and only J/K navigation repeats', () => {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
  assert.equal(resolveShortcut({ code: 'KeyK', key: 'л', ...mod }), 'search')
  for (const [id, key] of Object.entries(additions)) {
    const event = {
      code: key.split('+').at(-1),
      key: 'ж',
      shiftKey: key.includes('Shift+'),
      ...(key.startsWith('Mod+') ? mod : {}),
    }
    assert.equal(resolveShortcut(event), id)
    assert.equal(
      resolveShortcut({ ...event, repeat: true }),
      ['nextItem', 'previousItem'].includes(id) ? id : undefined
    )
    for (const flags of [
      { isComposing: true },
      { keyCode: 229 },
      { key: 'Process' },
      { key: 'Dead' },
      { defaultPrevented: true },
      { getModifierState: () => true },
    ])
      assert.equal(resolveShortcut({ ...event, ...flags }), undefined)
  }
})

test('Window tab commands respect IME, existing native bindings and browser reservations', () => {
  const keys = defaults(true)
  assert.equal(keys.newTab, 'Mod+KeyT')
  assert.equal(defaults(false).newTab, '')
  const search = decodeBindings(JSON.stringify({ search: keys.newTab }), true)
  assert.equal(search.search, 'Mod+KeyT')
  assert.equal(search.newTab, '')
  assert.equal(decodeBindings(JSON.stringify({ newTab: 'Shift+KeyY' }), true).newTab, 'Shift+KeyY')
  assert.equal(bindingIssue('newTab', 'Mod+KeyT', defaults(false), '', false).issue, 'reserved')
  for (const apple of [true, false]) {
    const mod = apple ? { metaKey: true } : { ctrlKey: true }
    for (const [command, code, shiftKey] of [
      ['close', 'KeyW', false],
      ['restore', 'KeyT', true],
    ]) {
      const press = { ...mod, code, shiftKey, key: 'е' }
      const key = codeFor(press, apple)
      assert.equal(bindingIssue('newTab', key, keys, '', true).issue, 'reserved')
      assert.equal(tabCommand(press, true, apple), command)
      assert.equal(tabCommand(press, false, apple), undefined)
      for (const flags of [
        { repeat: true },
        { isComposing: true },
        { keyCode: 229 },
        { key: 'Dead' },
        { defaultPrevented: true },
        { getModifierState: () => true },
      ])
        assert.equal(tabCommand({ ...press, ...flags }, true, apple), undefined)
    }
  }
})

test('Desktop digits address tabs by physical position, leaving Alt for views', () => {
  const keys = defaults(true)
  assert.deepEqual(
    [keys.grid, keys.gallery, keys.list, keys.board],
    ['Alt+Digit1', 'Alt+Digit2', 'Alt+Digit3', 'Alt+Digit4']
  )
  assert.deepEqual(shortcutGroups.navigation.slice(-4), ['grid', 'gallery', 'list', 'board'])
  assert.deepEqual(tabNumbers(keys), [1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(tabIndex(8, 12), 7)
  assert.equal(tabIndex(9, 12), 11)
  assert.equal(tabIndex(9, 2), 1)
  for (const apple of [true, false]) {
    const mod = apple ? { metaKey: true } : { ctrlKey: true }
    for (let digit = 1; digit <= 9; digit++) {
      const event = { ...mod, code: 'Digit' + digit, key: '&' }
      assert.equal(tabCommand(event, true, apple), digit)
      assert.equal(tabCommand(event, false, apple), undefined)
      assert.equal(bindingIssue('search', codeFor(event, apple), keys, '', true)?.issue, 'tab')
      for (const flags of [
        { code: 'Digit0' },
        { code: 'Numpad' + digit },
        { repeat: true },
        { isComposing: true },
        { keyCode: 229 },
        { key: 'Dead' },
        { defaultPrevented: true },
        { ctrlKey: true, metaKey: true },
        { altKey: true },
        { shiftKey: true },
        { getModifierState: () => true },
      ])
        assert.equal(tabCommand({ ...event, ...flags }, true, apple), undefined)
    }
  }
})

test('Explicit bindings keep priority over both tab and view defaults', () => {
  const old = { grid: 'Mod+Digit2', list: '', nextItem: 'Mod+Digit9', search: 'Alt+Digit4' }
  const keys = decodeBindings(JSON.stringify(old), true)
  assert.deepEqual(keys, { ...defaults(true), ...old, board: '' })
  assert.deepEqual(tabNumbers(keys), [1, 3, 4, 5, 6, 7, 8])
  assert.equal(bindingIssue('grid', keys.grid, keys, '', true), undefined)
  assert.deepEqual(bindingIssue('search', 'Mod+Digit2', keys, '', true), { issue: 'conflict', other: 'grid' })
  assert.equal(bindingIssue('grid', 'Mod+Digit3', keys, '', true)?.issue, 'tab')
  assert.equal(bindingIssue('board', 'Alt+Digit4', keys, '', true)?.other, 'search')
  const custom = { gallery: 'Alt+Digit4', list: 'Alt+Digit2', board: 'Alt+Digit3' }
  assert.deepEqual(decodeBindings(JSON.stringify(custom), true), { ...defaults(true), ...custom })
})

test('The fixed details hint respects earlier card commands assigned to I', () => {
  const keys = { ...defaults(false), openItem: 'KeyL' }
  assert.equal(cardInfoKey(keys), 'I')
  for (const action of ['editCard', 'previousItem', 'nextItem', 'shelfSelect'])
    assert.equal(cardInfoKey({ ...keys, [action]: 'KeyI' }), undefined)
  assert.equal(cardInfoKey({ ...keys, shelfSelect: 'KeyI' }, false), 'I')
})
