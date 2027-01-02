import { alias, type Item, type BodyHits, type ImageTexts, type Library } from './model.ts'
import { filterByTagQuery } from './tags.ts'

// For a stable shelf and a plain-text query, appending to the last word
// or adding another word can only remove matches. A deferred body can still
// contribute a match later, even after it was absent in the first results.
export function shelfSearch(items: Item[], lib: Pick<Library, 'folders' | 'tags'>, images?: ImageTexts) {
  let previous: { text: string; possible: Item[] } | undefined
  return (query: string, hits?: BodyHits) => {
    const text = query.length <= 512 && !query.includes('#') ? alias(query.trim()) : ''
    const input = previous && text.startsWith(previous.text) ? previous.possible : items
    const found = filterByTagQuery(input, query, lib, hits, images)
    previous = undefined
    // Keep at most one selective result. A broad or tag-only query should
    // not retain another full array. Sorting the returned rows is safe.
    if (text && found.length < items.length / 4) {
      let next = 0
      const possible = input.filter((item) => {
        if (item === found[next]) {
          next++
          return true
        }
        return item.bodyPartial
      })
      if (possible.length < items.length / 4) previous = { text, possible }
    }
    return found === items ? found.slice() : found
  }
}
