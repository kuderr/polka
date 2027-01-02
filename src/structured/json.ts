// An object map or a parsed JS number would silently lose duplicate keys,
// source order, large integer IDs, trailing precision and negative zero.
export type JsonBranch = { array: boolean; items: { key: string; value: JsonValue }[] }
export type JsonValue = JsonBranch | string

export function readJson(text: string, lines = false): { root: JsonValue } | 'invalid' | 'limit' {
  let remaining = 25000

  function parse(record: string) {
    let index = 0
    function skip() {
      while (
        record[index] === ' ' ||
        record[index] === '\n' ||
        record[index] === '\r' ||
        record[index] === '\t'
      )
        index++
    }
    function consume(char: string) {
      skip()
      if (record[index] !== char) return false
      index++
      return true
    }
    // Scan containers with a bounded stack. JSON.parse validates each
    // individual literal, while the viewer keeps its original spelling.
    function literal(key = false): string {
      const start = index
      if (record[index] === '"') {
        index++
        while (index < record.length) {
          const char = record[index++]
          if (char === '"') break
          if (char === '\\') index++
        }
      } else {
        if (key) throw new SyntaxError()
        while (index < record.length && !/[\s"[\]{},:]/.test(record[index])) index++
      }
      if (index - start > 65536) throw new RangeError()
      const raw = record.slice(start, index)
      const value = JSON.parse(raw)
      return key ? value : raw
    }
    function value(depth: number): JsonValue {
      if (depth > 48 || --remaining < 0) throw new RangeError()
      const array = consume('[')
      if (!array && !consume('{')) return literal()
      const end = array ? ']' : '}'
      const items: JsonBranch['items'] = []
      if (!consume(end)) {
        do {
          skip()
          const key = array ? String(items.length) : literal(true)
          if (!array && !consume(':')) throw new SyntaxError()
          items.push({ key, value: value(depth + 1) })
        } while (consume(','))
        if (!consume(end)) throw new SyntaxError()
      }
      return { array, items }
    }
    const root = value(0)
    skip()
    if (index !== record.length) throw new SyntaxError()
    return root
  }

  try {
    text = text.replace(/^\uFEFF/, '')
    if (!lines) return { root: parse(text) }
    const records = text.split(/\r\n?|\n/, remaining + 1)
    if (records.length > remaining) return 'limit'
    const items: JsonBranch['items'] = []
    for (const [i, record] of records.entries()) {
      if (/^[ \t]*$/.test(record)) continue
      items.push({ key: String(i + 1), value: parse(record) })
    }
    if (!items.length) return 'invalid'
    return { root: { array: true, items } }
  } catch (error) {
    return error instanceof RangeError ? 'limit' : 'invalid'
  }
}
