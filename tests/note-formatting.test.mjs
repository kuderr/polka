import assert from 'node:assert/strict'
import test from 'node:test'
import { marked } from 'marked'
import { parseCardNotes } from '../src/cardNotes.ts'
import { continueList, formatNote } from '../src/noteFormatting.ts'

function apply(body, { from, to, insert, selection }) {
  const result = body.slice(0, from) + insert + body.slice(to)
  const [start, end] = selection
  assert.ok(0 <= start && start <= end && end <= result.length)
  return { body: result, selection, selected: result.slice(start, end) }
}

function format(body, command, from = 0, to = body.length) {
  return apply(body, formatNote(body, from, to, command, 'Название'))
}

test('inline formatting toggles with the inner or full span selected and keeps UTF-16 offsets', () => {
  const before = '📌 '
  const word = 'Объём 📷'
  const body = before + word + '!'
  const start = before.length
  const end = start + word.length
  for (const [command, mark] of [
    ['bold', '**'],
    ['italic', '*'],
    ['code', '`'],
  ]) {
    const result = format(body, command, start, end)
    assert.equal(result.body, before + mark + word + mark + '!')
    assert.equal(result.selected, word)
    for (const range of [result.selection, [start, end + 2 * mark.length]]) {
      assert.deepEqual(format(result.body, command, ...range), {
        body,
        selection: [start, end],
        selected: word,
      })
    }
    const empty = format(body, command, start, start)
    assert.equal(empty.body, before + mark + mark + word + '!')
    assert.deepEqual(empty.selection, [start + mark.length, start + mark.length])
  }
})

test('italic inside a bold selection toggles independently', () => {
  const full = format('**text**', 'italic')
  assert.equal(full.body, '***text***')
  assert.equal(format(full.body, 'italic', ...full.selection).body, '**text**')
  assert.equal(format(full.body, 'italic').body, '**text**')
  const both = format('**text**', 'italic', 2, 6)
  assert.equal(both.body, '***text***')
  assert.deepEqual(format(both.body, 'italic', ...both.selection), {
    body: '**text**',
    selection: [2, 6],
    selected: 'text',
  })
})

test('code spans render embedded backticks literally and toggle back to the original selection', () => {
  for (const raw of ['x = `s`', '`a` + b', 'a `` b', ' space ` and space ']) {
    const result = format(raw, 'code')
    assert.equal(result.selected, raw)
    const tokens = marked.lexer(result.body)[0].tokens
    assert.equal(tokens.length, 1)
    assert.equal(tokens[0].type, 'codespan')
    assert.equal(tokens[0].text, raw)
    assert.equal(format(result.body, 'code', ...result.selection).body, raw)
    assert.equal(format(result.body, 'code').body, raw)
  }
})

test('parentheses in a destination survive both Markdown preview and saved link parsing', () => {
  for (const path of ['a)b', 'a(b', 'a_(b)#t=10s']) {
    const url = 'https://example.org/' + path
    const { body, selected } = format(url, 'link')
    assert.equal(selected, 'Название')
    const tokens = marked.lexer(body)[0].tokens
    assert.equal(tokens.length, 1)
    assert.equal(tokens[0].href, url)
    assert.equal(parseCardNotes(body).links[0].url, url)
  }
})

test('block formatting keeps indentation, completed tasks and blank lines within a partial selection', () => {
  const prefix = 'Intro\n'
  const suffix = '\nAfter'
  const rows = '  - [X] Done\n\n  - Next\n## Title'
  const body = prefix + rows + suffix
  const tasks = format(body, 'task', body.indexOf('Done'), body.indexOf('After'))
  const expected = '  - [X] Done\n\n  - [ ] Next\n- [ ] Title'
  assert.equal(tasks.body, prefix + expected + suffix)
  assert.equal(tasks.selected, expected)
  const plain = format(tasks.body, 'task', ...tasks.selection)
  assert.equal(plain.body, prefix + '  Done\n\n  Next\nTitle' + suffix)
  assert.equal(plain.selected, '  Done\n\n  Next\nTitle')
})

test('switching a single line between heading, list and task moves the caret with its text', () => {
  const current = 'Before\n  Hello\nAfter'
  const at = current.indexOf('llo')
  let result = { body: current, selection: [at, at] }
  for (const [command, marker] of [
    ['heading', '## '],
    ['list', '- '],
    ['task', '- [ ] '],
    ['task', ''],
  ]) {
    result = format(result.body, command, ...result.selection)
    assert.equal(result.body, current.replace('Hello', marker + 'Hello'))
    assert.deepEqual(result.selection, [at + marker.length, at + marker.length])
  }
  assert.deepEqual(format('', 'task'), { body: '- [ ] ', selection: [6, 6], selected: '' })
})

test('link insertion selects the missing part, quotes label syntax and preserves video timestamps', () => {
  const url = 'https://example.org/watch?v=12#t=23s'
  const linked = format('→ ' + url, 'link', 2)
  assert.equal(linked.body, '→ [Название](' + url + ')')
  assert.equal(linked.selected, 'Название')
  const label = format('A [B]\\C', 'link')
  assert.equal(label.body, '[A \\[B\\]\\\\C](https://)')
  assert.equal(label.selected, 'https://')
  for (const value of ['', 'javascript:alert(1)', 'file:///path', 'https://user@example.org/']) {
    const result = format(value, 'link')
    assert.equal(result.body, '[' + (value || 'Название') + '](https://)')
    assert.equal(result.selected, 'https://')
  }
})

test('Enter continues indented lists, increments numbers and resets task completion', () => {
  for (const [row, next] of [
    ['  - [X] Done', '  - [ ] '],
    ['\t* [x] Done', '\t* [ ] '],
    ['+ Item', '+ '],
    ['9. Read', '10. '],
    ['  19. [ ] Review', '  20. [ ] '],
  ]) {
    const body = 'Intro\n' + row + '\nEnd'
    const at = body.indexOf('\nEnd')
    const result = apply(body, continueList(body, at))
    assert.equal(result.body, 'Intro\n' + row + '\n' + next + '\nEnd')
    assert.deepEqual(result.selection, [result.body.indexOf('\nEnd'), result.body.indexOf('\nEnd')])
  }
  const split = '- OneTwo'
  assert.equal(apply(split, continueList(split, 5)).body, '- One\n- Two')
})

test('Enter leaves ordinary text and unfinished prefixes alone and exits an empty list row', () => {
  for (const row of ['', 'Paragraph -', '---', '2.No space', '-']) {
    assert.equal(continueList(row, row.length), undefined)
  }
  assert.equal(continueList('- Item', 2), undefined)
  for (const suffix of ['', '\nAfter']) {
    const body = 'Intro\n  - [ ] ' + suffix
    const result = apply(body, continueList(body, body.length - suffix.length))
    assert.deepEqual(result, { body: 'Intro\n' + suffix, selection: [6, 6], selected: '' })
  }
})
