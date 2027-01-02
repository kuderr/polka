import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { explain, referenceWriter } from '../api'
import { hasBoardDraft, type BoardFile } from '../board/document'
import { boardItemIds, boardItems, cardSizes } from '../board/images'
import { savePlacement } from '../board/placement'
import { makeCards, sceneLimit, type Block, type Point } from '../board/scene'
import { tr } from '../i18n'
import type { BoardInfo, Library } from '../model'
import type { LiveCatalog } from './catalog'

export type BoardProps = LiveCatalog & { file: BoardFile; pending: boolean }
type Move = { id: string; from: Point; to: Point }
type Addition = { cards: Block[]; imported: boolean }
type Edit = Move | Addition
type Journal = { version: number; undo: Edit[]; redo: Edit[] }
type Stamp = Pick<BoardInfo, 'id' | 'version'>
type Source = { files: File[]; point: Point } | { item: number; point: Point }

export const formats = 'image/png,image/jpeg,image/webp,image/gif,image/bmp'

// An HTML drag can include a URL, markup and a file. Only accept raster
// files explicitly supplied by the user. Never follow URLs from the event.
async function image(file: File) {
  if (!file.size || file.size > 128 * 1024 * 1024) throw Error(tr('Нужен непустой файл до 128 МБ'))
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()))
  const type = head.startsWith('\x89PNG\r\n\x1a\n')
    ? 'png'
    : head.startsWith('\xff\xd8\xff')
      ? 'jpeg'
      : head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP'
        ? 'webp'
        : head.startsWith('GIF87a') || head.startsWith('GIF89a')
          ? 'gif'
          : head.startsWith('BM')
            ? 'bmp'
            : ''
  if (!type) throw Error(tr('Выбери изображение PNG, JPG, WebP, GIF или BMP'))
  return file.type === 'image/' + type
    ? file
    : new File([file], file.name || 'image.' + type, { type: 'image/' + type })
}

function check(lib: Library, generation: string, file: BoardFile) {
  if ((lib.generation ?? lib.identity) !== generation)
    throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
  const board = lib.boards?.find((b) => b.id === file.id)
  if (board?.version !== file.version || board.scope !== file.scope)
    throw Error(tr('Доска изменилась в другом окне'))
  if (hasBoardDraft(generation, board)) throw Error(tr('Сначала сохрани правки на этой доске.'))
}

// A completed drag is one save. Insertions and their inverses use Polka's
// versioned placement transaction. Keep only the deltas in this open panel.
export function useEdits({ api, lib, file, refresh, pending }: BoardProps, reveal: (cards: Block[]) => void) {
  const generation = lib.generation ?? lib.identity!
  const [unlocked, unlock] = useState(false)
  const [saving, save] = useState(false)
  const [message, tell] = useState('')
  const [journal, record] = useState<Journal>({ version: file.version, undo: [], redo: [] })
  const task = useRef<AbortController | null>(null)
  const busy = saving || pending || journal.version > file.version
  const editing = unlocked && !busy && !!lib.boardPlacement
  const undo = file.version === journal.version && journal.undo.at(-1)
  const redo = file.version === journal.version && journal.redo.at(-1)
  const recent = useMemo(() => {
    const ids: number[] = []
    for (let i = journal.undo.length - 1; i >= 0 && ids.length < 24; i--) {
      const step = journal.undo[i]
      if ('cards' in step) ids.push(...step.cards.slice(0, 24 - ids.length).map((card) => card.item!))
    }
    return ids
  }, [journal])
  useLayoutEffect(() => () => task.current?.abort(), [])
  useLayoutEffect(() => {
    if (!saving && journal.version < file.version) {
      record({ version: file.version, undo: [], redo: [] })
      if (unlocked) tell((current) => current || tr('Доска изменилась в другом окне'))
    }
  }, [saving, file.version, journal.version, unlocked])
  useLayoutEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => tell(''), 5000)
    return () => clearTimeout(timeout)
  }, [message])

  async function run(action: Move | Source | 'undo' | 'redo') {
    if (!editing || task.current) return
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    save(true)
    tell('')
    let imported = false
    try {
      check(lib, generation, file)
      const { id, scope, version } = file
      const writer = referenceWriter(api, generation, { id, scope, version, signal })
      const { scene } = file
      const back = action === 'undo'
      let edit: Edit
      if (typeof action === 'string') {
        const last = back ? undo : redo
        if (!last) return
        edit = last
      } else if ('from' in action) edit = action
      else {
        const ids = new Set<number>()
        if ('item' in action) ids.add(action.item)
        else {
          if (!action.files.length) return
          if (scene.nodes.length + action.files.length > 3000)
            throw Error(tr('Для следующих материалов создайте ещё одну доску'))
          const files: File[] = []
          for (const file of action.files) {
            signal.throwIfAborted()
            files.push(await image(file))
          }
          check(await refresh(), generation, file)
          for (const f of files) {
            signal.throwIfAborted()
            const result = await writer.upload(f, { folder: Math.max(scope, 0), plan: 0 })
            if (result.ids.length) imported = true
            for (const id of [...result.ids, ...result.duplicates]) ids.add(id)
          }
        }
        signal.throwIfAborted()
        const fresh = await refresh()
        signal.throwIfAborted()
        check(fresh, generation, file)
        const items = boardItems(ids, fresh.items)
        if (!ids.size || items.size !== ids.size || [...items.values()].some((item) => item.trashed))
          throw Error(tr('Материал недоступен'))
        const existing = boardItemIds(scene.nodes)
        const freshIds = [...ids].filter((id) => !existing.has(id))
        if (!freshIds.length) {
          tell(tr('Уже на доске «{name}»', { name: file.name }))
          reveal(scene.nodes.filter((n) => n.item && ids.has(n.item)))
          return
        }
        const sizes = await cardSizes(
          api,
          freshIds.filter((id) => items.get(id)?.cover),
          (id) => items.get(id),
          () => !signal.aborted
        )
        edit = { cards: makeCards(scene, freshIds, action.point, sizes, 'nearby'), imported }
      }
      signal.throwIfAborted()
      check(lib, generation, file)
      let stamp: Stamp
      if ('cards' in edit) {
        const { cards } = edit
        const limit = sceneLimit({ ...scene, nodes: back ? scene.nodes : scene.nodes.concat(cards) })
        if (limit) throw Error(limit)
        stamp = await savePlacement(
          writer,
          file,
          cards,
          cards.map((card) => card.item!),
          back ? 'undo' : 'add'
        )
      } else {
        const move = edit
        const block = scene.nodes.find((n) => n.id === move.id)
        if (block?.kind !== 'card') throw Error(tr('Материал недоступен'))
        const nodes = scene.nodes.map((n) => (n === block ? { ...n, ...(back ? move.from : move.to) } : n))
        const next = { ...scene, nodes }
        const limit = sceneLimit(next)
        if (limit) throw Error(limit)
        stamp = await writer.rpc<Stamp>('saveBoard', { id, version, scope, name: file.name, scene: next })
      }
      signal.throwIfAborted()
      if (stamp.id !== id || stamp.version <= version) throw Error(tr('Доска изменилась в другом окне'))
      record({
        version: stamp.version,
        undo: back ? journal.undo.slice(0, -1) : [...journal.undo.slice(-64), edit],
        redo: back ? [...journal.redo, edit] : action === 'redo' ? journal.redo.slice(0, -1) : [],
      })
      if ('cards' in edit) {
        if (!back) reveal(edit.cards)
        else if (edit.imported) tell(tr('Изображения остались на полке'))
      }
      await refresh()
    } catch (error) {
      if (!signal.aborted) {
        tell(explain(error) + (imported ? ' · ' + tr('Изображения остались на полке') : ''))
        await refresh()
      }
    } finally {
      if (!signal.aborted) {
        task.current = null
        save(false)
      }
    }
  }
  return {
    recent,
    unlocked,
    editing,
    busy,
    saving,
    message,
    tell,
    run,
    canUndo: editing && !!undo,
    canRedo: editing && !!redo,
    toggle: () => {
      if (busy) return
      if (!unlocked && hasBoardDraft(generation, file)) {
        tell(tr('Сначала сохрани правки на этой доске.'))
        return
      }
      tell('')
      unlock(!unlocked)
    },
  }
}
