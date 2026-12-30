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
}

// Old servers ignore the request flag and still send named objects.
export function decodeCatalog(view: CatalogResponse): Library {
  const { itemColumns: keys, items } = view
  if (!Array.isArray(items)) invalid()
  if (view.itemRows === undefined && keys === undefined) {
    if (items.some(Array.isArray)) invalid()
    return view as Library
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
      typeof row[5] !== 'string' ||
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
    items[i] = {
      id: row[0],
      folder: row[1],
      kind: row[2],
      title: row[3],
      url: row[4],
      body: row[5],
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
    } satisfies Item
  }
  delete view.itemRows
  delete view.itemColumns
  return view as Library
}
