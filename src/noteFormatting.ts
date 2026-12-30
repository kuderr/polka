import { webURL } from './model.ts'

export type NoteCommand = 'bold' | 'italic' | 'code' | 'heading' | 'list' | 'task' | 'link'
export type TextEdit = { from: number; to: number; insert: string; selection: [number, number] }

function edit(from: number, to: number, insert: string, start = insert.length, end = start): TextEdit {
  return { from, to, insert, selection: [from + start, from + end] }
}

function codeSpan(body: string, from: number, to: number, value: string): TextEdit {
  // Use a longer delimiter than any literal run. Separate boundary backticks
  // and preserve a pair of spaces that Markdown would otherwise trim.
  let width = 1
  for (const [ticks] of value.matchAll(/`+/g)) width = Math.max(width, ticks.length + 1)
  const mark = '`'.repeat(width)
  const pad =
    value.startsWith('`') ||
    value.endsWith('`') ||
    (value.startsWith(' ') && value.endsWith(' ') && value.trim())
      ? ' '
      : ''
  const left = mark + pad
  const right = pad + mark
  if (body.endsWith(left, from) && body.startsWith(right, to))
    return edit(from - left.length, to + right.length, value, 0, value.length)

  // The selection can also include the delimiters themselves.
  if (value === '``') return edit(from, to, '')
  const edge = /^`+/.exec(value)?.[0]
  if (edge && value.length > 2 * edge.length && value.endsWith(edge)) {
    let inner = value.slice(edge.length, -edge.length)
    if (!inner.endsWith('`') && !inner.includes(edge)) {
      if (inner.startsWith(' ') && inner.endsWith(' ') && inner.trim()) inner = inner.slice(1, -1)
      return edit(from, to, inner, 0, inner.length)
    }
  }
  return edit(from, to, left + value + right, left.length, left.length + value.length)
}

export function formatNote(
  body: string,
  from: number,
  to: number,
  command: NoteCommand,
  label: string
): TextEdit {
  if (command === 'task' || command === 'list' || command === 'heading') {
    const start = from ? body.lastIndexOf('\n', from - 1) + 1 : 0
    const next = body.indexOf('\n', Math.max(from, to - 1))
    const end = next === -1 ? body.length : next
    const prefix = command === 'task' ? '- [ ] ' : command === 'list' ? '- ' : '## '
    const rule =
      command === 'task' ? /^(\s*)- \[[ xX]\] / : command === 'list' ? /^(\s*)- (?!\[[ xX]\] )/ : /^(\s*)## /
    const rows = body.slice(start, end).split('\n')
    const clear = rows.every((x) => !x.trim() || rule.test(x)) && rows.some((x) => rule.test(x))
    const insert = rows
      .map((x) => {
        if (!x.trim() && rows.length > 1) return x
        if (clear) return x.replace(rule, '$1')
        if (rule.test(x)) return x
        return x.replace(/^(\s*)(?:-{1} (?:\[[ xX]\] )?|#{1,6} )?/, '$1' + prefix)
      })
      .join('\n')
    const cursor = Math.max(0, from - start + insert.length - (end - start))
    return from === to ? edit(start, end, insert, cursor) : edit(start, end, insert, 0, insert.length)
  }
  const value = body.slice(from, to)
  if (command === 'link') {
    const link = webURL(value)
    const name = link || !value ? label : value.replace(/[\[\]\\]/g, '\\$&')
    const address = !link ? 'https://' : /[()]/.test(value) ? '<' + value + '>' : value
    const text = '[' + name + '](' + address + ')'
    return link
      ? edit(from, to, text, 1, 1 + name.length)
      : edit(from, to, text, name.length + 3, text.length - 1)
  }
  if (command === 'code') return codeSpan(body, from, to, value)
  const mark = command === 'bold' ? '**' : '*'
  const l = mark.length
  if (
    body.endsWith(mark, from) &&
    body.startsWith(mark, to) &&
    (command !== 'italic' || !body.endsWith('**', from) || body.endsWith('***', from))
  )
    return edit(from - l, to + l, value, 0, value.length)
  const boldOnly = command === 'italic' && /^\*\*[^*]/.test(value) && value.endsWith('**')
  if (!boldOnly && value.length >= 2 * l && value.startsWith(mark) && value.endsWith(mark))
    return edit(from, to, value.slice(l, -l), 0, value.length - 2 * l)
  return edit(from, to, mark + value + mark, l, l + value.length)
}

export function continueList(body: string, at: number): TextEdit | undefined {
  const start = at ? body.lastIndexOf('\n', at - 1) + 1 : 0
  const line = body.slice(start, at)
  const hit = /^([ \t]{0,12})([-*+]|\d{1,8}\.)[ \t]+(\[[ xX]\][ \t]+)?(.*)$/.exec(line)
  if (!hit) return
  if (!hit[4].trim() && (at === body.length || body[at] === '\n')) return edit(start, at, '')
  if (!hit[4].trim()) return
  const sign = hit[2].length > 1 ? Number(hit[2].slice(0, -1)) + 1 + '.' : hit[2]
  return edit(at, at, '\n' + hit[1] + sign + ' ' + (hit[3] ? '[ ] ' : ''))
}
