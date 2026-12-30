import type { Item, Step } from './model.ts'
import { webURL, containsSecret } from './model.ts'

// A selection contains the visible references. Private annotations, file paths,
// connection keys and attachment URLs never get appended implicitly.
const title = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]<>~|&])/g, '\\$1')
const href = (s: string) =>
  s.replace(/[\s()<>\\\u0000-\u001f\u007f]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))

type Row = Pick<Item, 'id' | 'url' | 'title' | 'trashed'>
export function markdown(items: readonly Row[], steps?: readonly Step[]) {
  const lines: string[] = []
  function add(row: Row, mark: string) {
    if (row.trashed) return
    const privateTitle = containsSecret(row.title) || /^[\da-f]{32,}$/i.test(row.title.trim())
    const text = privateTitle ? '…' : title(row.title) || '…'
    const link = row.url.trim()
    lines.push(
      '- ' + mark + (webURL(link) && !containsSecret(link) ? '[' + text + '](' + href(link) + ')' : text)
    )
  }
  if (steps) {
    const source = new Map(items.map((item) => [item.id, item]))
    for (const step of steps) {
      const row = source.get(step.item)
      if (row) add(row, step.done ? '[x] ' : '[ ] ')
    }
  } else {
    for (const item of items) add(item, '')
  }
  return lines.join('\n')
}
