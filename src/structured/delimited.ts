// Files are bounded in Reader. A tiny file full of separators can still produce
// millions of empty cells, so limit the structure before allocating it.
const limits = { rows: 50000, columns: 256, cells: 200000, field: 65536 }
const candidates = [',', ';', '\t']

function guessSeparator(text: string) {
  // Prefer a delimiter found on most records. A decimal comma or commas in a
  // quoted description should not turn a semicolon export into a wider table.
  const lines = [0, 0, 0]
  const totals = [0, 0, 0]
  const seen = new Set<number>()
  let quotes = false
  let records = 0
  let decimalCommas = 0
  for (let i = 0; i < text.length && records < 20; i++) {
    const char = text[i]
    if (char === '"') quotes = !quotes
    if (quotes) continue
    if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      seen.clear()
      records++
      continue
    }
    const j = candidates.indexOf(char)
    if (j < 0) continue
    if (char === ',' && /[0-9]/.test(text[i - 1]) && /[0-9]/.test(text[i + 1])) decimalCommas++
    totals[j]++
    if (!seen.has(j)) lines[j]++
    seen.add(j)
  }
  let best = 0
  for (let i = 1; i < candidates.length; i++) {
    if (lines[i] > lines[best] || (lines[i] === lines[best] && totals[i] > totals[best])) best = i
  }
  // A file without headings can contain a decimal comma in every number.
  if (best === 0 && totals[0] && decimalCommas === totals[0]) {
    if (lines[2] === lines[0]) return '\t'
    if (lines[1] === lines[0]) return ';'
  }
  return candidates[best]
}

export function readTable(text: string, tsv = false, sample?: number): string[][] | 'limit' | 'invalid' {
  text = text.replace(/^\uFEFF/, '')
  const directive = !tsv && /^sep=([,;\t])(?:\r\n|\r|\n)/i.exec(text)
  const separator = tsv ? '\t' : directive ? directive[1] : guessSeparator(text)
  let i = directive ? directive[0].length : 0
  let cells = 0
  const rows: string[][] = []
  while (i < text.length) {
    if (rows.length >= limits.rows) return 'limit'
    const row: string[] = []
    for (;;) {
      if (++cells > limits.cells || row.length >= limits.columns) return 'limit'
      if (text[i] === '"') {
        const start = ++i
        // Search forward only. Inside a quoted field, delimiters and line
        // endings are data and two consecutive quotes encode one quote.
        for (;;) {
          i = text.indexOf('"', i)
          if (i < 0) return 'invalid'
          if (i - start > 2 * limits.field) return 'limit'
          if (text[i + 1] !== '"') break
          i += 2
        }
        row.push(text.slice(start, i).replaceAll('""', '"'))
        i++
        while (text[i] === ' ') i++
        if (i < text.length && text[i] !== separator && text[i] !== '\n' && text[i] !== '\r') return 'invalid'
      } else {
        const start = i
        while (i < text.length && text[i] !== separator && text[i] !== '\n' && text[i] !== '\r') {
          if (text[i] === '"') return 'invalid'
          i++
        }
        row.push(text.slice(start, i))
      }
      if (row.at(-1)!.length > limits.field) return 'limit'
      if (text[i] !== separator) break
      i++
    }
    rows.push(row)
    if (sample && rows.length === sample) break
    if (text[i] === '\r') i++
    if (text[i] === '\n') i++
  }
  return rows.length ? rows : 'invalid'
}
