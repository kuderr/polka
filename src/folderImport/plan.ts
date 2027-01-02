import policy from '../../src-tauri/src/store/folder_policy.json' with { type: 'json' }
import { containsAccessData } from '../../extension/privacy.js'
import { chain, type Folder, type Item } from '../model.ts'
import { rasterSize } from '../board/raster.ts'

export const maxFiles = 2000
export const maxBytes = 128 * 1024 * 1024
export type Problem =
  'invalid' | 'hidden' | 'private' | 'system' | 'empty' | 'large' | 'unreadable' | 'duplicate' | 'saved'
export type Skipped = { name: string; reason: Problem }
export type Candidate = {
  file: File
  directories: string[]
  digest: string
  image?: { mime: string; pixels: number }
}
export type Plan = { root: string; flat: boolean; items: Candidate[]; skipped: Skipped[] }
export type Branch = {
  key: string
  name: string
  children: Map<string, Branch>
  files: Candidate[]
  all: Candidate[]
}
type Part = Pick<Folder, 'id' | 'name'>
export type Destination = { parents: Part[]; folders: Part[] }
export type Receipt = { ids: number[]; duplicates: number[]; folders: number[] }

// Names identify library objects, never host paths. Keep the early metadata
// filter in step with store/folder_upload.rs, which checks the upload again.
export function nameProblem(name: string, role: 'file' | 'folder' | 'root'): Problem | undefined {
  if (
    !name ||
    name === '..' ||
    name.trim() !== name ||
    name.endsWith('.') ||
    /[\\/:\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    [...name].length > (role === 'file' ? 220 : 90)
  )
    return 'invalid'
  if (name.startsWith('.') || name.startsWith('~')) return 'hidden'
  const lower = name.toLowerCase()
  if (
    policy.links.some((suffix) => lower.endsWith(suffix)) ||
    (role === 'root' && policy.roots.includes(lower)) ||
    (role !== 'file' && policy.directories.includes(lower))
  )
    return 'system'
  if (
    /^[a-f0-9]{64}$/.test(lower) ||
    policy.privateSuffixes.some((suffix) => lower.endsWith(suffix)) ||
    policy.privateNames.some(
      (prefix) => lower.startsWith(prefix) && (prefix === lower || /[._-]/.test(lower[prefix.length]))
    )
  )
    return 'private'
}

function pathProblem(parts: string[], file: File, root: string, flat: boolean): Problem | undefined {
  if (
    parts.at(-1) !== file.name ||
    (!flat && (parts.length < 2 || parts[0] !== root)) ||
    parts.length > policy.maxDepth + 1
  )
    return 'invalid'
  for (const [i, name] of parts.entries()) {
    const problem = nameProblem(name, i === parts.length - 1 ? 'file' : i ? 'folder' : 'root')
    if (problem) return problem
  }
  if (!file.size) return 'empty'
  if (file.size > maxBytes) return 'large'
}

// Apply the clipboard privacy checks to plain text, including JSON credentials.
// Decode bounded, overlapping windows so the text never dwarfs a large binary.
async function mayContainSecrets(data: ArrayBuffer, signal: AbortSignal) {
  const bytes = new Uint8Array(data)
  const binary = bytes.subarray(0, 1024).includes(0)
  const decoder = new TextDecoder()
  const step = 32 * 1024
  let run = 0
  for (let start = 0; start < bytes.length; start += step) {
    // Match the server's 64-hex key check even in a binary. Yield on large
    // inputs so that the sheet's Cancel button keeps working during review.
    if (start && start % (2 * 1024 * 1024) === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
    const end = Math.min(start + step, bytes.length)
    for (let i = start; i < end; i++) {
      const c = bytes[i]
      if ((c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)) run++
      else if (run === 64) return true
      else run = 0
    }
    if (binary) continue
    const text = decoder.decode(bytes.subarray(start, start + step + 256))
    if (containsAccessData(text)) return true
    for (const match of text.matchAll(/(?:^|[^\p{L}\d_-])([\p{L}\d_-]{1,40})['"]?[ \t]*[:=][ \t]*\S/gu)) {
      if (policy.credentialFields.includes(match[1].toLowerCase().replace(/[-_]/g, ''))) return true
    }
  }
  return run === 64
}

function safeImage(file: File, data: ArrayBuffer) {
  const format = file.name.split('.').at(-1)?.toLowerCase().replace(/^jpg$/, 'jpeg')
  if (format && ['png', 'jpeg', 'webp'].includes(format)) {
    const dimensions = rasterSize(new Uint8Array(data, 0, Math.min(data.byteLength, 256 * 1024)), format)
    if (dimensions && dimensions.w > 0 && dimensions.h > 0 && dimensions.w * dimensions.h <= 16_000_000)
      return { mime: 'image/' + format, pixels: dimensions.w * dimensions.h }
  }
}

export async function inspect(
  files: File[],
  library: Pick<Item, 'attachment' | 'trashed'>[],
  signal: AbortSignal,
  progress: (inspected: number) => void
): Promise<Plan> {
  if (files.length > maxFiles) throw RangeError()
  const saved = new Set(library.filter((item) => !item.trashed).map((item) => item.attachment))
  const paths = new Set<string>()
  const rootPath = files.find((file) => file.webkitRelativePath)?.webkitRelativePath
  const flat = !rootPath
  const root = rootPath?.split('/')[0] ?? ''
  const plan: Plan = { root, flat, items: [], skipped: [] }
  // An accidentally selected Polka data/sync directory can contain the user's
  // entire library. Omit the entire subtree before reading even one file.
  const excluded = new Set<string>()
  const entries = files.map((file) => {
    const path = file.webkitRelativePath || file.name
    if (/^(polka\.sqlite|instance\.lock|collection-[a-f0-9-]+\.polka)$/i.test(file.name))
      excluded.add(path.slice(0, path.lastIndexOf('/') + 1))
    return { file, path }
  })
  const order = new Intl.Collator('en', { numeric: true })
  entries.sort((a, b) => order.compare(a.path, b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  for (const [i, { file, path }] of entries.entries()) {
    signal.throwIfAborted()
    const parts = path.split('/')
    const reason =
      pathProblem(parts, file, root, flat) ??
      (paths.has(path) ? 'invalid' : undefined) ??
      (parts.some((_, j) => excluded.has(parts.slice(0, j).join('/') + (j ? '/' : '')))
        ? 'private'
        : undefined)
    paths.add(path)
    if (reason) {
      plan.skipped.push({ name: file.name, reason })
    } else {
      try {
        const bytes = await file.arrayBuffer()
        signal.throwIfAborted()
        if (bytes.byteLength !== file.size) throw Error()
        if (await mayContainSecrets(bytes, signal)) {
          plan.skipped.push({ name: file.name, reason: 'private' })
        } else {
          const hash = await crypto.subtle.digest('SHA-256', bytes)
          signal.throwIfAborted()
          const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join(
            ''
          )
          if (saved.has(digest)) {
            plan.skipped.push({ name: path, reason: 'saved' })
          } else {
            plan.items.push({ file, directories: parts.slice(1, -1), digest, image: safeImage(file, bytes) })
          }
        }
      } catch {
        signal.throwIfAborted()
        plan.skipped.push({ name: file.name, reason: 'unreadable' })
      }
    }
    progress(i + 1)
  }
  return plan
}

// Keep every eligible path in the tree. Resolve ties in inspection order,
// even when a branch is rechecked or the same bytes occur under another name.
export function selectedPaths(plan: Plan, checked: ReadonlySet<Candidate>) {
  const selected: Candidate[] = []
  const skipped = [...plan.skipped]
  const duplicates = new Set<Candidate>()
  const seen = new Set<string>()
  for (const item of plan.items) {
    if (!checked.has(item)) continue
    if (seen.has(item.digest)) {
      duplicates.add(item)
      skipped.push({ name: item.file.webkitRelativePath || item.file.name, reason: 'duplicate' })
    } else {
      seen.add(item.digest)
      selected.push(item)
    }
  }
  return { selected, skipped, duplicates }
}

export function treeFor(root: string, items: Candidate[]) {
  const branch = (key: string, name: string): Branch => ({
    key,
    name,
    children: new Map(),
    files: [],
    all: [],
  })
  const tree = branch('', root)
  for (const item of items) {
    let parent = tree
    parent.all.push(item)
    for (const name of item.directories) {
      if (!parent.children.has(name)) parent.children.set(name, branch(parent.key + '/' + name, name))
      parent = parent.children.get(name)!
      parent.all.push(item)
    }
    parent.files.push(item)
  }
  return tree
}

// Freeze existing folder IDs at review time. Only a response to this batch
// can fill in a missing ID. A concurrent rename or creation must fail closed.
export function approve(folders: Folder[], parent: number) {
  const lineage = chain(folders, parent)
  if (parent && (lineage.at(-1)?.id !== parent || lineage[0]?.parent !== 0)) return
  const parents = lineage.map(({ id, name }) => ({ id, name }))
  const existing = new Map(folders.map((f) => [f.parent + '/' + f.name, f.id]))
  function destination(names: string[]): Destination {
    let id = parent
    return {
      parents,
      folders: names.map((name, i) => {
        id = i && !id ? 0 : (existing.get(id + '/' + name) ?? 0)
        return { id, name }
      }),
    }
  }
  function accept(destination: Destination, result: Receipt) {
    if (result.duplicates.length === 1 && !result.ids.length && !result.folders.length) return 'duplicate'
    if (
      result.ids.length !== 1 ||
      result.duplicates.length ||
      result.folders.length !== destination.folders.length ||
      result.folders.some(
        (id, i) =>
          !Number.isSafeInteger(id) ||
          id <= 0 ||
          (!!destination.folders[i].id && id !== destination.folders[i].id)
      )
    )
      throw Error()
    let id = parent
    for (const [i, part] of destination.folders.entries()) {
      existing.set(id + '/' + part.name, result.folders[i])
      id = result.folders[i]
    }
    return 'saved'
  }
  return { destination, accept }
}
