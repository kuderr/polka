import assert from 'node:assert/strict'
import test from 'node:test'
import { fills, paintVariable, pens, recolor, selectionPaint, toneFor } from '../src/board/scene.ts'

test('board paint keeps compatible colors and resolves old or empty tones for each kind', () => {
  const all = [...pens, ...fills, '', undefined]
  for (const [kinds, palette] of [
    [['text', 'ink', 'wire'], pens],
    [['note', 'rect', 'ellipse', 'diamond'], fills],
  ]) {
    for (const kind of kinds) {
      for (const tone of all) {
        const effective = toneFor(kind, tone)
        assert.ok(palette.includes(effective), kind + ' · ' + tone)
        if (palette.includes(tone)) assert.equal(effective, tone)
        assert.equal(paintVariable(kind, tone), paintVariable(kind, effective))
      }
    }
  }
  assert.equal(paintVariable('text', 'yellow'), '--paint-orange')
  assert.equal(paintVariable('ink', 'mint'), '--paint-green')
  assert.equal(paintVariable('wire', 'rose'), '--paint-red')
  assert.equal(paintVariable('note', 'ink'), '--paint-paper')
  assert.equal(paintVariable('text', ''), '--foreground')
  assert.equal(paintVariable('wire'), '--board-wire')
})

test('a mixed palette highlights only a swatch that reproduces every visible color', () => {
  const card = { kind: 'card', item: 12 }
  const note = { kind: 'note', tone: 'blue' }
  const title = { kind: 'text', tone: 'ink' }
  const stroke = { kind: 'ink', tone: 'ink' }
  const blocks = [note, card, title, stroke]
  assert.equal(selectionPaint([card], []), undefined)
  assert.deepEqual(selectionPaint([note, card], []), { kind: 'note', tone: 'blue' })
  for (const group of [blocks, [...blocks].reverse()]) {
    assert.deepEqual(selectionPaint(group, []), { kind: 'text', tone: undefined })
    assert.deepEqual(selectionPaint(group, [{ tone: 'ink' }]), { kind: 'wire', tone: undefined })
  }
  assert.deepEqual(selectionPaint([{ kind: 'note', tone: 'ink' }, title], []), { kind: 'text', tone: 'ink' })
  assert.deepEqual(selectionPaint([{ kind: 'ellipse', tone: 'mint' }], [{ tone: 'green' }]), {
    kind: 'wire',
    tone: 'green',
  })
})

test('mixed board colors follow the element type and preserve the original scene for undo', () => {
  const scene = {
    nodes: [
      { id: 'a', kind: 'note', text: 'Original label', tone: 'ink' },
      { id: 'b', kind: 'text', text: 'Original title', tone: 'yellow' },
      {
        id: 'c',
        kind: 'ink',
        points: [
          [10, 4],
          [80, 5],
        ],
        tone: 'mint',
      },
      { id: 'd', kind: 'card', item: 12 },
      { id: 'e', kind: 'rect', tone: 'rose' },
    ],
    edges: [
      { id: 'w', from: 'a', to: 'b', text: 'Label', tone: 'paper' },
      { id: 'x', from: 'a', to: 'd', tone: 'green' },
    ],
  }
  const original = structuredClone(scene)
  const selected = new Set(['w', 'b', 'c', 'd', 'a'])
  for (const [input, fill, pen] of [
    ['green', 'mint', 'green'],
    ['lilac', 'lilac', 'violet'],
    ['ink', 'paper', 'ink'],
    ['orange', 'yellow', 'orange'],
  ]) {
    const updated = recolor(scene, selected, input)
    assert.deepEqual(updated.nodes[0], { ...original.nodes[0], tone: fill })
    assert.deepEqual(updated.nodes[1], { ...original.nodes[1], tone: pen })
    assert.deepEqual(updated.nodes[2], { ...original.nodes[2], tone: pen })
    assert.deepEqual(updated.edges[0], { ...original.edges[0], tone: pen })
    assert.equal(updated.nodes[3], scene.nodes[3])
    assert.equal(updated.nodes[4], scene.nodes[4])
    assert.equal(updated.edges[1], scene.edges[1])
    assert.deepEqual(scene, original)
  }
})
