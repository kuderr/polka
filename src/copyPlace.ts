import { descend, type Library, type Place } from './model'
import { ordered, scopeOf, sortNames, type Sort } from './shelf'
import { copyMarkdown } from './share'

function readSort(key: string) {
  const value = localStorage.getItem(key)
  return value && Object.hasOwn(sortNames, value) ? (value as Sort) : undefined
}

// Use the clicked destination's saved order, even while another shelf is
// filtered. Copying should never change the current location or selection.
export function copyPlace(lib: Library, p: Place) {
  if (p.type === 'trash') return copyMarkdown([])
  if (p.type === 'plan') {
    const steps = lib.steps.filter((step) => step.plan === p.id)
    return copyMarkdown(
      lib.items,
      steps.sort((a, b) => a.position - b.position)
    )
  }
  const folders = p.type === 'folder' ? descend(lib.folders, p.id) : null
  const items = lib.items.filter(
    (item) => !item.trashed && (!folders || folders.has(item.folder)) && (p.type !== 'inbox' || !item.folder)
  )
  const scope = scopeOf(p)
  const saved = lib.orders?.find((o) => o.scope === scope)
  const sort =
    readSort('polka.sort.' + (lib.identity ?? '') + '.' + scope) ??
    (saved ? 'manual' : (readSort('polka.sort') ?? 'recent'))
  return copyMarkdown(ordered(items, sort, saved?.ids))
}
