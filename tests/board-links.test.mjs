import assert from 'node:assert/strict'
import test from 'node:test'
import { BoardDocument, prepareBoardRecovery } from '../src/board/document.ts'
import { activeTrail, anchorOptions, hasAnchor, linkVisit, validDestination } from '../src/board/links.ts'
import { expandBoards, overviewLayout, overviewLimits } from '../src/board/overview.ts'

const note = (id, x, props = {}) => ({ id, kind: 'note', text: id, x, y: 0, w: 210, h: 120, ...props })
const link = (id, board, node) => note(id, 260, { link: node ? { board, node } : { board } })
const card = (id, item, done = false) => note(id, 0, { kind: 'card', item, done })
const board = (id, nodes, edges = []) => ({
  id,
  scope: id,
  name: 'Board ' + id,
  version: 1,
  scene: { nodes, edges },
})
const position = {
  viewport: { x: 4, y: 3, zoom: 0.75 },
  selection: new Set(['link']),
  roots: new Set(['lesson']),
  original: { x: 80, y: 40, zoom: 1 },
  direction: 9,
  directionOriginal: { x: -300, y: 0, zoom: 0.5 },
  options: { progress: true, plan: 0, depth: 'near', hide: true },
}
const files = [
  board(1, [card('lesson', 1, true), link('link', 2, 'walk'), link('again', 2), link('removed', 7)]),
  board(
    2,
    [card('walk', 1), card('hidden', 2), link('loop', 1), link('next', 3)],
    [{ id: 'hidden-edge', from: 'hidden', to: 'walk', text: 'not visible' }]
  ),
  board(3, [note('finish', 50), link('self', 3)]),
]
const lib = {
  identity: 'local',
  generation: 'one',
  folders: [],
  plans: [{ id: 7, name: 'Shared' }],
  steps: [{ plan: 7, item: 1, done: 1 }],
  items: [
    { id: 1, title: 'First item' },
    { id: 2, title: 'private', trashed: 1 },
  ],
  boards: files.map(({ scene, ...info }) => info),
  tags: [
    { id: 9, name: 'World' },
    { id: 10, name: 'XR' },
  ],
}

test('link navigation preserves the view across nested visits, self links and generation boundaries', () => {
  const first = linkVisit(lib, 1, position, { board: 2, node: 'walk' })
  const second = linkVisit(lib, 2, { ...position, direction: 10 }, { board: 3 }, first)
  const third = linkVisit(lib, 3, position, { board: 3, node: 'finish' }, second)
  assert.deepEqual(first.arrival, { node: 'walk' })
  assert.equal(first.steps.length, 1)
  assert.equal(third.steps.length, 3)
  assert.equal(activeTrail(lib, 2, third), undefined)
  assert.equal(activeTrail({ ...lib, generation: 'other' }, 3, third), undefined)
  assert.throws(() => linkVisit(lib, 3, position, { board: 2 }, third, true))
  const back = linkVisit(lib, 3, position, { board: 3 }, third, true)
  const middle = linkVisit(lib, 3, position, { board: 2 }, back, true)
  assert.equal(middle.arrival.position.direction, 10)
  const origin = linkVisit(lib, 2, position, { board: 1 }, middle, true)
  assert.deepEqual(origin.arrival.position, position)
  assert.deepEqual(origin.steps, [])
  let loop = third
  for (let i = 0; i < 80; i++) loop = linkVisit(lib, 3, position, { board: 3 }, loop)
  assert.equal(loop.steps.length, 64)
  assert.equal(
    loop.steps.some((step) => step.file),
    false
  )
})

test('anchors use stable IDs and never expose a trashed card or substitute a neighboring board', () => {
  const file = files[1],
    info = lib.boards[1]
  assert.doesNotThrow(() => validDestination(info, { ...file, name: 'New title', version: 3 }))
  for (const change of [{ scope: 8 }, { id: 3 }, { version: 0 }])
    assert.throws(() => validDestination(info, { ...file, ...change }))
  assert.equal(hasAnchor(file.scene, 'walk', lib), true)
  assert.equal(hasAnchor(file.scene, 'hidden', lib), false)
  assert.equal(hasAnchor(file.scene, 'missing', lib), false)
  assert.equal(hasAnchor(files[0].scene, 'removed', lib), false)
  assert.equal(hasAnchor(file.scene, 'loop', lib), true)
  const choices = anchorOptions(
    { ...file.scene, nodes: [...file.scene.nodes, link('removed', 7)] },
    new Map(lib.items.map((i) => [i.id, i])),
    new Map(lib.boards.map((b) => [b.id, b]))
  )
  assert.deepEqual(
    choices.map((row) => row.name),
    ['First item', 'Board 1', 'Board 3']
  )
  assert.equal(choices[0].terms, 'first item walk')
  assert.doesNotMatch(JSON.stringify(choices), /private|hidden/)
})

test('Back offers recovery for a trashed step and bypasses a permanently purged step', () => {
  const first = linkVisit(lib, 1, position, { board: 2 })
  const second = linkVisit(lib, 2, position, { board: 3 }, first)
  const removed = { ...lib, boards: lib.boards.filter((b) => b.id !== 2) }
  const trashed = { ...removed, trashedBoards: [lib.boards[1]] }
  assert.throws(() => linkVisit(trashed, 3, position, { board: 1 }, second, true))
  assert.equal(linkVisit(trashed, 3, position, { board: 2 }, second, true).target, 2)
  const root = linkVisit(removed, 3, position, { board: 1 }, second, true)
  assert.deepEqual(root.arrival.position, position)
  assert.deepEqual(root.steps, [])
})

async function overview({
  limits = {},
  source = files,
  view = position,
  read,
  controller = new AbortController(),
} = {}) {
  const calls = []
  const states = []
  const load = (id, signal) => {
    calls.push(id)
    return read ? read(id, signal) : source.find((f) => f.id === id)
  }
  for await (const state of expandBoards(source[0], lib, view, load, controller.signal, {
    ...overviewLimits,
    ...limits,
  }))
    states.push(state)
  return { calls, states, last: states.at(-1) }
}

test('the lazy overview visits each board once and preserves independent marks for shared cards', async () => {
  const { last, states, calls } = await overview()
  assert.deepEqual(calls, [2, 3])
  assert.deepEqual(
    states.map((s) => s.maps.length),
    [1, 2, 3, 3]
  )
  assert.equal(last.loading, false)
  assert.equal(last.missing, 1)
  assert.equal(last.limited, false)
  assert.equal(last.total, 1)
  assert.equal(last.done, 0)
  assert.equal(last.maps[0].scene.nodes[0].done, true)
  assert.equal(last.maps[1].scene.nodes[0].done, false)
  assert.doesNotMatch(JSON.stringify(last), /private|hidden|not visible/)
  const shared = await overview({ view: { ...position, options: { progress: true, plan: 7 } } })
  assert.equal(shared.last.done, 1)
  assert.equal(shared.last.total, 1)
  assert.equal(files[1].scene.nodes[0].done, false)
  const placed = overviewLayout(last.maps)
  for (let i = 1; i < placed.length; i++) assert.ok(placed[i - 1].x + placed[i - 1].width < placed[i].x)
  const stacked = overviewLayout(last.maps, true)
  for (let i = 1; i < stacked.length; i++) assert.ok(stacked[i - 1].y + stacked[i - 1].height < stacked[i].y)
})

test('a pinned direction masks other branches before traversing their board links', async () => {
  const source = structuredClone(files)
  source[1].scene.pins = [{ tag: 9 }, { tag: 10 }]
  source[1].scene.nodes[0].common = true
  source[1].scene.nodes[3].tagIds = [10]
  const { calls, last } = await overview({ source })
  assert.deepEqual(calls, [2])
  assert.deepEqual(
    last.maps[1].scene.nodes.map((b) => b.id),
    ['walk']
  )
  assert.equal(source[1].scene.nodes.length, 4)
})

test('overview budgets, failures and cancellation stop further reads', async () => {
  for (const limits of [{ boards: 1 }, { depth: 0 }, { nodes: 4 }, { bytes: 1 }, { edges: 0 }]) {
    const { calls, last } = await overview({ limits })
    assert.equal(last.limited, true)
    assert.equal(last.loading, false)
    assert.ok(calls.length <= 1)
  }
  const problem = await overview({
    read: () => {
      throw Error('offline')
    },
  })
  assert.equal(problem.last.missing, 2)
  assert.deepEqual(problem.calls, [2])
  const controller = new AbortController()
  const cancel = await overview({
    controller,
    read: async (id, signal) => {
      controller.abort()
      assert.equal(signal.aborted, true)
      return files[id - 1]
    },
  })
  assert.deepEqual(cancel.calls, [2])
  assert.equal(cancel.states.length, 1)
})

test('copy keeps current pins and links but disconnects ambiguous IDs across snapshots', async () => {
  const file = board(
    1,
    [link('to', 2, 'walk'), card('removed', 99)],
    [{ id: 'loop', from: 'to', to: 'to', tagIds: [9, 10] }]
  )
  file.scope = 0
  file.scene.pins = [{ tag: 9 }, { tag: 10 }]
  file.scene.nodes[0].tagIds = [9, 10]
  const writes = []
  const api = {
    rpc: async (op, args) => {
      writes.push({ op, args })
      return { id: 41, version: 1 }
    },
  }
  const doc = new BoardDocument(api, 'one', file, () => {})
  const copy = await doc.copy('New', new Set([1]))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].args.source_board, 1)
  assert.deepEqual(copy.scene.pins, file.scene.pins)
  assert.equal(copy.scene.nodes.length, 1)
  assert.deepEqual(copy.scene.nodes[0].link, { board: 2, node: 'walk' })
  const after = { ...lib, generation: 'two', tags: [lib.tags[0], { id: 10, name: 'Other' }] }
  const recovery = prepareBoardRecovery(file, lib, after)
  assert.equal(recovery.warning.references, true)
  assert.equal(recovery.scene.nodes[0].link, undefined)
  assert.deepEqual(recovery.scene.pins, [{ tag: 9 }])
  assert.deepEqual(recovery.scene.nodes[0].tagIds, [9])
  assert.deepEqual(recovery.scene.edges[0].tagIds, [9])
  assert.equal(file.scene.nodes[0].link.board, 2)
  assert.equal(file.scene.pins.length, 2)
  await doc.copy('New generation', new Set([1]), { ...recovery, api })
  assert.ok(!Object.hasOwn(writes[1].args, 'source_board'))
})

test('a stale draft copy retains recoverable bindings and warns before detaching purged references', async () => {
  const file = board(1, [
    link('trashed', 2, 'walk'),
    link('purged', 3),
    note('note', 55, { tagIds: [9, 10] }),
  ])
  file.scene.nodes[1].text = 'Own caption'
  file.scene.pins = [{ tag: 9 }, { tag: 10 }]
  const trashed = {
    ...lib,
    boards: lib.boards.filter((b) => b.id !== 2),
    trashedBoards: [lib.boards[1]],
    tags: [{ ...lib.tags[0], trashed: 1 }, lib.tags[1]],
  }
  assert.equal(prepareBoardRecovery(file, lib, trashed), undefined)
  const purged = { ...trashed, boards: [lib.boards[0]], tags: [trashed.tags[0]] }
  const plan = prepareBoardRecovery(file, lib, purged)
  const firstProfile = prepareBoardRecovery(
    file,
    { ...lib, generation: undefined },
    { ...purged, generation: undefined }
  )
  assert.equal(firstProfile.generation, lib.identity)
  assert.deepEqual(firstProfile.scene, plan.scene)
  assert.equal(plan.sameGeneration, true)
  assert.equal(plan.warning.purged, true)
  assert.equal(plan.warning.references, true)
  assert.deepEqual(plan.scene.pins, [{ tag: 9 }])
  assert.deepEqual(plan.scene.nodes[2].tagIds, [9])
  assert.deepEqual(plan.scene.nodes[0].link, { board: 2, node: 'walk' })
  assert.equal(plan.scene.nodes[1].link, undefined)
  assert.equal(plan.scene.nodes[1].text, 'Own caption')
  assert.deepEqual(file.scene.nodes[1].link, { board: 3 })
  const writes = []
  const api = {
    rpc: async (_op, args) => {
      writes.push(args)
      return { id: 42, version: 1 }
    },
  }
  const doc = new BoardDocument(api, 'one', file, () => {})
  await doc.copy('New', new Set([1]), { ...plan, api })
  assert.equal(writes[0].source_board, 1)
  assert.deepEqual(writes[0].scene, plan.scene)
})

test('partial note previews cannot prove identity across library generations', () => {
  const original = {
    ...lib,
    items: [{ ...lib.items[0], created: 1, kind: 'note', body: 'Shared start', bodyPartial: true }],
  }
  const other = { ...original, generation: 'other' }
  const plan = prepareBoardRecovery(board(1, [card('linked', 1)]), original, other)
  assert.equal(plan.warning.cards, true)
  assert.equal(plan.scene.nodes[0].kind, 'note')
  assert.equal(plan.scene.nodes[0].text, 'First item')
})
