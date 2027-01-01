import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { galleryLayout } from '../src/gallery.ts'
import { coverRatio } from '../src/imageMetrics.ts'
import { boardItemIds, boardItems } from '../src/board/images.ts'
import { thumbnailSize } from '../src/board/raster.ts'

test('gallery preserves the row sentinel and tall positions on both sides of 16 bits', () => {
  for (const n of [65535, 65536, 65537]) {
    const metrics = { ratios: new Float64Array(n).fill(1), captions: new Uint8Array(n) }
    const gallery = galleryLayout(metrics, 160, 'normal', 900)
    const top = (n - 1) * (160 + gallery.gap)
    assert.equal(gallery.topOf(n - 1), top)
    assert.equal(gallery.range(top).end, n)
    assert.equal(gallery.box(n - 1, 0).gridRow, n)
    assert.equal(gallery.neighbor(n - 1, -1), n - 2)
  }
})

test('wide gallery rows preserve horizontal positions beyond 65535 CSS pixels', () => {
  const metrics = { ratios: new Float64Array(500).fill(1), captions: new Uint8Array(500) }
  for (const width of [65535, 70000]) {
    const gallery = galleryLayout(metrics, width, 'normal', 900)
    let right = -gallery.gap
    for (let i = 0; i < metrics.ratios.length; i++) {
      const box = gallery.box(i, 0)
      if (box.gridRow > 1) break
      assert.equal(box.left, right + gallery.gap)
      right = box.left + box.width
    }
    assert.equal(right, width)
  }
})

test('a picture indexes only the items used by the board, preserving trashed and missing cards', () => {
  const first = { id: 1, trashed: 1 }
  const last = { id: 100000 }
  const items = [first, { id: 2 }, last]
  const card = (item) => ({ kind: 'card', item })
  const nodes = [card(1), card(100000), card(1), card(3), { kind: 'note', item: 2 }]
  const index = boardItems(nodes, items)
  assert.equal(index.size, 2)
  assert.equal(index.get(1), first)
  assert.equal(index.get(100000), last)
  assert.equal(index.get(3), undefined)

  const unused = {
    get id() {
      throw Error('unnecessary library scan')
    },
  }
  assert.equal(boardItems([], [unused]).size, 0)
  assert.equal(boardItems([card(1), card(1)], [first, unused]).get(1), first)
  const selection = boardItemIds(nodes)
  assert.deepEqual([...selection], [1, 100000, 3])
  assert.deepEqual(boardItems(selection, items), index)
  assert.deepEqual([...selection], [1, 100000, 3])
})

test('board placement reads PNG and JPEG thumbnail dimensions without decoding pixels', async () => {
  // Header prefixes from synthetic 1560 × 1240 images processed by Polka.
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d494844520000030c0000026c080600000050fc249500002b3d494441547801',
    'hex'
  )
  const jpeg = Buffer.from(
    'ffd8ffe000104a46494600010200000100010000ffc0001108026c030c03011100021101031101ffdb0043',
    'hex'
  )
  for (const [hash, header] of [
    ['generated-png', png],
    ['generated-jpeg', jpeg],
  ]) {
    let reads = 0
    const api = {
      async media() {
        reads++
        return new Blob([header])
      },
    }
    // Node has no HTMLImageElement. The shared request must use only the header.
    const ratio = 780 / 620
    assert.deepEqual(await Promise.all([coverRatio(api, hash), coverRatio(api, hash)]), [ratio, ratio])
    assert.equal(await coverRatio(api, hash), ratio)
    assert.equal(reads, 1)
    assert.equal(await thumbnailSize(new Blob([header.subarray(0, 40)])), undefined)
  }
  png.writeUInt32BE(781, 16)
  assert.equal(await thumbnailSize(new Blob([png])), undefined)
  jpeg.write('JFXX', 6)
  assert.equal(await thumbnailSize(new Blob([jpeg])), undefined)
  jpeg.write('JFIF', 6)
  jpeg[3] = 0xe1
  assert.equal(await thumbnailSize(new Blob([jpeg])), undefined)
})

test('unusual covers still use browser dimensions and release the temporary URL', async (t) => {
  const previous = globalThis.Image
  t.after(() => {
    if (previous) globalThis.Image = previous
    else delete globalThis.Image
  })
  let url
  globalThis.Image = class {
    async decode() {
      url = this.src
      assert.ok(resolveObjectURL(url))
      this.naturalWidth = 160
      this.naturalHeight = 240
    }
  }
  const api = { media: async () => new Blob(['GIF89a']) }
  assert.equal(await coverRatio(api, 'legacy-cover'), 2 / 3)
  assert.ok(url)
  assert.equal(resolveObjectURL(url), undefined)
})
