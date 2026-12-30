import assert from 'node:assert/strict'
import test from 'node:test'
import {
  actions,
  bindingIssue,
  decodeBindings,
  defaults,
  resolveShortcut,
  shortcutGroups,
} from '../src/shortcuts.ts'

const additions = {
  inbox: 'Shift+KeyU',
  nextItem: 'KeyJ',
  previousItem: 'KeyK',
  openItem: 'KeyI',
  shelfSelect: 'KeyX',
  shelfMove: 'KeyM',
  shelfToday: 'Shift+KeyT',
  editCard: 'Shift+KeyE',
  markDone: 'KeyG',
  boardFocus: 'KeyF',
  boardFocusToggle: 'Shift+KeyF',
}

test('Settings list every binding exactly once, including shared shelf and study actions', () => {
  assert.deepEqual(Object.values(shortcutGroups).flat().sort(), [...actions].sort())
  for (const native of [true, false]) {
    const keys = defaults(native)
    for (const [id, key] of Object.entries(additions)) assert.equal(keys[id], key)
  }
})

test('Older custom shortcuts take precedence over implicit desktop and web defaults', () => {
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
  }
})

test('New commands use physical codes and only J/K navigation repeats', () => {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
  assert.equal(resolveShortcut({ code: 'KeyK', key: 'л', ...mod }), 'search')
  for (const [id, key] of Object.entries(additions)) {
    const event = {
      code: key.split('+').at(-1),
      key: 'ж',
      shiftKey: key.includes('Shift+'),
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
