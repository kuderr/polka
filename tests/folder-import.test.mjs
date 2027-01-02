import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import {
  approve,
  inspect,
  maxBytes,
  maxFiles,
  nameProblem,
  selectedPaths,
  treeFor,
} from '../src/folderImport/plan.ts'

const digest = (data) => createHash('sha256').update(data).digest('hex')
function entry(relative, data, name = relative.split('/').at(-1)) {
  const file = new File([data], name)
  Object.defineProperty(file, 'webkitRelativePath', { value: relative })
  return file
}
function scan(files, items = []) {
  return inspect(files, items, new AbortController().signal, () => {})
}

test('folder import filters metadata before opening any body, including a complete profile or sync subtree', async () => {
  let opened = 0
  const refused = [
    ['Course/.cache/readme', 'hidden'],
    ['Course/./hidden', 'invalid'],
    ['Course/../private', 'invalid'],
    ['Course//bad', 'invalid'],
    ['/Course/a', 'invalid'],
    ['Course/X:\\bin', 'invalid'],
    ['Course/node_modules/foo', 'system'],
    ['Course/Sample.APP/Contents/readme', 'system'],
    ['Course/shortcut.lnk', 'system'],
    ['Course/Access.KEY', 'private'],
    ['Course/id_rsa.pub', 'private'],
    ['Course/credentials.json', 'private'],
    ['Course/Profile/polka.sqlite', 'private'],
    ['Course/Profile/z.jpg', 'private'],
    ['Course/Polka/collection-a2f4.polka', 'private'],
    ['Course/Polka/objects/file.bin', 'private'],
    ['Course/' + 'a/'.repeat(32) + 'readme', 'invalid'],
    ['Course/' + 'á'.repeat(91) + '/readme', 'invalid'],
    ['Course/' + '📚'.repeat(221), 'invalid'],
    ['Course/invisible\u202e.txt', 'invalid'],
    ['Course/mismatch', 'invalid', 3, 'other'],
    ['Course/blank.txt', 'empty', 0],
    ['Course/large.jpg', 'large', maxBytes + 1],
    ['Another/bad', 'invalid'],
  ]
  const plan = await scan(
    refused.map(([webkitRelativePath, , size = 1, name]) => ({
      webkitRelativePath,
      size,
      name: name ?? webkitRelativePath.split('/').at(-1),
      arrayBuffer() {
        opened++
      },
    }))
  )
  assert.equal(opened, 0)
  assert.equal(plan.items.length, 0)
  assert.deepEqual(plan.skipped.map((s) => s.reason).sort(), refused.map(([, reason]) => reason).sort())
  assert.equal(nameProblem('Users', 'root'), 'system')
  assert.equal(nameProblem('root', 'file'), undefined)
  assert.equal(nameProblem('📚'.repeat(220), 'file'), undefined)
  assert.equal(nameProblem('é'.repeat(90), 'folder'), undefined)
  assert.equal(nameProblem('safe.jpeg', 'file'), undefined)
  await assert.rejects(scan(Array(maxFiles + 1).fill({})), RangeError)
})

test('folder import checks file content locally and keeps alternate paths until selection', async () => {
  const files = [
    entry('Course/2. Examples/copy.txt', 'same'),
    entry('Course/1. Lesson/first.txt', 'same'),
    entry('Course/1. Lesson/old.txt', 'already in library'),
    entry('Course/2. Examples/new.txt', 'trashed'),
    entry('Course/3. Practice/session.txt', 'f'.repeat(64)),
    entry('Course/3. Practice/login.json', '{"password":"example"}'),
    entry('Course/3. Practice/note.txt', ' '.repeat(32762) + '-----BEGIN PRIVATE KEY-----'),
    entry('Course/3. Practice/moved.txt', 'changed'),
  ]
  files.at(-1).arrayBuffer = async () => new ArrayBuffer(0)
  const plan = await scan(files, [
    { attachment: digest('already in library'), trashed: 0 },
    { attachment: digest('trashed'), trashed: 1 },
  ])
  assert.equal(plan.flat, false)
  assert.deepEqual(
    plan.items.map((it) => it.file.name),
    ['first.txt', 'copy.txt', 'new.txt']
  )
  assert.deepEqual(plan.skipped.map((s) => s.reason).sort(), [
    'private',
    'private',
    'private',
    'saved',
    'unreadable',
  ])
  assert.equal(plan.items[0].digest, digest('same'))
  assert.deepEqual(plan.items[0].directories, ['1. Lesson'])
  const tree = treeFor(plan.root, plan.items)
  assert.deepEqual([...tree.children.keys()], ['1. Lesson', '2. Examples'])
  assert.deepEqual(tree.children.get('1. Lesson').files, [plan.items[0]])
  assert.equal(tree.children.get('3. Practice'), undefined)
  const { selected, skipped } = selectedPaths(plan, new Set(plan.items))
  assert.deepEqual(selected, [plan.items[0], plan.items[2]])
  assert.deepEqual(skipped, [...plan.skipped, { name: 'Course/2. Examples/copy.txt', reason: 'duplicate' }])
})

test('the first checked path wins across branches without rereading any files', async () => {
  const files = ['B/copy.txt', 'B/notes.txt', 'A/notes.txt'].map((path) => entry('Course/' + path, 'same'))
  const plan = await scan(files)
  for (const file of files) file.arrayBuffer = () => assert.fail('files were already checked')
  const [a, b, c] = plan.items
  const checked = new Set([c, b, a])
  const pick = () => selectedPaths(plan, checked)
  assert.deepEqual(pick().selected, [a])
  assert.deepEqual(
    pick().skipped.map((s) => s.name),
    ['Course/B/copy.txt', 'Course/B/notes.txt']
  )
  checked.delete(a)
  assert.deepEqual(pick().selected, [b])
  assert.deepEqual(pick().skipped, [{ name: 'Course/B/notes.txt', reason: 'duplicate' }])
  checked.delete(b)
  assert.deepEqual(pick().selected, [c])
  assert.deepEqual(pick().skipped, [])
  checked.add(a)
  assert.deepEqual(pick().selected, [a])
  checked.clear()
  assert.deepEqual(pick().selected, [])
  assert.deepEqual(pick().skipped, [])
  assert.deepEqual(plan.skipped, [])
})

test('flat picker asks for a root, cancellation stops before the next read', async () => {
  const files = [new File(['one'], 'a.md'), new File(['two'], 'b.md')]
  const plan = await scan(files)
  assert.equal(plan.flat, true)
  assert.equal(plan.root, '')
  assert.equal(plan.items.length, 2)
  assert.deepEqual(plan.items[0].directories, [])
  const controller = new AbortController()
  let reads = 0
  files[1].arrayBuffer = async () => {
    reads++
    return new ArrayBuffer(0)
  }
  await assert.rejects(
    inspect(files, [], controller.signal, () => controller.abort()),
    { name: 'AbortError' }
  )
  assert.equal(reads, 0)
})

test('folder receipts are scoped to the exact approved path and cannot adopt an unrelated branch', () => {
  const folders = [
    { id: 1, name: 'Course', parent: 0 },
    { id: 2, name: 'Project', parent: 0 },
    { id: 3, name: 'Lesson', parent: 1 },
    { id: 4, name: 'Root', parent: 2 },
  ]
  assert.equal(approve(folders, 99), undefined)
  const approved = approve(folders, 4)
  const path = approved.destination(['Course', 'Lesson'])
  assert.deepEqual(path.parents, [
    { id: 2, name: 'Project' },
    { id: 4, name: 'Root' },
  ])
  assert.deepEqual(path.folders, [
    { id: 0, name: 'Course' },
    { id: 0, name: 'Lesson' },
  ])
  assert.throws(() => approved.accept(path, { ids: [2], duplicates: [], folders: [1] }))
  assert.equal(approved.accept(path, { ids: [], duplicates: [12], folders: [] }), 'duplicate')
  assert.deepEqual(path, approved.destination(['Course', 'Lesson']))
  assert.equal(approved.accept(path, { ids: [9], duplicates: [], folders: [5, 6] }), 'saved')
  const next = approved.destination(['Course', 'Lesson', 'Slides'])
  assert.deepEqual(
    next.folders.map((p) => p.id),
    [5, 6, 0]
  )
  assert.throws(() => approved.accept(next, { ids: [12], duplicates: [], folders: [5, 7, 9] }))
  assert.deepEqual(
    approved.destination(['Course', 'Practice']).folders.map((p) => p.id),
    [5, 0]
  )
  assert.deepEqual(
    approve(folders, 0)
      .destination(['Course', 'Lesson'])
      .folders.map((p) => p.id),
    [1, 3]
  )
})
