// Canvas creates a TextMetrics object per measurement. Testing every growing
// prefix of thousands of labels can keep hundreds of thousands of objects live
// until export finishes. Consume short runs and only search at a line break.
export function pictureLines(text: string, width: number, limit: number, measure: (text: string) => number) {
  const lines: string[] = []
  const run: string[] = []
  let part = ''
  function flush() {
    while (run.length && lines.length < limit) {
      // A single wide glyph still has to make progress in a narrow block.
      if (!part) part = run.shift()!
      if (!run.length) return
      const whole = part + run.join('')
      if (measure(whole) <= width) {
        part = whole
        run.length = 0
        return
      }
      let low = 0,
        high = run.length
      while (low + 1 < high) {
        const mid = (low + high) >>> 1
        if (measure(part + run.slice(0, mid).join('')) <= width) low = mid
        else high = mid
      }
      part += run.splice(0, low).join('')
      const next = run.shift()!
      // Prefer whole words. URLs and scripts without spaces can still wrap
      // at a Unicode code point boundary.
      const split = next === ' ' ? -1 : part.lastIndexOf(' ')
      if (split > 0) {
        lines.push(part.slice(0, split).trimEnd())
        part = part.slice(split + 1) + next
      } else {
        lines.push(part.trimEnd())
        part = next.trimStart()
      }
    }
  }
  for (const char of text) {
    if (char !== '\n') run.push(char)
    if (run.length < 32 && char !== '\n') continue
    flush()
    if (lines.length >= limit) break
    if (char === '\n') {
      lines.push(part.trimEnd())
      part = ''
      if (lines.length >= limit) break
    }
  }
  flush()
  if (part && lines.length < limit) lines.push(part)
  else if (part && lines.length) {
    const chars = Array.from(lines[lines.length - 1])
    while (chars.length && measure(chars.join('') + '…') > width) chars.pop()
    lines[lines.length - 1] = chars.join('').trimEnd() + '…'
  }
  return lines
}
