import { useEffect, useMemo, useState } from 'react'
import { tr } from './i18n'
import { explain, type Api } from './api'
import { alias, type BodyHits, type Item, type Library } from './model'
import { parseTagQuery } from './tags'

// A complete text search must include words beyond the shelf excerpt. Ask
// for word positions only. Folder, tag and view filters stay on the client.
const hasLongNotes = new WeakMap<Item[], boolean>()
function needsBodies(items: Item[]) {
  let partial = hasLongNotes.get(items)
  if (partial === undefined) {
    partial = items.some((i) => i.bodyPartial)
    hasLongNotes.set(items, partial)
  }
  return partial
}

type Reply = { generation: string; rev: number; hits: { id: number; terms: number[] }[] }
type Search = { api: Api; terms: string[]; generation: string; ids?: number[]; query: string; items: Item[] }
type Result = { search: Search; hits?: BodyHits; error?: string }

async function fetchHits(search: Search, signal: AbortSignal, retry = true): Promise<BodyHits> {
  let revision: number | undefined
  const hits = new Map<number, Set<string>>()
  const { terms, api, generation, ids } = search
  for (let at = 0; at < terms.length; at += 256) {
    const words = terms.slice(at, at + 256)
    const result = await api.rpc<Reply>('bodySearch', { terms: words, ids }, signal)
    if (result.generation !== generation)
      throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
    // Never combine matches from two versions of the same note when a
    // long query spans multiple requests. Retry once after a concurrent edit.
    if (revision !== undefined && result.rev !== revision) {
      if (retry) return fetchHits(search, signal, false)
      throw Error(tr('Данные изменились в другом окне. Обновите библиотеку и повторите.'))
    }
    revision = result.rev
    for (const row of result.hits) {
      let found = hits.get(row.id)
      if (!found) hits.set(row.id, (found = new Set()))
      for (const index of row.terms) found.add(words[index])
    }
  }
  return hits
}
export function useBodyQuery(api: Api, lib: Library, query?: string, board?: ReadonlyMap<number, Item>) {
  const [result, setResult] = useState<Result>()
  const [attempt, retry] = useState(0)
  const generation = lib.generation ?? lib.identity
  const search = useMemo(() => {
    if (!api || !generation || !query?.trim() || (!board && !needsBodies(lib.items))) return
    const { text, missing } = parseTagQuery(query, lib.tags)
    if (missing || !text) return
    const terms = [...new Set(alias(text).split(/\s+/).filter(Boolean))]
    const ids =
      board && [...board.values()].filter((item) => !item.trashed && item.bodyPartial).map((item) => item.id)
    if (ids && !ids.length) return
    if (terms.length) return { api, terms, generation, ids, query, items: lib.items }
  }, [api, lib.items, lib.tags, generation, query, board, attempt])
  useEffect(() => {
    if (!search) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      fetchHits(search, signal).then(
        (hits) => {
          if (!signal.aborted) setResult({ search, hits })
        },
        (err) => {
          if (signal.aborted) return
          setResult({ search, error: explain(err) })
        }
      )
    }, 60)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [search])
  const hits = useMemo(() => {
    if (!search || !result?.hits) return
    const previous = result.search
    if (previous === search) return result.hits
    // An unrelated edit revalidates the same shelf query. Don't remove a
    // selected or previewed note while its unchanged body is being checked.
    if (
      search.ids ||
      previous.ids ||
      search.api !== previous.api ||
      search.generation !== previous.generation ||
      search.query !== previous.query ||
      search.terms.join(' ') !== previous.terms.join(' ')
    )
      return
    const versions = new Map<number, number>()
    for (const item of previous.items) {
      if (item.bodyPartial && result.hits.has(item.id)) versions.set(item.id, item.updated)
    }
    const retained = new Map<number, ReadonlySet<string>>()
    for (const item of search.items) {
      if (item.bodyPartial && versions.get(item.id) === item.updated)
        retained.set(item.id, result.hits.get(item.id)!)
    }
    return retained
  }, [result, search])
  return {
    retry: () => retry((n) => n + 1),
    hits,
    pending: !!search && result?.search !== search,
    error: result && result.search === search ? result.error : undefined,
  }
}
