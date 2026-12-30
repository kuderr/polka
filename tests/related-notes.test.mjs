import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCardNotes } from '../src/cardNotes.ts'
import {
  additionalLines,
  freshLinks,
  pendingPreview,
  refreshRelated,
  relatedItems,
} from '../src/relatedNotes.ts'

const article = 'https://example.org/read'
const photo = 'https://example.org/Scene.JPEG?size=2'
const clip = 'https://example.org/watch#t=23s'
const preview = { title: 'Lesson', description: '', image: 'local' }

test('adding tasks and references keeps the original prose, line endings and first occurrence order', () => {
  const body = 'See ' + clip + ' in the text.\r\n- [Article](' + article + ')\r\n'
  const result = additionalLines(body, { kind: 'link', value: [article, photo, photo, clip].join(' \n\t') })
  assert.deepEqual(result, { body: body + '- ![](' + photo + ')\r\n- ' + clip })
  assert.deepEqual(additionalLines(result.body, { kind: 'link', value: photo + ' ' + article }), {
    ...result,
    issue: 'duplicate',
  })
  const task = additionalLines(result.body, { kind: 'task', value: '  Watch\r\nagain ' })
  assert.equal(task.body, result.body + '\r\n- [ ] Watch again')
  assert.deepEqual(parseCardNotes(task.body).tasks, [{ line: 4, text: 'Watch again', done: false }])
  assert.deepEqual(additionalLines('', { kind: 'image', value: article }), { body: '- ![](' + article + ')' })
  assert.deepEqual(additionalLines(body), { body })
  assert.deepEqual(additionalLines(body, { kind: 'task', value: '  ' }), { body })
})

test('one invalid address cancels the entire batch, and unfinished code blocks cannot swallow new rows', () => {
  const body = 'Saved text'
  for (const bad of [
    'file:///path',
    'http://localhost/',
    'javascript:alert(1)',
    'https://example.org/?token=test',
  ]) {
    assert.deepEqual(additionalLines(body, { kind: 'link', value: photo + ' ' + bad + ' ' + clip }), {
      body,
      issue: 'invalid',
    })
  }
  for (const entry of [
    { kind: 'task', value: 'Read' },
    { kind: 'image', value: photo },
    { kind: 'link', value: clip },
  ]) {
    const open = body + '\n~~~~\nSample\n~~~'
    assert.deepEqual(additionalLines(open, entry), { body: open, issue: 'code' })
    const closed = open + '\n~~~~'
    assert.ok(additionalLines(closed, entry).body.startsWith(closed + '\n- '))
  }
})

test('local references exclude the open and trashed cards, prefer a cover and preserve timestamps', () => {
  const first = { id: 3, url: clip, cover: '23s' }
  const other = { id: 4, url: 'https://example.org/watch#t=24s', cover: '24s' }
  const items = [
    { id: 1, url: article, cover: 'current' },
    { id: 2, url: article, cover: 'old', trashed: 1 },
    { id: 5, url: clip },
    first,
    other,
    { id: 6, url: clip },
    { id: 7, url: photo + '/' },
  ]
  const matches = relatedItems(items, [article, photo, clip, other.url, 'https://example.org/watch'], 1)
  assert.deepEqual(
    matches,
    new Map([
      [clip, first],
      [other.url, other],
    ])
  )
})

test('an equivalent root URL with a saved cover prevents a redundant preview request', () => {
  const root = 'https://example.org'
  const covered = { id: 3, url: root + '/', cover: 'saved' }
  const bare = { id: 2, url: root, cover: '' }
  const api = {
    linkPreview() {
      assert.fail('the cover is already local')
    },
  }
  for (const items of [
    [bare, covered],
    [covered, bare],
  ]) {
    assert.equal(relatedItems(items, [root], 1).get(root), covered)
    assert.equal(freshLinks(api, [{ url: root }], '', items, 1).size, 0)
  }
  assert.equal(relatedItems([bare], [root + '/'], 1).get(root + '/'), bare)
  assert.equal(relatedItems([{ id: 4, url: article }], [article + '/'], 1).size, 0)
})

test('a save requests each new uncovered link once and caps the batch at 24', async () => {
  const calls = []
  const api = {
    async linkPreview(...args) {
      calls.push(args)
      return preview
    },
  }
  const previous = '- [Article](' + article + ')'
  const items = [
    { id: 2, url: photo, cover: 'photo' },
    { id: 3, url: clip, cover: '' },
  ]
  const links = parseCardNotes([article, clip, photo, clip].join('\n')).links
  const requests = freshLinks(api, links, previous, items, 1)
  assert.deepEqual([...requests.keys()], [clip])
  assert.deepEqual(calls, [[clip, true]])
  assert.equal(await requests.get(clip), preview)
  calls.length = 0
  const many = Array.from({ length: 30 }, (_, i) => ({ url: article + '/' + i }))
  const batch = freshLinks(api, many, '', [], 1)
  await Promise.all(batch.values())
  assert.deepEqual(
    calls,
    many.slice(0, 24).map(({ url }) => [url, true])
  )
})

test('pending requests are shared only within one client and an offline failure can be retried', async () => {
  let calls = 0
  const first = {
    async linkPreview() {
      if (++calls === 1) throw Error('offline')
      return preview
    },
  }
  const second = {
    async linkPreview() {
      return preview
    },
  }
  const request = refreshRelated(first, article)
  assert.equal(pendingPreview(first, article), request)
  assert.equal(refreshRelated(first, article), request)
  assert.equal(pendingPreview(first, photo), undefined)
  assert.equal(pendingPreview(second, article), undefined)
  const other = refreshRelated(second, article)
  assert.deepEqual(await request, { title: '', description: '', image: '' })
  assert.equal(await other, preview)
  assert.equal(pendingPreview(first, article), undefined)
  assert.equal(pendingPreview(second, article), undefined)
  assert.equal(await refreshRelated(first, article), preview)
  assert.equal(calls, 2)
})
