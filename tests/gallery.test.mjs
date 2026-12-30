import test from 'node:test'
import assert from 'node:assert/strict'
import { galleryLayout, galleryMetrics } from '../src/gallery.ts'
import { maxShelfHeight } from '../src/cardWindow.ts'
import { imageOnly, rememberRatio } from '../src/imageMetrics.ts'

const image = {
  kind: 'image',
  filename: 'light.jpg',
  title: 'light.jpg',
  body: '',
  description: '',
  url: '',
  cover: 'gallery-photo',
}

test('the gallery hides generated file labels only, preserving captions and accessible references', () => {
  assert.ok(imageOnly(image))
  for (const fields of [
    { title: 'Custom title' },
    { body: 'Note' },
    { description: 'Study' },
    { url: 'https://example.org/' },
    { kind: 'file' },
    { trashed: 1 },
    { cover: '' },
  ])
    assert.equal(imageOnly({ ...image, ...fields }), false)
  const metrics = galleryMetrics([image, { ...image, title: 'Custom title' }])
  assert.deepEqual([...metrics.captions], [0, 48])
  rememberRatio(image.cover, 480, 720)
  assert.ok(metrics.refresh(0, 1))
  assert.equal(metrics.ratios[0], 2 / 3)
  assert.equal(metrics.refresh(0, 1), false)
  assert.ok(metrics.refresh(1, 2))
  const ordered = galleryMetrics([{ ...image, cover: 'gallery-unknown' }, image])
  assert.deepEqual([...ordered.ratios], [1, 2 / 3])
})

test('row packing respects natural aspect, gaps, extreme covers and the order of mixed content', () => {
  const cases = [1, 0.001, 12, 1.8, 2, 0.5, 1, 0.75, 4 / 3, 1.92]
  const items = Array.from({ length: 83 }, (_, i) => {
    const cover = 'gallery-size-' + i
    rememberRatio(cover, cases[i % cases.length] * 100, 100)
    return { ...image, cover, body: i % 4 === 0 ? 'Caption' : '' }
  })
  const metrics = galleryMetrics(items)
  for (const density of ['small', 'normal', 'large'])
    for (const width of [275, 324, 561, 951, 1520]) {
      const gallery = galleryLayout(metrics, width, density, 800)
      for (let i = 0; i < items.length; i++) {
        const box = gallery.box(i, 0)
        assert.ok(box.width > 0 && box.left >= 0 && box.left + box.width <= width)
        assert.ok(box.height > metrics.captions[i] && box.height < 500)
        assert.ok(Math.abs((box.height - metrics.captions[i]) * metrics.ratios[i] - box.width) <= 3)
        if (!i) continue
        const prev = gallery.box(i - 1, 0)
        if (prev.gridRow === box.gridRow) {
          assert.equal(box.height, prev.height)
          assert.equal(box.left, prev.left + prev.width + gallery.gap)
        } else {
          assert.equal(box.gridRow, prev.gridRow + 1)
          assert.equal(box.left, 0)
          assert.equal(gallery.topOf(i), gallery.topOf(i - 1) + prev.height + gallery.gap)
        }
      }
    }
})

test('vertical arrows choose the nearest center of the next row', () => {
  const gallery = galleryLayout(
    {
      ratios: Float64Array.from({ length: 31 }, (_, i) => [0.55, 1, 1.8][i % 3]),
      captions: new Uint8Array(31),
    },
    920,
    'normal',
    700
  )
  const boxes = Array.from({ length: 31 }, (_, i) => gallery.box(i, 0))
  const center = (b) => b.left + b.width / 2
  boxes.forEach((box, i) => {
    for (const by of [-1, 1]) {
      const row = boxes.filter((b) => b.gridRow === box.gridRow + by)
      const target = gallery.neighbor(i, by)
      if (!row.length) assert.equal(target, i)
      else {
        assert.equal(boxes[target].gridRow, box.gridRow + by)
        assert.equal(
          Math.abs(center(boxes[target]) - center(box)),
          Math.min(...row.map((b) => Math.abs(center(b) - center(box))))
        )
      }
    }
  })
})

test('a variable-height gallery of 100,000 items retains real row boundaries on a compressed scrollbar', () => {
  const count = 100000
  const metrics = {
    ratios: Float64Array.from({ length: count }, (_, i) => [1.32, 1.47, 1.55][i % 3]),
    captions: new Uint8Array(count),
  }
  const gallery = galleryLayout(metrics, 324, 'large', 800)
  assert.ok(gallery.overflow > 0)
  assert.equal(gallery.range(0).start, 0)
  assert.equal(gallery.range(maxShelfHeight + gallery.overflow).end, count)
  for (const index of [0, 17, 100, 14717, 50000, 89775, 99999]) {
    const top = gallery.positionFor(index, 73)
    const offset = gallery.offset(top)
    const y = top + offset
    assert.ok(Math.abs(y + 73 - gallery.topOf(index)) < 0.01)
    assert.equal(gallery.anchorAt(y + 76, index), index)
    const range = gallery.range(y)
    assert.ok(range.start <= index && range.end > index)
    assert.ok(range.end - range.start < 120)
    assert.ok(range.before >= offset && range.after >= gallery.overflow - offset)
    assert.equal(gallery.box(range.start, range.start).gridRow, 1)
    assert.equal(gallery.range(y, range), range)
  }
})
