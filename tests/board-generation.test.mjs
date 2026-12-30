import assert from 'node:assert/strict'
import test from 'node:test'
import { BoardDocument, prepareBoardRecovery } from '../src/board/document.ts'

const before = {
  identity: 'local',
  folders: [
    { id: 1, parent: 0, name: 'Проект' },
    { id: 2, parent: 1, name: 'Темы' },
  ],
  items: [
    { id: 1, created: 101, kind: 'link', url: 'https://example.org/a', title: 'Статья' },
    { id: 2, created: 102, kind: 'image', attachment: 'a'.repeat(64), title: 'Референс' },
    { id: 3, created: 103, kind: 'note', body: 'Текст заметки', title: 'План' },
    { id: 4, created: 104, kind: 'note', body: '', title: 'Задача' },
    { id: 5, created: 105, kind: 'file', attachment: 'b'.repeat(64), title: 'PDF' },
  ],
}
const scene = {
  nodes: before.items.map(({ id }) => ({
    id: 'c' + id,
    kind: 'card',
    item: id,
    x: id * 200,
    y: 0,
    w: 180,
    h: 140,
  })),
  edges: [{ id: 'a', from: 'c1', to: 'c2', start: 'r', end: 'l', text: 'Пример' }],
}
const file = { id: 4, name: 'Схема', scope: 2, scene, version: 3 }
const snapshot = () => ({ ...structuredClone(before), generation: 'new' })

test('copy keeps live source references and arrows when only previews or titles changed', () => {
  const next = snapshot()
  next.items[0].title = 'Новый заголовок'
  next.items[0].cover = 'c'.repeat(64)
  next.items[1].cover = 'd'.repeat(64)
  next.items[2].title = 'Новое название'
  const copy = prepareBoardRecovery(file, before, next)
  assert.equal(copy.generation, 'new')
  assert.equal(copy.scope, 2)
  assert.equal(copy.warning, undefined)
  assert.deepEqual(copy.scene, scene)
  assert.equal(prepareBoardRecovery(file, next, next), undefined)
})

test('reused IDs and a changed folder path preserve the original titles and graph only', () => {
  const next = snapshot()
  next.folders[0].name = 'Другой проект'
  next.items[0].url = 'https://example.org/unrelated'
  next.items[1].attachment = 'f'.repeat(64)
  next.items[2].body = 'Чужой текст'
  next.items[3].title = 'Другая задача'
  next.items.pop()
  const plan = prepareBoardRecovery(file, before, next)
  assert.equal(plan.scope, 0)
  assert.equal(plan.warning.cards, true)
  assert.equal(plan.warning.moved, true)
  assert.deepEqual(plan.scene.edges, scene.edges)
  for (const [i, node] of plan.scene.nodes.entries()) {
    const { item, ...original } = scene.nodes[i]
    assert.deepEqual(node, { ...original, kind: 'note', tone: 'paper', text: before.items[i].title })
    assert.equal(scene.nodes[i].item, item)
  }
  const newer = prepareBoardRecovery(file, before, { ...next, generation: 'another' })
  assert.notEqual(newer.warning.key, plan.warning.key)
  next.items[2].body = before.items[2].body
  assert.notEqual(prepareBoardRecovery(file, before, next).warning.key, plan.warning.key)
})

test('recovery keeps progress only on matching cards and preserves the marked draft', () => {
  const draft = structuredClone(file)
  draft.scene.nodes[0].done = true
  draft.scene.nodes[1].done = true
  const next = snapshot()
  next.items.shift()
  const { scene: copy } = prepareBoardRecovery(draft, before, next)
  assert.equal(copy.nodes[0].kind, 'note')
  assert.equal('done' in copy.nodes[0], false)
  assert.equal(copy.nodes[1].done, true)
  assert.equal(draft.scene.nodes[0].done, true)
  assert.deepEqual(copy.edges, draft.scene.edges)
})

test('a different library, incomplete snapshot or lost generation cannot receive an old draft', () => {
  const next = snapshot()
  for (const stale of [before, { ...next, delta: true }, { ...next, identity: 'other' }])
    assert.throws(() => prepareBoardRecovery(file, next, stale))
  const changed = snapshot()
  ++changed.items[0].created
  changed.items[1].kind = 'file'
  const plan = prepareBoardRecovery({ ...file, scope: -1 }, before, changed)
  assert.equal(plan.scope, -1)
  assert.deepEqual(
    plan.scene.nodes.map((n) => n.kind),
    ['note', 'note', 'card', 'card', 'card']
  )
})

test('only an explicit creation uses the new generation, a rejected copy leaves the draft retryable', async () => {
  let saves = 0
  const old = {
    rpc: async () => {
      saves++
      throw Error('Библиотека изменилась. Скопируй ввод и открой окно заново.')
    },
  }
  const doc = new BoardDocument(old, before.identity, file, () => assert.fail('must not update original'))
  doc.edit(scene)
  assert.equal(await doc.flush(), false)
  assert.equal(doc.getSnapshot().phase, 'conflict')
  const plan = prepareBoardRecovery(doc.file, before, snapshot())
  const writes = []
  const api = {
    rpc: async (op, args) => {
      writes.push({ op, args })
      if (writes.length === 1) throw Error('another snapshot arrived')
      return { id: 9, version: 1 }
    },
  }
  const copy = () => doc.copy('Копия', new Set(), { ...plan, api })
  await assert.rejects(copy(), /another snapshot/)
  assert.equal(doc.dirty, true)
  assert.equal(await doc.flush(), false)
  assert.equal((await copy()).id, 9)
  assert.equal(doc.dirty, false)
  assert.equal(doc.getSnapshot().phase, 'ready')
  assert.equal(doc.file.id, file.id)
  assert.equal(saves, 1)
  assert.equal(writes.length, 2)
  for (const write of writes)
    assert.deepEqual(write, { op: 'saveBoard', args: { name: 'Копия', scope: 2, scene } })
})
