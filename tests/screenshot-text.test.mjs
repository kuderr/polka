import { test } from 'node:test'
import assert from 'node:assert/strict'
import { imageLimit, imageMatches, recentImages, regions, scan } from '../src/imageText/regions.ts'
import { shelfSearch } from '../src/shelfSearch.ts'

const image = {
  id: 8,
  kind: 'image',
  attachment: 'original',
  cover: 'thumb',
  title: 'Metal',
  body: '',
  description: '',
  filename: 'sample.png',
  url: '',
  folder: 12,
  tagIds: [9],
  trashed: 0,
}
const words = [
  { text: 'Multiply', x: 0.1, y: 0.3, width: 0.12, height: 0.06 },
  { text: 'Жёлтый', x: 0.2, y: 0.4, width: 0.1, height: 0.03 },
  { text: 'Multiply', x: 0.7, y: 0.8, width: 0.12, height: 0.06 },
]
const lib = { folders: [{ id: 12, name: 'Графы' }], tags: [{ id: 9, name: 'UE', trashed: 0 }] }

test('Only visible saved originals are eligible, bounded to the newest images', () => {
  const selected = recentImages([
    { ...image, id: 14, manual: 2, originalCover: '', cover: 'replacement' },
    { ...image, id: 13, trashed: 1 },
    { ...image, id: 12, kind: 'link', attachment: '', cover: 'web-preview' },
    { ...image, id: 11, kind: 'link', originalCover: 'saved-screenshot' },
    { ...image, id: 10, originalCover: 'custom' },
    { ...image, id: 9, kind: 'file' },
    image,
  ])
  assert.deepEqual(
    [...selected],
    [
      [11, 'saved-screenshot'],
      [10, 'custom'],
      [8, 'original'],
    ]
  )
  const newest = Array.from({ length: imageLimit }, (_, i) => ({
    ...image,
    id: 200 - i,
    filename: 'unsupported.webp',
  }))
  const limited = recentImages([...newest, { ...image, originalCover: 'recent-cover-on-older-card' }])
  assert.equal(limited.size, imageLimit)
  assert.ok(!limited.has(image.id))
})

test('Image hits share the shelf scope and normalization without changing authored text', async () => {
  const note = { ...image, id: 6, kind: 'note', title: 'Multiply', originalCover: 'other' }
  const long = { ...image, id: 7, bodyPartial: true }
  const items = [image, long, note]
  const before = structuredClone(items)
  const captured = await scan(async () => words, 8, 'original')
  const scans = new Map([
    [8, captured],
    [7, captured],
    [6, captured],
  ])
  const query = shelfSearch(items, lib, scans)
  assert.deepEqual(shelfSearch(items, lib)('multiply'), [note])
  assert.deepEqual(query('ГРАФЫ #UE metal жел'), [image, long])
  assert.deepEqual(query('#Other multiply'), [])
  assert.deepEqual(
    [...imageMatches(items, '#UE Multiply', lib, scans)],
    [
      [8, 'Multiply'],
      [7, 'Multiply'],
    ]
  )
  const bodies = new Map([[7, new Set(['далеко'])]])
  assert.deepEqual(query('далеко Multiply', bodies), [long])
  assert.deepEqual([...imageMatches([long], 'далеко Multiply', lib, scans, bodies)], [[7, 'Multiply']])
  assert.deepEqual(regions(words, 'MULTIPLY'), [words[0], words[2]])
  assert.deepEqual(regions(words, 'желтый'), [words[1]])
  assert.deepEqual(regions(words, ' '), [])
  assert.deepEqual(items, before)
  assert.deepEqual(
    await scan(
      async () => {
        throw Error('private')
      },
      9,
      'a'
    ),
    { original: 'a', text: '' }
  )
})
