import { alias } from './model.ts'

let graphemes: Intl.Segmenter | undefined

// Offsets for rendering are half-open UTF-16 ranges in the original string.
// Search the whole folded text first (case rules can depend on context). Only
// walk graphemes if normalization could change the boundaries, e.g. Е + ◌̈.
export function passageMatcher(query: string) {
  const words = [...new Set(alias(query).split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length)
  return (text: string) => {
    const folded = alias(text)
    const matches = words.map((word) => ({ word, at: folded.indexOf(word) })).filter(({ at }) => at >= 0)
    const ranges: number[] = []
    // Prefer the longest word at a shared start. Never emit overlapping marks,
    // even for duplicate terms or a user-entered prefix of another term.
    for (let from = 0; from < folded.length && matches.length;) {
      let start = folded.length
      let length = 0
      for (const match of matches) {
        if (match.at < from && match.at >= 0) match.at = folded.indexOf(match.word, from)
        if (match.at >= 0 && match.at < start) {
          start = match.at
          length = match.word.length
        }
      }
      if (!length) break
      from = start + length
      ranges.push(start, from)
    }
    if (
      !ranges.length ||
      (folded.length === text.length &&
        !/[\p{M}\u200d\u0130\p{Emoji_Modifier}\p{Regional_Indicator}]/u.test(text))
    )
      return ranges
    let at = 0
    let written = 0
    let offset = 0
    let start = 0
    graphemes ??= new Intl.Segmenter()
    for (const { index, segment } of graphemes.segment(text)) {
      offset += alias(segment).length
      while (at < ranges.length && (at % 2 ? ranges[at] <= offset : ranges[at] < offset)) {
        if (at % 2 === 0) start = index
        else if (!written || start >= ranges[written - 1]) {
          ranges[written++] = start
          ranges[written++] = index + segment.length
        }
        at++
      }
      if (at === ranges.length) break
    }
    ranges.length = written
    return ranges
  }
}
