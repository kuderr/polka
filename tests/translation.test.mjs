import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  chooseLanguage,
  language,
  languages,
  preference,
  preferredLanguage,
  tr,
  translatedError,
  watchLanguage,
} from '../src/i18n.ts'
import { BoardDocument, freshBoard } from '../src/board/document.ts'
import { clients, checkPrompt, setupPrompt, connectionFor } from '../src/mcp.ts'
import { shortDate, fullDate } from '../src/shelf.ts'

const catalog = async (id) =>
  JSON.parse(await readFile(new URL('../src/locales/' + id + '.json', import.meta.url), 'utf8'))
const values = (s) =>
  (s.match(/\{\w+\}|--[\w-]+|\blibrary_overview\b|\bPOLKA_DATA\b|\baccess\.key\b/g) || []).sort()
test('all dictionaries have the same keys, placeholders and literal protocol names', async () => {
  const keys = Object.keys(await catalog('en')).sort()
  assert.ok(keys.length > 500)
  for (const id of Object.keys(languages)) {
    if (id === 'ru') continue
    const entries = await catalog(id)
    assert.deepEqual(Object.keys(entries).sort(), keys, id)
    for (const [key, value] of Object.entries(entries)) {
      const message = id + ' · ' + key
      assert.equal(typeof value, 'string', message)
      assert.ok(value.trim(), message)
      assert.doesNotMatch(value, /[а-яё\uFFFD]/iu, message)
      assert.deepEqual(values(value), values(key), message)
    }
  }
})
test('system language, race between two choices and clean fallback', async () => {
  for (const [ids, expected] of [
    [['xx', 'pt_PT'], 'pt-BR'],
    [['fr-CA', 'ru'], 'fr'],
    [['ja-JP'], 'ja'],
    [['zh-Hans'], 'zh-CN'],
    [['zh-TW'], 'zh-CN'],
    [['en-US'], 'en'],
    [['ru-RU'], 'ru'],
    [['es-MX'], 'es'],
    [['de-AT'], 'de'],
    [['constructor'], 'en'],
    [[], 'en'],
  ])
    assert.equal(preferredLanguage(ids), expected)
  const changes = []
  const stop = watchLanguage(() => changes.push(language()))
  await Promise.all([chooseLanguage('fr', false), chooseLanguage('es', false), chooseLanguage('en', false)])
  assert.deepEqual(changes, ['en'])
  assert.equal(preference(), 'en')
  stop()
  const date = Date.UTC(2025, 9, 10, 12, 30)
  const english = [shortDate(date), fullDate(date)]
  assert.equal(tr('Полка'), 'Shelf')
  assert.equal(translatedError('internal id 71'), 'internal id 71')
  assert.equal(translatedError('constructor'), 'constructor')
  await assert.rejects(chooseLanguage('toString', false))
  assert.equal(language(), 'en')
  await chooseLanguage('ru', false)
  assert.deepEqual(changes, ['en'])
  assert.equal(tr('Полка'), 'Полка')
  assert.notDeepEqual([shortDate(date), fullDate(date)], english)
})
test('interpolation leaves user content alone, board conflict detection and MCP recipes work in every language', async () => {
  for (const id of Object.keys(languages)) {
    await chooseLanguage(id, false)
    const value = 'Доска {name} <b> $&'
    assert.ok(tr('В список «{name}»', { name: value }).includes(value))
    const error = 'Доска изменилась в другом окне'
    const doc = new BoardDocument(
      {
        rpc: async () => {
          throw Error(error)
        },
      },
      'temporary',
      { ...freshBoard(1), id: 10, version: 3 },
      () => {}
    )
    doc.edit({ nodes: [], edges: [] })
    assert.equal(await doc.flush(), false)
    assert.equal(doc.getSnapshot().phase, 'conflict')
    assert.equal(doc.getSnapshot().reason, tr(error))
    doc.discard()
    for (const client of Object.keys(clients))
      for (const readOnly of [true, false]) {
        const opts = {
          command: 'polka-server',
          windows: false,
          readOnly,
          key: 'IGNORED',
          base: 'http://localhost:5000',
        }
        const prompt = setupPrompt(client, opts)
        assert.equal(prompt.includes('--read-only'), readOnly)
        assert.equal(prompt.split('\n\n')[1], connectionFor(client, opts).text)
        assert.ok(prompt.endsWith(checkPrompt()))
        assert.ok(prompt.includes('library_overview'))
        assert.doesNotMatch(prompt, /IGNORED|localhost|undefined/)
      }
  }
  await chooseLanguage('ru', false)
})
