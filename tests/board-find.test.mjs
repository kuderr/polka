import test from 'node:test'
import assert from 'node:assert/strict'
import { neighbors } from '../src/board/focus.ts'
import { findOnBoard, matchExcerpt, matchBlocks } from '../src/board/find.ts'
import { filterItems, releaseSearchText } from '../src/model.ts'

const block = (id, x, y, fields) => ({ id, x, y, w: 100, h: 60, kind: 'note', ...fields })
const wire = (id, from, to, text) => ({ id, from, to, text, start: 'r', end: 'l' })

test('all query words can span the fields of a single live card', () => {
  const scene = {
    nodes: [
      block('photo', 0, 0, { kind: 'card', item: 1 }),
      block('missing', 0, 0, { kind: 'card', item: 2, text: 'Ёлка' }),
      block('trash', 0, 0, { kind: 'card', item: 3 }),
      block('stroke', 0, 0, { kind: 'ink', text: 'Ёлка' }),
      block('note', 0, 0, { text: 'Зима' }),
    ],
    edges: [],
  }
  const photo = {
    id: 1,
    title: 'Ёлка',
    body: 'Тёплый свет\nМягкие тени',
    description: 'Cafe\u0301',
    url: 'https://example.org/horizon',
    filename: 'Съёмка-01.png',
  }
  const items = new Map([
    [1, photo],
    [3, { ...photo, id: 3, trashed: 1 }],
  ])
  for (const q of ['елка', '  PNG\tЕлКА  horizon CAFÉ\nтеНи ', 'Съемка ёлка елка'])
    assert.deepEqual(findOnBoard(scene, items, q), ['photo'])
  for (const q of ['', ' \t\n ', 'ёлка зима', 'несуществующее'])
    assert.deepEqual(findOnBoard(scene, items, q), [])
})

test('search shares the shelf cache and follows card replacement', (t) => {
  t.after(releaseSearchText)
  let reads = 0
  const item = {
    id: 42,
    get body() {
      reads++
      return 'Северное сияние'
    },
  }
  const items = new Map([[42, item]])
  const scene = { nodes: [block('live', 0, 0, { kind: 'card', item: 42 })], edges: [] }
  filterItems([item], 'север', [])
  assert.deepEqual(findOnBoard(scene, items, 'сияние'), ['live'])
  assert.equal(reads, 1)
  releaseSearchText()
  assert.deepEqual(findOnBoard(scene, items, 'север'), ['live'])
  assert.equal(reads, 2)
  items.set(42, { id: 42, body: 'Рассвет' })
  assert.deepEqual(findOnBoard(scene, items, 'север'), [])
  assert.deepEqual(findOnBoard(scene, items, 'рассвет'), ['live'])
})

test('captions appear among notes and shapes in reading order regardless of layer order', () => {
  const text = 'План\nполёта'
  const nodes = [
    block('last', -500, 300, { kind: 'diamond', text }),
    block('right', 600, 0, { kind: 'rect', text }),
    block('top', 80, -200, { kind: 'ellipse', text }),
    block('left', 0, 0, { kind: 'text', text }),
    block('b', 500, 0, { text }),
    block('a', 500, 0, { text }),
  ]
  const edges = [
    wire('arrow', 'left', 'right', 'Полёта план, план'),
    wire('broken', 'left', 'absent', text),
    wire('empty', 'top', 'left', ''),
  ]
  const expected = ['top', 'left', 'arrow', 'a', 'b', 'right', 'last']
  for (const order of [nodes, nodes.toReversed()]) {
    const scene = { nodes: order, edges }
    const before = structuredClone(scene)
    assert.deepEqual(findOnBoard(scene, new Map(), 'полета ПЛАН'), expected)
    assert.deepEqual(scene, before)
  }
  assert.deepEqual(findOnBoard({ nodes, edges }, new Map(), 'план,'), ['arrow'])
})

test('board links match the live title as well as an independent caption', () => {
  const node = block('link', 0, 0, { text: 'Обзор', link: { board: 7 } })
  const scene = { nodes: [node], edges: [] }
  const names = new Map([[7, 'Северное сияние']])
  const items = new Map()
  const find = (query) => findOnBoard(scene, items, query, [], names)
  assert.deepEqual(find('обзор сияние'), ['link'])
  assert.equal(matchExcerpt(scene, items, 'link', 'сияние', [], names).match, 'сияние')
  names.set(7, 'Снег')
  assert.deepEqual(find('сияние'), [])
  assert.deepEqual(find('снег'), ['link'])
  names.delete(7)
  assert.deepEqual(find('снег'), [])
  assert.deepEqual(find('обзор'), ['link'])
})

test('all 3000 blocks and 5000 labelled connections can be found exactly once', () => {
  const items = new Map()
  const nodes = Array.from({ length: 3000 }, (_, i) => {
    const item = i + 1
    items.set(item, { id: item, title: 'Маршрут ' + item })
    return block('n' + i, (i % 60) * 200, Math.floor(i / 60) * 100, { kind: 'card', item })
  })
  const edges = Array.from({ length: 5000 }, (_, i) =>
    wire('e' + i, 'n' + (i % 3000), 'n' + ((i + (i < 3000 ? 1 : 2)) % 3000), 'Маршрут')
  )
  const ids = findOnBoard({ nodes, edges }, items, 'маршрут')
  assert.equal(ids.length, 8000)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(ids.slice(0, 3), ['n0', 'e0', 'e3000'])
})

test('tag queries inspect assignments, support phrases and combine local and library tags', () => {
  const tags = [
    { id: 1, name: 'Мир' },
    { id: 2, name: 'Мягкий свет' },
    { id: 3, name: 'Старый', trashed: 1 },
  ]
  const scene = {
    nodes: [
      block('a', 0, 0, { kind: 'card', item: 1, tagIds: [2], h: 240 }),
      block('b', 500, 0, { kind: 'card', item: 2 }),
      block('c', 700, 0, { text: 'Туман', tagIds: [1, 3] }),
      block('d', 900, 0, { text: '#Мир Туман' }),
      block('e', 1100, 0, { kind: 'card', item: 3, tagIds: [1] }),
    ],
    edges: [{ ...wire('light', 'a', 'b', 'Туман'), tagIds: [1] }],
  }
  const items = new Map([
    [1, { id: 1, title: 'Туман', tagIds: [1] }],
    [2, { id: 2, title: 'Туман', tagIds: [2] }],
    [
      3,
      {
        id: 3,
        trashed: 1,
        get title() {
          throw Error('Read a trashed item')
        },
      },
    ],
    [
      4,
      {
        id: 4,
        get body() {
          throw Error('Read an unrelated item')
        },
      },
    ],
  ])
  const find = (query) => findOnBoard(scene, items, query, tags)
  assert.deepEqual(find('#МИР туман'), ['a', 'light', 'c'])
  assert.deepEqual(find('#"мягкий свет"'), ['a', 'b'])
  assert.deepEqual(find('#мир #"мягкий свет" ТУМАН'), ['a'])
  assert.deepEqual(find('#старый'), [])
  assert.deepEqual(find('#нет'), [])
  assert.deepEqual(find('туман'), ['a', 'light', 'b', 'c', 'd'])
})

test('show the matching passage, even in a long note, without exposing deleted text', () => {
  const scene = {
    nodes: [block('one', 0, 0, { kind: 'card', item: 1 }), block('two', 100, 0, { text: 'Финиш' })],
    edges: [wire('oneTwo', 'one', 'two', 'Шаг к цели')],
  }
  const item = { id: 1, title: 'План', body: 'А'.repeat(54000) + '\nЁлка\n' + 'Б'.repeat(32000) }
  const items = new Map([[1, item]])
  const snippet = matchExcerpt(scene, items, 'one', 'елка')
  assert.equal(snippet.match, 'Ёлка')
  assert.ok(snippet.before.startsWith('…'))
  assert.ok(snippet.after.endsWith('…'))
  assert.ok(snippet.before.length + snippet.after.length < 100)
  assert.deepEqual(matchBlocks(scene, 'oneTwo'), scene.nodes)
  assert.equal(matchExcerpt(scene, items, 'oneTwo', 'цели').match, 'цели')
  const phrase =
    'Сперва проверь глубину. Объёмный туман над водой должен оставить силуэт леса различимым. Слой облаков. '
  item.body = 'Линия горизонта. '.repeat(15) + phrase + 'Последняя фраза.'
  assert.equal(matchExcerpt(scene, items, 'one', 'объемный').before, 'Сперва проверь глубину. ')
  assert.ok(matchExcerpt(scene, items, 'one', 'туман').after.endsWith('облаков.'))
  item.trashed = 1
  assert.equal(matchExcerpt(scene, items, 'one', 'объемный'), undefined)
})

test('a late note lookup contributes only to its own live card and revision', () => {
  const scene = { nodes: [block('one', 0, 0, { kind: 'card', item: 1 })], edges: [] }
  const live = { id: 1, title: 'План', body: 'Начало', bodyPartial: true, updated: 1 }
  const full = { ...live, bodyPartial: false, body: '📌'.repeat(30) + 'ъЁлкаь' + '🌲'.repeat(400) }
  const items = new Map([[1, live]])
  const excerpt = () => matchExcerpt(scene, items, 'one', 'елка', [], undefined, full)
  const matches = (id) => new Map([[id, new Set(['елка'])]])
  const find = (hits) => findOnBoard(scene, items, 'план ёлка', [], undefined, hits)
  assert.deepEqual(find(matches(2)), [])
  assert.deepEqual(find(matches(1)), ['one'])
  const result = excerpt()
  assert.equal(result.match, 'Ёлка')
  assert.ok(result.before.isWellFormed() && result.after.isWellFormed())
  items.set(1, { ...live, updated: 2 })
  assert.equal(excerpt(), undefined)
  items.set(1, { ...live, trashed: 1 })
  assert.deepEqual(find(matches(1)), [])
  assert.equal(excerpt(), undefined)
  items.clear()
  assert.equal(excerpt(), undefined)
})

test('incoming, outgoing, plain and parallel links offer ordered, labelled choices', () => {
  const scene = {
    nodes: [block('c', 100, 100), block('a', 0, 0), block('d', -100, 0), block('b', 100, -100)],
    edges: [
      wire('ac', 'a', 'c', 'Свет'),
      wire('ac2', 'a', 'c', 'Тень'),
      wire('dc', 'd', 'c', 'Обход'),
      wire('ab', 'a', 'b', 'Туман'),
      wire('ba', 'b', 'a', 'Сначала'),
      { ...wire('da', 'd', 'a', 'Вместе'), plain: true },
      wire('broken', 'a', 'missing', 'Нет'),
      wire('aa', 'a', 'a', 'Круг'),
    ],
  }
  const options = (previous) => neighbors(scene, 'a', previous).map(({ node, label }) => [node.id, label])
  assert.deepEqual(options(false), [
    ['b', 'Туман'],
    ['d', 'Вместе'],
    ['c', 'Свет · Тень'],
  ])
  assert.deepEqual(options(true), [
    ['b', 'Сначала'],
    ['d', 'Вместе'],
  ])
  assert.deepEqual(neighbors(scene, 'isolated', true), [])
  assert.equal(neighbors(scene, 'ac', true)[0].node.id, 'a')
  assert.equal(neighbors(scene, 'ac', false)[0].node.id, 'c')
})
