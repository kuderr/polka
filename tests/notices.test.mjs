import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)

test('distributed notices retain the offline renderer font licenses and locked dependencies', async () => {
  const notices = await readFile(new URL('docs/THIRD_PARTY.txt', root), 'utf8')
  const fonts = await readFile(new URL('src-tauri/src/agents/render/fonts.LICENSE', root), 'utf8')
  const lock = await readFile(new URL('src-tauri/Cargo.lock', root), 'utf8')
  assert.ok(notices.includes(fonts.trim()), 'embedded font notices must reach binary distributions')
  for (const name of ['tiny-skia', 'tiny-skia-path', 'ttf-parser', 'ttf-noto-sans', 'unifont']) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const version = lock.match(new RegExp('name = "' + escaped + '"\\nversion = "([^"]+)"'))?.[1]
    assert.ok(version, name + ' must be locked')
    assert.ok(notices.includes(name + ' ' + version + ' | '), name + ' must appear in the notice index')
  }
})
