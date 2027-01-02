import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actions,
  bindingIssue,
  codeFor,
  decodeBindings,
  defaults,
  displayKeys,
  fromGlobal,
  matchesShortcut,
  resolveShortcut,
  standardQuick,
  standardReference,
  toGlobal,
} from '../src/shortcuts.ts'

const key = (code, mods = {}) => ({ code, ...mods })

test('Physical bindings are stable across layouts, modifiers and global shortcut formats', () => {
  const latin = key('KeyK', { key: 'k', ctrlKey: true })
  const cyrillic = key('KeyK', { key: 'л', ctrlKey: true })
  assert.equal(codeFor(latin, false), codeFor(cyrillic, false))
  assert.equal(codeFor(key('KeyK', { metaKey: true }), true), 'Mod+KeyK')
  assert.equal(codeFor(latin, true), 'Ctrl+KeyK')
  assert.equal(codeFor(key('KeyK', { metaKey: true }), false), '')
  assert.equal(displayKeys('Mod+Alt+KeyU', true), '⌘ + ⌥ + U')
  assert.equal(displayKeys('Mod+Comma', false), 'Ctrl + ,')
  assert.equal(displayKeys('Mod+Digit1', false), 'Ctrl + 1')
  for (const shortcut of [
    'CommandOrControl+Shift+Space',
    'Alt+Shift+S',
    'CommandOrControl+Shift+B',
    'Alt+Shift+P',
    '',
  ]) {
    assert.equal(toGlobal(fromGlobal(shortcut)), shortcut)
  }
  assert.equal(toGlobal(standardQuick), 'CommandOrControl+Shift+Space')
  assert.equal(toGlobal(standardReference), 'Alt+Shift+R')
  assert.equal(displayKeys(standardReference, true), '⌥ + Shift + R')
  assert.equal(displayKeys(standardReference, false), 'Alt + Shift + R')
})

test('Browser window and tab shortcuts stay with the browser', () => {
  for (const code of ['KeyN', 'Digit1', 'Digit2', 'Digit3', 'Digit4']) {
    assert.equal(resolveShortcut(key(code, { ctrlKey: true })), undefined)
    assert.equal(resolveShortcut(key(code, { metaKey: true })), undefined)
  }
  assert.equal(resolveShortcut(key('KeyN', { shiftKey: true })), 'add')
})

test('All default shortcuts have a single owner on desktop and web', () => {
  for (const native of [true, false]) {
    const keys = defaults(native)
    const assigned = Object.values(keys).filter(Boolean)
    assert.deepEqual(
      actions.filter((id) => !keys[id]),
      ['boardDirections', 'boardBack', 'tags', ...(native ? [] : ['newTab'])]
    )
    assert.equal(new Set(assigned).size, assigned.length)
    for (const id of actions) {
      assert.equal(bindingIssue(id, keys[id], keys, native ? standardQuick : '', native), undefined, id)
    }
    assert.equal(bindingIssue('quick', standardQuick, keys, '', native), undefined)
  }
  const web = defaults(false)
  assert.equal(web.add, 'Shift+KeyN')
  assert.equal(web.board, 'Shift+KeyB')
  assert.equal(web.markdown, 'Shift+KeyM')
  for (const key of [
    'Mod+KeyN',
    'Mod+Digit3',
    'Mod+KeyW',
    ...[...'HJKL'].map((key) => 'Alt+Shift+Key' + key),
    'Mod+Shift+KeyC',
    'Mod+KeyV',
    'Mod+Space',
    'Alt+F4',
  ]) {
    assert.equal(bindingIssue('search', key, web, '', false).issue, 'reserved', key)
  }
  assert.equal(bindingIssue('quick', 'Alt+KeyG', web, '', true).issue, 'global')
  assert.equal(bindingIssue('quick', 'F18', web, '', true), undefined)
  assert.equal(bindingIssue('save', 'KeyG', web, '', false).issue, 'modifier')
  for (const combo of ['Mod+Delete', 'Ctrl+Delete', 'Mod+Shift+Delete', 'Mod+KeyX', 'Mod+Shift+KeyV']) {
    assert.equal(bindingIssue('save', combo, web, '', false).issue, 'reserved', combo)
  }
  for (const combo of ['Space', 'Shift+Space', 'Alt+Shift+Space', 'Mod+Shift+Space']) {
    assert.equal(bindingIssue('add', combo, web, '', false).issue, 'reserved', combo)
  }
  assert.equal(bindingIssue('remove', 'KeyG', web, '', false).issue, 'modifier')
  assert.equal(bindingIssue('search', 'Unidentified', web, '', false).issue, 'unsupported')
  assert.equal(bindingIssue('settings', 'KeyC', web, '', false).other, 'connect')
  assert.equal(bindingIssue('search', 'Mod+KeyY', web, '', false).other, 'redo')
  assert.equal(bindingIssue('select', 'Shift+Equal', web, '', false).other, 'zoomIn')
  assert.equal(bindingIssue('save', 'Mod+KeyS', web, '', false), undefined)
  assert.equal(bindingIssue('search', standardQuick, web, standardQuick, true).other, 'quick')
})

test('Preferences validate the final map, including swaps, unbound actions and damaged storage', () => {
  const keys = defaults(false)
  const read = (edits) => decodeBindings(JSON.stringify(edits), false)
  const edits = { search: 'Shift+KeyK', select: 'KeyH', pan: 'KeyV', zoomIn: '', picker: 'Shift+Equal' }
  assert.deepEqual(read(edits), { ...keys, ...edits })
  for (const combination of ['Alt+Shift+KeyJ', 'Mod+KeyV', 'Mod+KeyN', 'Shift+F10']) {
    assert.deepEqual(read({ ...edits, search: combination }), { ...keys, ...edits, search: '' })
  }
  assert.equal(bindingIssue('search', 'Shift+F10', keys, '', false).issue, 'reserved')
  assert.deepEqual(read({ search: 'KeyH' }), { ...keys, search: 'KeyH', pan: '' })
  assert.deepEqual(read({ picker: 'Mod+KeyV' }), { ...keys, picker: '' })
  const freedAlias = read({ redo: 'KeyJ', picker: 'Mod+KeyY' })
  assert.equal(freedAlias.picker, 'Mod+KeyY')
  assert.equal(bindingIssue('redo', keys.redo, freedAlias, '', false).other, 'picker')
  assert.deepEqual(decodeBindings('{', false), keys)
  for (const corrupt of [
    { search: 'KeyH', pan: 'KeyH' },
    { add: false },
    { save: 'KeyA' },
    { picker: 'Shift+Equal' },
    { quick: 'Space' },
    { search: '__proto__' },
    ['Mod+KeyW'],
    null,
  ]) {
    assert.deepEqual(read(corrupt), keys)
  }
})

test('Composing, auto-repeat, prevented events and extra modifiers never run a destructive action', () => {
  for (const event of [
    key('Delete'),
    key('Backspace'),
    key('NumpadDecimal', { key: 'Delete' }),
    key('Unidentified', { key: 'Backspace' }),
  ]) {
    assert.equal(resolveShortcut(event), 'remove')
    for (const flags of [
      { ctrlKey: true },
      { shiftKey: true },
      { isComposing: true },
      { keyCode: 229 },
      { repeat: true },
      { defaultPrevented: true },
      { getModifierState: () => true },
    ]) {
      assert.equal(resolveShortcut({ ...event, ...flags }), undefined)
    }
  }
  assert(matchesShortcut(key('KeyM', { shiftKey: true }), 'markdown'))
  assert(!matchesShortcut(key('KeyM', { shiftKey: true, altKey: true }), 'markdown'))
  assert(matchesShortcut(key('Minus', { repeat: true }), 'zoomOut'))
})

test('The reference default shares global guards and conflicts with both key maps', () => {
  const keys = defaults(true)
  const ref = standardReference
  assert.equal(bindingIssue('reference', 'Shift+KeyQ', keys, standardQuick, true).issue, 'global')
  assert.equal(bindingIssue('reference', standardQuick, keys, standardQuick, true).other, 'quick')
  assert.equal(bindingIssue('quick', ref, keys, standardQuick, true, ref).other, 'reference')
  assert.equal(bindingIssue('search', ref, keys, standardQuick, true, ref).other, 'reference')
  assert.equal(bindingIssue('reference', ref, { ...keys, search: ref }, standardQuick, true).other, 'search')
  assert.equal(bindingIssue('reference', ref, keys, standardQuick, true), undefined)
})
