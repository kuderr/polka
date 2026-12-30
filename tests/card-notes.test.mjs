import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendNoteLink,
  appendNoteTask,
  cleanCardNotes,
  cleanupCandidates,
  noteURL,
  parseCardNotes,
  removeNoteLine,
  toggleTask,
} from '../src/cardNotes.ts'

const article = 'https://example.org/lessons/1'
const photo = 'https://cdn.example.org/folder/Ночь.JPG?width=900#sample'
const clip = 'https://youtu.be/AbC_23-efGh#t=23s'

test('reading separates only dedicated rows, preserving prose, order and original line numbers', () => {
  const opening = '## Урок 1\r\nСм. [пояснение](' + article + ') и ' + clip + '  '
  const body = [
    opening,
    '- [ ] Проверить экспозицию',
    '- [X] Открыть [урок](' + article + ')',
    '## Связанные занятия',
    '- [Занятие 1](' + article + ')',
    clip,
    '**Материалы:**',
    '![Кадр](' + photo + ')',
    '- ' + article,
    'Дальше обычный текст.',
    '  [Повтор](' + article + ') ',
  ].join('\r\n')
  assert.deepEqual(parseCardNotes(body), {
    text: opening + '\r\nДальше обычный текст.',
    links: [
      { line: 5, title: 'Занятие 1', url: article, group: 'Связанные занятия', image: false },
      { line: 6, title: '', url: clip, group: 'Связанные занятия', image: false },
      { line: 8, title: 'Кадр', url: photo, group: 'Материалы', image: true },
      { line: 9, title: '', url: article, group: 'Материалы', image: false },
      { line: 11, title: 'Повтор', url: article, group: '', image: false },
    ],
    tasks: [
      { line: 2, done: false, text: 'Проверить экспозицию' },
      { line: 3, done: true, text: 'Открыть [урок](' + article + ')' },
    ],
  })
  assert.equal(cleanCardNotes(body, []), body)
  assert.deepEqual(cleanupCandidates(body), [])
  assert.equal(parseCardNotes('Материалы:\n\n- ' + article).links[0].group, 'Материалы')
  const description = '# Материалы\nТри подхода к освещению.\n- Вводный урок\n1. Практика'
  assert.equal(parseCardNotes(description).text, description)
  assert.deepEqual(cleanupCandidates(description), [])
})

test('line edits preserve every other character, including mixed EOLs, spacing and UTF-16', () => {
  const body = '🪐  \r\n  -  [ ]   Звёзды  \n- ' + article + '\r- [X] Готово'
  assert.equal(toggleTask(body, 1), body.replace('[ ]', '[x]'))
  assert.equal(toggleTask(body, 3), body.replace('[X]', '[ ]'))
  assert.equal(toggleTask(toggleTask(body, 1), 1), body)
  assert.equal(removeNoteLine(body, 2), '🪐  \r\n  -  [ ]   Звёзды  \n- [X] Готово')
  assert.equal(removeNoteLine(body, 3), body.slice(0, body.lastIndexOf('\r')))
  assert.equal(removeNoteLine(article + '\r\nNext', 0), 'Next')
  assert.equal(removeNoteLine('- [x] A', 0), '')
  assert.equal(removeNoteLine('Title\n- [x] A\n', 1), 'Title\n')
  for (const line of [-1, 0, 0.5, 40, NaN]) {
    assert.equal(toggleTask(body, line), body)
    assert.equal(removeNoteLine(body, line), body)
  }
})

test('append creates ordinary Markdown, safely handles label punctuation and preserves existing duplicates', () => {
  const initial = '  Текст  \r\n'
  const title = 'One [link] & **two** \\page | _test_'
  const url = 'https://example.org/a_(b)?v=2&lang=ru#t=32s'
  const a = appendNoteLink(initial, url, title)
  const b = appendNoteLink(a, photo, 'Первый\nкадр', true)
  const c = appendNoteTask(b, ' Шаг 1\r\n- [x] Шаг 2 ')
  const d = appendNoteLink(c, url)
  assert.ok(d.startsWith(initial))
  assert.equal(d.replaceAll('\r\n', '').includes('\n'), false)
  const parsed = parseCardNotes(d)
  assert.equal(parsed.text, initial)
  assert.deepEqual(
    parsed.links.map((i) => [i.title, i.url, i.image]),
    [
      [title, url, false],
      ['Первый кадр', photo, true],
      ['', url, false],
    ]
  )
  assert.deepEqual(parsed.tasks, [{ line: 3, text: 'Шаг 1 - [x] Шаг 2', done: false }])
  assert.equal(appendNoteLink('', article), '- ' + article)
  assert.equal(appendNoteTask('', 'Удалить пробелы'), '- [ ] Удалить пробелы')
  assert.equal(appendNoteTask(initial, '  \n '), initial)
})

test('cleanup previews one change per source row and applies only selected original line numbers', () => {
  const prose = ' **Исходник** — [Пример](' + article + ') и ' + clip + ', ещё раз ' + clip + '!'
  const body = [
    'TODO: Выбрать кадр',
    '[X] Сравнить',
    'Надо:  Подписать  ',
    photo,
    prose,
    '- Первый урок',
    '2. Освещение',
    '- [ ] Готовая задача',
  ].join('\r\n')
  const changes = cleanupCandidates(body)
  assert.deepEqual(
    changes.map(({ line, kind }) => [line, kind]),
    [
      [0, 'task'],
      [1, 'task'],
      [2, 'task'],
      [3, 'image'],
      [4, 'link'],
    ]
  )
  assert.equal(changes[0].after, '- [ ] Выбрать кадр')
  assert.equal(changes[1].after, '- [x] Сравнить')
  assert.equal(changes[2].after, '- [ ] Подписать  ')
  assert.equal(changes[3].after, '- ![](' + photo + ')')
  assert.equal(changes[4].before, prose)
  assert.equal(changes[4].after, prose + '\r\n- [Пример](' + article + ')\r\n- ' + clip)
  const selected = cleanCardNotes(body, [4, 1, 1, 304, -1])
  assert.equal(selected, body.replace('[X] Сравнить', changes[1].after).replace(prose, changes[4].after))
  assert.deepEqual(
    cleanupCandidates(selected).map((c) => c.kind),
    ['task', 'task', 'image']
  )
  const all = cleanCardNotes(
    body,
    changes.map((c) => c.line)
  )
  assert.deepEqual(cleanupCandidates(all), [])
  assert.equal(parseCardNotes(all).links.length, 3)
  assert.equal(parseCardNotes(all).tasks.length, 4)
  assert.ok(parseCardNotes(all).text.includes(prose))
  assert.equal(cleanCardNotes(all, [0, 1, 2, 3, 4]), all)
})

test('punctuation is excluded without changing balanced parentheses or repeating existing side links', () => {
  const wiki = 'https://example.org/A_(B)'
  const raw = 'Смотри (' + wiki + '), «' + photo + '» и ' + article + '…'
  const body = raw + '\n' + article + '\n' + article
  const candidates = cleanupCandidates(body)
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].before, raw)
  const parsed = parseCardNotes(cleanCardNotes(body, [0]))
  assert.equal(parsed.text, raw)
  assert.deepEqual(
    parsed.links.map((l) => [l.url, l.image]),
    [
      [wiki, false],
      [photo, true],
      [article, false],
      [article, false],
    ]
  )
  assert.equal(cleanupCandidates('https://foo.jpg')[0].kind, 'image')
})

test('fenced, indented, inline and HTML code stay untouched, even when a closing fence is shorter', () => {
  const body = [
    '    - [x] Indented',
    '\tTODO: Ignore',
    '````markdown',
    '```',
    '- [ ] Example',
    article,
    'TODO: No',
    '````',
    '~~~ts',
    photo,
    '~~~',
    '`' + clip + '`',
    '<pre>',
    '- [x] HTML',
    article,
    '</pre>',
    '> - [ ] Quote',
    '<!--',
    article,
    '-->',
    '[source]: ' + article,
  ].join('\n')
  assert.deepEqual(parseCardNotes(body), { text: body, links: [], tasks: [] })
  assert.deepEqual(cleanupCandidates(body), [])
  assert.equal(toggleTask(body, 4), body)
  assert.equal(removeNoteLine(body, 5), body)
  assert.equal(
    cleanupCandidates('``code ` ' + photo + '`` and ' + article)[0].after.endsWith('- ' + article),
    true
  )
  assert.deepEqual(cleanupCandidates('~~~\nTODO: No\n' + article), [])
})

test('no URL promotion, automatic requests or cleanup for local, malformed and private links', () => {
  const invalid = [
    'file:///private.txt',
    'javascript:alert(1)',
    'data:image/png;base64,abc',
    '//example.org/page',
    'http://localhost:9000',
    'http://device.local/',
    'http://printer.lan/a.png',
    'https://[::1]/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://127.1/',
    'http://192.168.3.4/a',
    'https://intranet/',
    'https://example.org:4040/a',
    'https://user:password@example.org/',
    'https://@example.org/photo.jpg',
    'https://example.org/?%2574oken=secret',
    'https://example.org/?private_token=demo',
    'https://example.org/?accessKey=demo',
    'https://example.org/?shareToken=demo',
    'https://example.org/?next=%253Fprivate%255Ftoken%253Ddemo',
    'https://example.org/?url=https%3A%2F%2Fvimeo.com%2F123456%2Fprivate',
    'https://example.org/?next=https%3A%2F%2Fplayer.vimeo.com%2Fvideo%2F123456%3Fh%3Dprivate',
    'https://vimeo.com/124/secret',
    'https://example.org/#clip=private',
    'https://example.org/a?X-Amz-Signature=key',
    'https://bad..host/image.jpg',
    'https:///example.org/a',
    'https://example.org/invalid%xx',
  ]
  for (const url of invalid) {
    assert.equal(noteURL(url), false, url)
    const source = '[Source](' + url + ')\n- ' + url + '\nПрочесть ' + url
    assert.deepEqual(parseCardNotes(source), { text: source, links: [], tasks: [] }, url)
    assert.deepEqual(cleanupCandidates(source), [], url)
    assert.equal(appendNoteLink('Saved', url), 'Saved', url)
  }
  for (const url of [
    photo,
    clip,
    'https://www.youtube.com/watch?v=abc_123&t=23s',
    'https://vimeo.com/123456#t=12s',
    'https://example.org/?next=https%3A%2F%2Fvimeo.com%2F123456%23t%3D12s',
    'https://example.org/private_token?title=shareToken&h=320',
    'https://пример.рф/урок',
    'http://example.org/лекция#t=3m',
  ])
    assert.ok(noteURL(url), url)
})

test('adjacent URLs and inline code cannot consume neighboring prose or Markdown', () => {
  const examples = [
    '[Web](' + article + ')[Video](' + clip + ')',
    article + ',' + clip,
    'См. **' + article + '** и _' + clip + '_.',
    article + ') смотреть позже. Ещё ' + clip,
  ]
  for (const before of examples) {
    assert.equal(parseCardNotes(before).text, before)
    const parsed = parseCardNotes(cleanCardNotes(before, [0]))
    assert.equal(parsed.text, before)
    assert.deepEqual(
      parsed.links.map((i) => i.url),
      [article, clip]
    )
  }
  const code = '`Предупреждение\n- [x] Защищено\n' + article + '\n`'
  assert.equal(parseCardNotes(code).text, code)
  assert.deepEqual(cleanupCandidates(code), [])
  assert.equal(parseCardNotes('## Материалы\n- [x] Готово').text, '')
  assert.equal(parseCardNotes('Материалы').text, 'Материалы')
})

test('a megabyte of unbalanced Markdown and a long URL leave a following task addressable', () => {
  const body = '['.repeat(470000) + '\n' + 'https://example.org/' + 'x'.repeat(500000) + '\n' + '- [ ] Done'
  assert.deepEqual(cleanupCandidates(body), [])
  assert.equal(parseCardNotes(body).tasks[0].line, 2)
  assert.equal(toggleTask(body, 2), body.replace('[ ] Done', '[x] Done'))
})
