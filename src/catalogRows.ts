import { tr } from './i18n.ts'
import type { Item, Library } from './model'

const columns = [
  'id',
  'folder',
  'kind',
  'title',
  'url',
  'body',
  'description',
  'filename',
  'attachment',
  'cover',
  'size',
  'state',
  'created',
  'updated',
  'trashed',
  'manual',
  'originalCover',
] as const satisfies readonly (keyof Item)[]

function invalid(): never {
  throw Error(tr('Ошибка сервера') + ' (itemRows)')
}

export type CatalogResponse = Omit<Library, 'items'> & {
  items: unknown[]
  itemRows?: unknown
  itemColumns?: unknown
  bodyPreview?: unknown
}

// Tags travel as sparse pairs. Every changed material is sent with its full
// membership, including an empty set after removal of the final tag. Attach
// the IDs to those fresh objects only. An unrelated delta never scans the shelf.
function withTags(view: CatalogResponse): Library {
  const { itemTags } = view
  if (itemTags !== undefined) {
    if (!Array.isArray(itemTags)) invalid()
    if (itemTags.length) {
      // Cards arrive in descending ID order. SQLite streams memberships by
      // (item, tag) ascending. Walk the two lists once, allocating exactly one
      // right-sized array per tagged card. The same order applies to deltas.
      const items = view.items as Item[]
      let card = items.length - 1
      for (let start = 0; start < itemTags.length;) {
        const id = itemTags[start]?.[0]
        if (!Number.isSafeInteger(id) || id <= 0) invalid()
        while (card >= 0 && items[card].id < id) card--
        if (items[card]?.id !== id) invalid()
        let end = start + 1
        while (end < itemTags.length && itemTags[end]?.[0] === id) end++
        const ids = new Array<number>(end - start)
        let previous = 0
        for (let index = start; index < end; index++) {
          const pair = itemTags[index]
          if (
            !Array.isArray(pair) ||
            pair.length !== 2 ||
            !Number.isSafeInteger(pair[1]) ||
            pair[1] <= previous
          )
            invalid()
          previous = ids[index - start] = pair[1]
        }
        items[card--].tagIds = ids
        start = end
      }
    }
    delete view.itemTags
  }
  return view as Library
}

function excerpt(item: Item, value: unknown, version: unknown) {
  if (
    version !== 2 ||
    !value ||
    typeof value !== 'object' ||
    !('preview' in value) ||
    typeof value.preview !== 'string' ||
    value.preview.length < 1024 ||
    value.preview.length > 2048 ||
    !('bytes' in value) ||
    typeof value.bytes !== 'number' ||
    !Number.isSafeInteger(value.bytes) ||
    value.bytes <= 2048
  )
    invalid()
  item.bodyByteLength = value.bytes
  item.bodyPartial = true
  item.body = value.preview
}

// Old servers ignore the request flag and still send named objects.
export function decodeCatalog(view: CatalogResponse): Library {
  const { itemColumns: keys, items } = view
  if (!Array.isArray(items)) invalid()
  if (view.itemRows === undefined && keys === undefined) {
    for (const item of items as Item[]) {
      if (!item || Array.isArray(item)) invalid()
      if (typeof item.body !== 'string' && (item.body !== undefined || view.bodyPreview !== undefined)) {
        excerpt(item, item.body, view.bodyPreview)
      }
    }
    return withTags(view)
  }
  if (
    view.itemRows !== 1 ||
    !Array.isArray(keys) ||
    keys.length !== columns.length ||
    columns.some((key, index) => keys[index] !== key) ||
    view.delta
  )
    invalid()
  // Reuse the outer list and release each row as soon as its card is decoded.
  for (let i = 0; i < items.length; ++i) {
    const row = items[i]
    if (
      !Array.isArray(row) ||
      row.length !== columns.length ||
      typeof row[0] !== 'number' ||
      typeof row[1] !== 'number' ||
      (row[2] !== 'link' && row[2] !== 'file' && row[2] !== 'image' && row[2] !== 'note') ||
      typeof row[3] !== 'string' ||
      typeof row[4] !== 'string' ||
      typeof row[6] !== 'string' ||
      typeof row[7] !== 'string' ||
      typeof row[8] !== 'string' ||
      typeof row[9] !== 'string' ||
      typeof row[10] !== 'number' ||
      (row[11] !== 'ready' && row[11] !== 'pending' && row[11] !== 'fetching' && row[11] !== 'missing') ||
      typeof row[12] !== 'number' ||
      typeof row[13] !== 'number' ||
      typeof row[14] !== 'number' ||
      typeof row[15] !== 'number' ||
      typeof row[16] !== 'string'
    )
      invalid()
    const material: Item = {
      id: row[0],
      folder: row[1],
      kind: row[2],
      title: row[3],
      url: row[4],
      body: typeof row[5] === 'string' ? row[5] : '',
      description: row[6],
      filename: row[7],
      attachment: row[8],
      cover: row[9],
      size: row[10],
      state: row[11],
      created: row[12],
      updated: row[13],
      trashed: row[14],
      manual: row[15],
      originalCover: row[16],
    }
    if (typeof row[5] !== 'string') excerpt(material, row[5], view.bodyPreview)
    items[i] = material
  }
  delete view.itemRows
  delete view.itemColumns
  return withTags(view)
}
