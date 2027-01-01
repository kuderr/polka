// Characterize the published guard without changing a preference or registering a system shortcut.
import assert from 'node:assert/strict'
import { bindingIssue, defaults, standardQuick } from '../../../src/shortcuts.ts'

for (const desktop of [false, true]) {
  const keys = defaults(desktop)
  const issue = (key, action = 'openItem') => bindingIssue(action, key, keys, standardQuick, desktop)?.issue
  assert.equal(issue('Mod+KeyT'), desktop ? undefined : 'reserved')
  assert.equal(issue('Mod+KeyW'), 'reserved')
  assert.equal(issue('Mod+Shift+KeyT'), 'reserved')
  assert.equal(issue('Shift+KeyQ'), undefined)
  assert.equal(issue('Shift+KeyQ', 'quick'), 'global')
}
console.log('PASS 1.5.2 binding guard for tab and reference commands in both modes')
