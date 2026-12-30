import { containsSecret } from './model.ts'

export type NoteLink = { url: string; title: string; image: boolean; group: string; line: number }
export type NoteTask = { text: string; done: boolean; line: number }
export type NoteCandidate = {
  line: number
  kind: 'link' | 'image' | 'task'
  before: string
  after: string
}

// Preview requests have a stricter filter than ordinary note text. Check the
// outer query and encoded destinations, including unlisted Vimeo links.
function privatePreview(value: string) {
  if (containsSecret(value)) return true
  for (let pass = 0; pass <= 3; pass++) {
    if (
      /(?:^|[\s/?&#;=:])(?:access[_-]?key|(?:private|share)[_-]?token|login|username|pwd|session(?:[_-]?id)?|bearer)\s*[:=]/i.test(
        value
      ) ||
      /(?:\/\/|\.)vimeo\.com\.?(?::\d+)?\/(?:video\/)?\d+\/[^/?#\s]/i.test(value) ||
      (/(?:\/\/|\.)vimeo\.com\.?(?::\d+)?\//i.test(value) && /[?&#]h=\S/i.test(value))
    )
      return true
    if (!value.includes('%')) return false
    const decoded = value.replace(/%([0-7][a-f\d])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (decoded === value) return false
    value = decoded
  }
  return true
}

// This checks the spelling of a link only. Never fetch a note or an image while parsing it.
export function noteURL(value: string) {
  if (
    !/^https?:\/\/[^/\\?#]/i.test(value) ||
    value.length > 3 * 16384 ||
    /^https?:\/\/[^/?#]*@/i.test(value) ||
    /[\s\\<>"`\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|%(?![\da-f]{2})/i.test(
      value
    ) ||
    privatePreview(value)
  )
    return false
  try {
    const u = new URL(value)
    const host = u.hostname.replace(/\.$/, '')
    return (
      !u.username &&
      !u.password &&
      !u.port &&
      host.length <= 253 &&
      host.includes('.') &&
      host.split('.').every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(part)) &&
      !/\.(?:local|localhost|localdomain|internal|home|lan|test|invalid|onion|example|arpa|\d+)$/i.test(host)
    )
  } catch {
    return false
  }
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
const newline = (body: string) => body.match(/\r\n?|\n/)?.[0] ?? '\n'
const partsOf = (body: string) => body.split(/(\r\n?|\n)/)
const task = /^( {0,3}-[ \t]+\[)([ xX])\][ \t]+(\S[\s\S]*)$/
const section = /^(?:#{1,6}\s+)?(?:\*\*|__)?(Связанные занятия|Материалы):?(?:\*\*|__)?:?$/i
const imageAddress = (url: string) => /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(url.split(/[?#]/, 1)[0])
const labelEscape = /[\\`*_[\]<>~|&]/g
const betweenURLs = /[,;，；](?=https?:\/\/)/i

function formattedLink(url: string, title: string, image: boolean) {
  if (!image && !title)
    return '- ' + (proseURL(url) === url && !betweenURLs.test(url) ? url : '<' + url + '>')
  const destination = /[()]/.test(url) ? '<' + url + '>' : url
  return '- ' + (image ? '!' : '') + '[' + title.replace(labelEscape, '\\$&') + '](' + destination + ')'
}

function readLink(text: string) {
  if (/^https?:\/\//i.test(text) && !/\s/.test(text) && !betweenURLs.test(text)) {
    const url = proseURL(text)
    if (noteURL(url)) return { url, title: '', image: false }
  }
  if (text.startsWith('<') && text.endsWith('>')) {
    const url = text.slice(1, -1)
    if (noteURL(url)) return { url, title: '', image: false }
  }
  const match = /^(!?)\[((?:\\.|[^\[\]\\])*)\]\((\S+)\)$/.exec(text)
  if (!match) return
  const [, bang, label, href] = match
  const angled = href.startsWith('<') && href.endsWith('>')
  if (!angled) {
    let depth = 0
    for (let i = 0; i < href.length; i++) {
      if (href[i] === '\\') i++
      else if (href[i] === '(') depth++
      else if (href[i] === ')' && --depth < 0) return
    }
    if (depth) return
  }
  const url = angled ? href.slice(1, -1) : href.replace(/\\([()])/g, '$1')
  if (!noteURL(url)) return
  return { url, title: label.replace(/\\([\\`*_[\]<>~|&])/g, '$1'), image: !!bang }
}

// Separators stay in the odd slots, including in documents with mixed line endings.
// Share one block scan between display, preview, and edits so line numbers always agree.
function* rows(parts: string[], hidden?: Set<number>) {
  let fence = ''
  let html = ''
  let ticks = 0
  let heading = -1
  let group = ''
  for (let i = 0; i < parts.length; i += 2) {
    const before = parts[i]
    const text = before.trim()
    if (!text) {
      ticks = 0
      continue
    }
    if (fence) {
      if (text.startsWith(fence) && /^(?:`+|~+)$/.test(text) && /^ {0,3}\S/.test(before)) fence = ''
      continue
    }
    if (html) {
      if (text.toLowerCase().includes(html)) html = ''
      continue
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(before)
    const tag = /^<(pre|code|script|style|textarea)\b|^<!--/i.exec(text)
    if (marker && (marker[1][0] === '~' || !text.slice(marker[1].length).includes('`'))) fence = marker[1]
    const wasCode = ticks > 0
    if (!fence && text.includes('`')) {
      for (const [run] of text.matchAll(/\\.|`+/g)) {
        if (run[0] === '`' && (!ticks || run.length === ticks)) ticks = ticks ? 0 : run.length
      }
    }
    if (fence || wasCode || ticks || tag || /^(?: {4}| {0,3}\t| {0,3}>)/.test(before)) {
      if (tag) {
        const end = tag[1] ? '</' + tag[1].toLowerCase() + '>' : '-->'
        if (!text.toLowerCase().includes(end)) html = end
      }
      hidden?.delete(heading)
      group = ''
      heading = -1
      continue
    }
    const header = section.exec(text)
    if (header) {
      group = header[1]
      heading = i
      // Hide a leftover heading after its last side link was removed. Prose below
      // it still owns the heading, as does a plain note consisting of its name.
      if (text !== group) hidden?.add(i)
      continue
    }
    const link = readLink(text.replace(/^-[ \t]+/, ''))
    const check = task.exec(before)
    if (link) {
      if (heading >= 0) hidden?.add(heading)
    } else {
      if (!check) hidden?.delete(heading)
      group = ''
    }
    heading = -1
    yield { i, line: i / 2, before, link, group, check }
  }
}

export function parseCardNotes(body: string) {
  const links: NoteLink[] = []
  const tasks: NoteTask[] = []
  const parts = partsOf(body)
  const hidden = new Set<number>()
  for (const { i, line, link, group, check } of rows(parts, hidden)) {
    if (link) {
      links.push({ ...link, group, line })
    } else if (check) {
      tasks.push({ line, text: check[3].trim(), done: check[2] !== ' ' })
    } else continue
    hidden.add(i)
  }
  if (!hidden.size) return { text: body, links, tasks }
  const visible: string[] = []
  let previous = -1
  for (let i = 0; i < parts.length; i += 2) {
    if (hidden.has(i)) continue
    if (previous >= 0) visible.push(parts[previous + 1])
    visible.push(parts[i])
    previous = i
  }
  return { text: visible.join(''), links, tasks }
}

export function toggleTask(body: string, line: number) {
  const parts = partsOf(body)
  for (const row of rows(parts)) {
    if (row.line !== line || !row.check) continue
    const at = row.check[1].length
    parts[row.i] = row.before.slice(0, at) + (row.check[2] === ' ' ? 'x' : ' ') + row.before.slice(at + 1)
    return parts.join('')
  }
  return body
}

export function removeNoteLine(body: string, line: number) {
  const parts = partsOf(body)
  for (const { i, line: index, link, check } of rows(parts)) {
    if (index !== line || (!link && !check)) continue
    parts.splice(i === parts.length - 1 && i > 0 ? i - 1 : i, 2)
    return parts.join('')
  }
  return body
}

function append(body: string, row: string) {
  if (!body) return row
  const eol = newline(body)
  return /[\r\n]$/.test(body) ? body + row + eol : body + eol + row
}

export function appendNoteLink(body: string, url: string, title = '', image = false) {
  url = url.trim()
  return noteURL(url) ? append(body, formattedLink(url, oneLine(title), image)) : body
}

export function appendNoteTask(body: string, text: string) {
  const value = oneLine(text)
  return value ? append(body, '- [ ] ' + value) : body
}

// Strip sentence punctuation and unmatched closing brackets, keeping Wikipedia-style
// parentheses and timestamps in the URL itself. Each character is visited at most twice.
function proseURL(value: string, marker = '') {
  let depth = 0
  let end = value.length
  for (const char of value) {
    if (char === '(') depth++
    if (char === ')') depth--
  }
  while (end) {
    const char = value[end - 1]
    if (char === ')' && depth < 0) depth++
    else if (!/[.,;:!?…。，、；：！？'’]/.test(char) && !(char === marker && /[_*~]/.test(char))) break
    end--
  }
  return value.slice(0, end)
}

function* inlineLinks(line: string) {
  // Alternatives consume disjoint runs. An unmatched opening bracket cannot rescan
  // all later bracket pairs or turn a megabyte of pasted text into quadratic work.
  const tokens =
    /\\.|`+|<[/a-z][^<>]*>|!?\[(?:\\.|[^\[\]\\`])*\]\((?:<https?:\/\/[^\s<>`]+>|https?:\/\/[^\s<>\[\]`]+)\)|https?:\/\/[^\s<>"«»“”\[\]{}`]+/gi
  let code = 0
  for (const match of line.matchAll(tokens)) {
    const token = match[0]
    if (token.startsWith('`')) {
      if (!code || code === token.length) code = code ? 0 : token.length
    } else if (!code && !token.startsWith('\\')) {
      const bare = /^http/i.test(token)
      for (const piece of bare ? token.split(betweenURLs) : [token]) {
        const link = readLink(bare ? proseURL(piece, line[match.index - 1]) : piece)
        if (link) yield { ...link, image: link.image || (bare && imageAddress(link.url)) }
      }
    }
  }
}

export function cleanupCandidates(body: string): NoteCandidate[] {
  const parts = partsOf(body)
  const known = new Set<string>()
  for (const { link } of rows(parts)) if (link) known.add(link.url)

  const result: NoteCandidate[] = []
  const eol = newline(body)
  for (const { i, line, before, link, check } of rows(parts)) {
    if (check || /<(?:code|pre)\b/i.test(before)) continue
    const indent = /^ */.exec(before)![0]
    if (link) {
      if (!link.image && !link.title && imageAddress(link.url))
        result.push({ line, kind: 'image', before, after: indent + formattedLink(link.url, '', true) })
      continue
    }
    const todo =
      /^ {0,3}(?:[-*•][ \t]+)?(?:(?:TODO|Надо)[ \t]*[:：][ \t]*|\[([ xX])\][ \t]+)(\S[\s\S]*)$/i.exec(before)
    if (todo) {
      const after = indent + '- [' + (todo[1]?.toLowerCase() === 'x' ? 'x' : ' ') + '] ' + todo[2]
      result.push({ line, kind: 'task', before, after })
      continue
    }

    // Only propose extra rows. The author's sentence, Markdown and repetitions stay intact.
    if (/^ {0,3}(?:\||#|\[[^\]]+\]:)/.test(before)) continue
    const additions: string[] = []
    let imagesOnly = true
    for (const item of inlineLinks(before)) {
      if (known.has(item.url)) continue
      known.add(item.url)
      additions.push(formattedLink(item.url, item.title, item.image))
      if (!item.image) imagesOnly = false
    }
    if (additions.length)
      result.push({
        line,
        kind: imagesOnly ? 'image' : 'link',
        before,
        after: [before, ...additions].join(parts[i + 1] || eol),
      })
  }
  return result
}

export function cleanCardNotes(body: string, selected: number[]) {
  if (!selected.length) return body
  const lines = new Set(selected)
  const parts = partsOf(body)
  for (const { line, after } of cleanupCandidates(body)) if (lines.has(line)) parts[2 * line] = after
  return parts.join('')
}
