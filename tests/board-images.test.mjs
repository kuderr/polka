import test from 'node:test'
import assert from 'node:assert/strict'
import { boardCardSequence } from '../src/board/cardSequence.ts'
import { boardCaption, fitImage, imageSize } from '../src/board/images.ts'
import { needsDetail, rasterSize } from '../src/board/raster.ts'
import { bounds, emptyScene, makeCards, sceneLimit } from '../src/board/scene.ts'

const image = {
  kind: 'image',
  title: 'clipboard.png',
  filename: 'clipboard.png',
  cover: 'preview',
  url: '',
  body: '',
  description: '',
  trashed: 0,
}

test('board card sequence follows the projected block order and opens the requested duplicate', () => {
  const items = new Map([
    [1, { ...image, id: 1 }],
    [2, { ...image, id: 2, kind: 'note', cover: '' }],
    [3, { ...image, id: 3, kind: 'file', cover: '', attachment: 'lesson.pdf' }],
    [4, { ...image, id: 4, trashed: 1 }],
    [5, { ...image, id: 5, kind: 'link', cover: '' }],
  ])
  const card = (id, item) => ({ kind: 'card', id, item })
  const nodes = [
    card('b', 2),
    { kind: 'note', id: 'note' },
    card('a', 1),
    card('again', 2),
    card('c', 3),
    card('trash', 4),
    card('plain', 5),
    card('gone', 6),
  ]
  const scene = { nodes: [...nodes, card('outside', 5)], edges: [] }
  const view = { scene, visible: () => ({ nodes }), options: { depth: 'near' } }
  const sequence = (ids, target) => boardCardSequence('local', view, items, new Set(ids), target)
  const all = new Map([
    [2, 'b'],
    [1, 'a'],
    [3, 'c'],
    [5, 'plain'],
  ])
  const opened = sequence(['a'], 'a')
  assert.equal(opened.key, 'local')
  assert.deepEqual(opened.blocks, all)
  const catalog = Array.from(items.values())
  assert.deepEqual(
    opened.items(catalog).map((i) => i.id),
    [2, 1, 3, 5]
  )
  const changed = { ...items.get(5), title: 'Edited link' }
  assert.deepEqual(opened.items([changed, { ...items.get(1), trashed: 1 }, items.get(2)]), [
    items.get(2),
    changed,
  ])
  assert.deepEqual(
    sequence(['c', 'a', 'note'], 'c').blocks,
    new Map([
      [1, 'a'],
      [3, 'c'],
    ])
  )
  assert.deepEqual(sequence(['c', 'a'], 'b').blocks, all)
  assert.deepEqual(sequence([], 'again').blocks, new Map(all).set(2, 'again'))
  assert.deepEqual(
    sequence(['a', 'b', 'again'], 'again').blocks,
    new Map([
      [2, 'again'],
      [1, 'a'],
    ])
  )
  for (const id of ['note', 'trash', 'gone', 'outside', 'wire']) {
    assert.equal(sequence(['a'], id), undefined)
  }
})

test('card sequence follows a live direction and Focus when a tagged bridge disappears', () => {
  const nodes = [1, 2, 3].map((item) => ({ id: 'n' + item, kind: 'card', item }))
  const scene = {
    nodes,
    edges: [
      { id: 'ab', from: 'n1', to: 'n2' },
      { id: 'bc', from: 'n2', to: 'n3' },
    ],
    pins: [{ tag: 1 }],
  }
  const tag = { id: 1, name: 'Course' }
  const catalog = nodes.map(({ item }) => ({ id: item, kind: 'note', tagIds: [1] }))
  const view = {
    scene,
    visible: () => scene,
    direction: { tag },
    roots: new Set(['n1']),
    options: { depth: 'all' },
  }
  const cards = new Map(catalog.map((item) => [item.id, item]))
  const sequence = boardCardSequence('local', view, cards, new Set(), 'n1')
  assert.deepEqual(sequence.items(catalog, [tag]), catalog)
  const [a, b, c] = catalog
  assert.deepEqual(sequence.items([a, { ...b, tagIds: [] }, c], [tag]), [a])
  assert.deepEqual(sequence.items(catalog, []), [])
})

test('ordinary, small and letterboxed previews do not request an original', () => {
  const thumbnail = { naturalWidth: 780, naturalHeight: 439 }
  assert.equal(needsDetail(340, 191, thumbnail), false)
  assert.equal(needsDetail(1800, 390, thumbnail), false)
  assert.equal(needsDetail(1200, 1000, { naturalWidth: 160, naturalHeight: 90 }), false)
  assert.equal(needsDetail(1200, 675, thumbnail), true)
  assert.equal(needsDetail(540, 960, { naturalWidth: 349, naturalHeight: 620 }), true)
})

test('raster header dimensions are checked before enlarging static originals', () => {
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000960000005460806000000000000000000000049444154',
    'hex'
  )
  assert.deepEqual(rasterSize(png, 'png'), { w: 2400, h: 1350 })
  const jpeg = Buffer.from('ffd8ffe000040101ffc20011080438078003012200021101031101', 'hex')
  assert.deepEqual(rasterSize(jpeg, 'jpeg'), { w: 1920, h: 1080 })
  const webp = Buffer.from('524946461600000057454250565038580a000000000000007f0700370400', 'hex')
  assert.deepEqual(rasterSize(webp, 'webp'), { w: 1920, h: 1080 })
  const bmp = Buffer.alloc(54)
  bmp.write('BM')
  bmp.writeUInt32LE(40, 14)
  bmp.writeInt32LE(1920, 18)
  bmp.writeInt32LE(-1080, 22)
  assert.deepEqual(rasterSize(bmp, 'bmp'), { w: 1920, h: 1080 })
  for (const [file, type] of [
    [png, 'png'],
    [jpeg, 'jpeg'],
    [webp, 'webp'],
    [bmp, 'bmp'],
  ]) {
    for (let n = 0; n < file.length; n++) assert.equal(rasterSize(file.subarray(0, n), type), undefined)
    assert.equal(rasterSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), type), undefined)
  }
  webp[20] = 2
  assert.equal(rasterSize(webp, 'webp'), undefined)
  png.write('acTL', 37)
  assert.equal(rasterSize(png, 'png'), undefined)
  assert.equal(rasterSize(Buffer.from('GIF89a'), 'gif'), undefined)
})

test('board hides generated filenames and retains a hand-written title or caption', () => {
  assert.deepEqual(boardCaption(image), { photo: true, height: 0, title: '', detail: '' })
  assert.equal(boardCaption({ ...image, manual: 1 }).height, 0)
  const bodyOnly = boardCaption({ ...image, body: '  Sunset  ' })
  assert.equal(bodyOnly.title, '')
  assert.equal(bodyOnly.detail, 'Sunset')
  const both = boardCaption({ ...image, title: 'Harbor', body: 'Sunset' })
  assert.equal(both.title, 'Harbor')
  assert.equal(both.detail, 'Sunset')
  assert.ok(both.height > bodyOnly.height && bodyOnly.height > 0)
  assert.equal(boardCaption({ ...image, title: 'Harbor' }).height, bodyOnly.height)
  assert.equal(boardCaption({ ...image, description: 'Old caption' }).detail, 'Old caption')
  assert.equal(boardCaption({ ...image, kind: 'note' }).photo, false)
  assert.equal(boardCaption({ ...image, kind: 'link', url: 'https://example.net' }).detail, 'example.net')
  assert.equal(boardCaption({ ...image, cover: '' }).photo, false)
})

test('portrait, landscape and square images fit their frames with room for captions', () => {
  for (const ratio of [9 / 16, 16 / 9, 1, 1 / 4, 5]) {
    for (const label of [image, { ...image, body: 'A' }, { ...image, kind: 'note' }]) {
      const { height } = boardCaption(label)
      const { w, h } = imageSize(ratio, height)
      assert.ok(Math.abs(w / (h - height) / ratio - 1) < 0.001)
      const fit = fitImage(236, 202 - height, ratio)
      assert.ok(fit.w <= 236 && fit.h <= 202 - height)
      assert.ok(fit.w === 236 || Math.abs(fit.h + height - 202) < 1e-8)
      assert.ok(Math.abs(fit.w / fit.h - ratio) < 1e-8)
    }
  }
})

test('mixed image batches keep their centers, avoid overlaps and leave existing blocks untouched', () => {
  const point = { x: 80, y: 120 }
  const sizes = new Map([
    [1, imageSize(9 / 16, 0)],
    [2, imageSize(16 / 9, 30)],
    [3, imageSize(1, 50)],
  ])
  const scene = emptyScene()
  const [first] = makeCards(scene, [1], point, sizes)
  assert.ok(Math.abs(first.x + first.w / 2 - point.x) < 0.1)
  assert.ok(Math.abs(first.y + first.h / 2 - point.y) < 0.1)
  scene.nodes.push(first)
  const original = structuredClone(scene)
  const nodes = makeCards(scene, [1, 2, 3, 3, 4, 5, 6, 7], point, sizes)
  assert.deepEqual(scene, original)
  assert.deepEqual(
    nodes.map((n) => n.item),
    [2, 3, 4, 5, 6, 7]
  )
  assert.equal(nodes[2].w, 236)
  assert.equal(nodes[2].h, 202)
  const box = bounds(nodes)
  assert.ok(box.x > first.x + first.w)
  for (const [k, a] of nodes.entries()) {
    for (const b of nodes.slice(k + 1))
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
  }
  const ids = Array.from({ length: 3000 }, (_, i) => i + 1)
  const big = makeCards(emptyScene(), ids, point, new Map(ids.map((id) => [id, imageSize(9 / 16, 66)])))
  assert.equal(big.length, 3000)
  assert.equal(sceneLimit({ nodes: big, edges: [] }), '')
})
