import assert from 'node:assert/strict'

export default async function board({
  db,
  page,
  scope,
  entry,
  boardName,
  hold,
  point,
  click,
  drag,
  move,
  wait,
}) {
  // Start the example with the first sticky above its row. Keep the two existing wires attached.
  const { boards } = await db.rpc('state')
  const { id } = boards.find((b) => b.scope === scope && b.name === boardName)
  const read = () => db.rpc('board', { id })
  const initial = await read()
  const sticky = (file) => file.scene.nodes.find((n) => n.id === 'planes')
  const targetY = sticky(initial).y
  sticky(initial).y -= 116
  await db.rpc('saveBoard', initial)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))

  const note = page.locator('.node-note[data-id="planes"]')
  const second = page.locator('.node-note[data-id="light"]')
  const wire = (id) =>
    page.locator('.react-flow__edge[data-id="' + id + '"] .react-flow__edge-path').getAttribute('d')
  await hold(1)
  await click(entry, 0.6)
  await page.waitForFunction(
    () => [...document.querySelectorAll('.node-card img')].filter((img) => img.naturalWidth).length === 4
  )
  await wait(400)
  await hold(0.7)
  const before = await Promise.all(['a', 'c'].map(wire))
  const row = await point(page.locator('.node-card[data-id="lumen"]'))
  const start = await point(note, 0.7, 0.8)
  const end = { x: start.x, y: start.y + row.y - (await point(note)).y }
  await move(start, 0.6)
  await page.mouse.down()
  await hold(0.1)
  await move(end, 1)
  // React Flow only starts moving the sticky after the drag threshold.
  await move({ x: end.x, y: end.y + row.y - (await point(note)).y }, 0.1)
  await page.mouse.up()
  await wait(180)
  assert.ok(Math.abs((await point(note)).y - row.y) < 2)
  assert.notEqual(await wire('a'), before[0])
  assert.notEqual(await wire('c'), before[1])
  await hold(0.6)

  // Connect the two notes through their actual bottom and top handles.
  await drag(note.locator('.port[data-handleid="b"]'), second.locator('.port[data-handleid="t"]'), 0.7)
  await page.locator('.react-flow__edge').nth(6).waitFor()
  await hold(0.6)
  await click({ x: row.x - 110, y: (row.y + (await point(second)).y) / 2 }, 0.3)
  await page.locator('.board-frame[data-unsaved]').waitFor({ state: 'hidden' })
  const saved = await read()
  assert.ok(Math.abs(sticky(saved).y - targetY) < 2)
  assert.equal(saved.scene.edges.length, 7)
  assert.ok(
    saved.scene.edges.some((e) => e.from === 'planes' && e.to === 'light' && e.start === 'b' && e.end === 't')
  )
  assert.equal(await page.locator('.react-flow__node.selected, .react-flow__edge.selected').count(), 0)
  await hold(1.5)
}
