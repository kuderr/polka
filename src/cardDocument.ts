import { noteURL } from './cardNotes.ts'
import { containsSecret, type Item } from './model.ts'
import { tr } from './i18n.ts'

type Content = Pick<Item, 'id' | 'title' | 'url' | 'body' | 'bodyPartial'>

// Leave room for .md, browser collision suffixes and the desktop dialog's
// 220-character limit. Stop before a whole code point, even on a UTF-8 volume.
function filename(title: string, id: number) {
  const clean = title
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff<>:"/\\|?*]+/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .replace(/\.md$/i, '')
  let name = ''
  let length = 0
  const encoder = new TextEncoder()
  for (const point of clean) {
    length += encoder.encode(point).length
    if (length > 200) break
    name += point
  }
  name = name.replace(/[. ]+$/, '')
  if (!name || /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i.test(name))
    name = 'Polka-' + id
  return name + '.md'
}

// These are generated fields. Do not apply the escaping to the author's
// Markdown, including intentional repetitions and original line endings.
const label = (value: string) =>
  value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]<>~|&#])/g, '\\$1')

function sensitive(text: string) {
  if (containsSecret(text)) return true
  // Embedded links belong to the author. Warn about local, signed or
  // otherwise private addresses without removing them from the document.
  for (const [url] of text.matchAll(/(?:https?|file):\/\/[^\s<>"`]+/gi)) {
    if (!noteURL(url)) return true
  }
  return false
}

export function cardDocument(card: Content, tags: readonly string[] = []) {
  if (card.bodyPartial) throw Error(tr('Материал недоступен'))
  const privateTitle = sensitive(card.title) || /^[\da-f]{32,}$/i.test(card.title.trim())
  const source = card.url.trim()
  const header = ['# ' + (label(card.title) || 'Polka')]
  const omitted = !!source && !noteURL(source)
  if (source && !omitted) header.push('<' + source + '>')
  if (tags.length) header.push(tags.map((name) => '#' + label(name)).join(' · '))
  return {
    name: filename(privateTitle ? '' : card.title, card.id),
    text: header.join('\n\n') + (card.body ? '\n\n' + card.body : '\n'),
    sensitive: privateTitle || sensitive(card.body) || tags.some(sensitive),
    omitted,
  }
}
