import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fresh, start } from './fixture.mjs'
import { closeMcpClients, connectToMcp } from './mcp-client.mjs'

// Two left-to-right rows. Every UI locale contributes original data and
// every block has a large solid area for sampling in the downloaded PNG.
const lessons = [
  ['Сцена', 'mint'],
  ['The door', 'yellow'],
  ['Öffnen', 'rose'],
  ['La llave', 'lilac'],
  ['Lumière', 'blue'],
  ['Ação', 'paper'],
  ['扉を開ける', 'green'],
  ['拿到钥匙', 'orange'],
]
const nodes = lessons.map(([text, tone], i) => ({
  id: 'step' + i,
  kind: i % 4 === 3 ? 'ellipse' : 'note',
  text,
  tone,
  x: -110 + (i % 4) * 304,
  y: -32 + Math.floor(i / 4) * 200,
  w: 210,
  h: 130,
}))
const ink = {
  id: 'ink',
  kind: 'ink',
  x: -110,
  y: 310,
  w: 210,
  h: 25,
  weight: 8,
  tone: 'red',
  points: [
    [5, 12],
    [50, 12],
    [120, 12],
    [200, 12],
  ],
}
const edges = [0, 1, 2, 4, 5, 6].map((i) => ({
  id: 'wire' + i,
  from: 'step' + i,
  to: 'step' + (i + 1),
  start: 'r',
  end: 'l',
  tone: 'green',
  dashed: i === 2,
  plain: i === 4,
  text: i === 1 ? 'Проверь' : '',
}))

async function png(send, board, args = {}) {
  const { id, generation, version } = board
  const response = await send('tools/call', {
    name: 'render_board',
    arguments: { id, generation, expected_version: version, ...args },
  })
  assert.ok(!response.isError, response.content[0]?.text?.slice(0, 200))
  const images = response.content.filter((block) => block.type === 'image')
  assert.equal(images.length, 1)
  assert.equal(images[0].mimeType, 'image/png')
  const metadata = response.structuredContent
  for (const [k, v] of Object.entries({ id, generation, version })) assert.equal(metadata[k], v)
  assert.ok(!JSON.stringify(metadata).includes('png_base64'))
  for (const block of response.content)
    if (block.type === 'text') assert.ok(!block.text.includes(images[0].data.slice(0, 80)))
  const data = Buffer.from(images[0].data, 'base64')
  assert.ok(data.length <= 4 * 1024 * 1024)
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(data.readUInt32BE(16), metadata.width)
  assert.equal(data.readUInt32BE(20), metadata.height)
  return { metadata, data }
}

async function browserParity(db, samples) {
  const { launchBrowser } = await import('./browser.mjs')
  const { languages, chooseLanguage, tr } = await import('../src/i18n.ts')
  const browser = await launchBrowser()
  try {
    const errors = []
    for (const [index, code] of Object.keys(languages).entries()) {
      await chooseLanguage(code, false)
      const theme = index % 2 ? 'dark' : 'light'
      const {
        metadata: { region, scale },
        data,
      } = samples[theme]
      const page = await browser.newPage({
        locale: code === 'ru' ? 'ru-RU' : code,
        colorScheme: theme,
        reducedMotion: 'reduce',
        viewport: { width: 1280, height: 840 },
      })
      page.setDefaultTimeout(10000)
      page.on('pageerror', (err) => errors.push(err.message))
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort('blockedbyclient'))
      await page.goto(await db.link())
      await page.locator('html[lang="' + code + '"]').waitFor()
      const button = (name) => page.getByRole('button', { name: tr(name), exact: true })
      await button('Доска').click()
      await page.locator('.node-note').first().waitFor()
      await button('Действия с доской').click()
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('menuitem', { name: tr('Сохранить в PNG'), exact: true }).click(),
      ])
      const browserPng = await readFile(await download.path())
      const [native, desktop] = await page.evaluate(
        async ({ sources, region, scale, nodes }) =>
          Promise.all(
            sources.map(async (src) => {
              const img = new Image()
              img.src = 'data:image/png;base64,' + src
              await img.decode()
              const canvas = document.createElement('canvas')
              canvas.width = img.width
              canvas.height = img.height
              const ctx = canvas.getContext('2d')
              ctx.drawImage(img, 0, 0)
              const pixels = ctx.getImageData(0, 0, img.width, img.height).data
              function rgb(x, y) {
                const index =
                  4 * (Math.floor((y - region.y) * scale) * img.width + Math.floor((x - region.x) * scale))
                return (pixels[index] << 16) | (pixels[index + 1] << 8) | pixels[index + 2]
              }
              // Check real text inside each block, excluding boundaries and shadows.
              const fills = nodes.map(({ x, y, h }) => rgb(x + 6, y + h / 2))
              const glyphs = nodes.map(({ x, y, w, h, kind }, i) => {
                let seen = 0
                const pad = kind === 'ellipse' ? 39 : 12
                for (let u = pad; u < w - pad; u++)
                  for (let v = pad; v < h - pad; v++) if (rgb(x + u, y + v) !== fills[i]) seen++
                return seen
              })
              return {
                size: [img.width, img.height],
                pin: rgb(region.x + 38, region.y + 42),
                colors: [rgb(-130, -50), ...fills, rgb(-38, 322), rgb(120, 33)],
                glyphs,
              }
            })
          ),
        { sources: [data.toString('base64'), browserPng.toString('base64')], region, scale, nodes }
      )
      assert.deepEqual(native.size, desktop.size, code)
      assert.equal(native.pin, 0x125ba9, code + ' MCP pin')
      assert.equal(desktop.pin, native.pin, code + ' browser pin')
      assert.deepEqual(native.colors, desktop.colors, code)
      assert.ok(native.glyphs.every((n) => n > 20) && desktop.glyphs.every((n) => n > 20), code + ' glyphs')
      await page.close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

async function directions(db, client, generation) {
  const tag = async (name) => (await db.rpc('createTag', { generation, name })).id
  const worldName = '光と影の表現を練習中'.repeat(10)
  const world = await tag(worldName),
    light = await tag('Свет')
  const { ids } = await db.rpc('add', {
    generation,
    items: [
      { title: 'Общий урок', body: 'Открой дверь', tag_ids: [world, light] },
      { title: 'Туман', body: 'Проверь свет', tag_ids: [light] },
      { title: 'Карта', body: 'Выбери маршрут', tag_ids: [world] },
    ],
  })
  const cards = ids.map((item, i) => ({ id: 'c' + i, kind: 'card', item, x: i * 370, y: 0, w: 236, h: 202 }))
  const scene = {
    pins: [{ tag: world }, { tag: light, color: '#8844be' }],
    nodes: cards,
    edges: [
      { id: 'w1', from: 'c0', to: 'c1', tagIds: [light] },
      { id: 'w2', from: 'c0', to: 'c2', tagIds: [world] },
    ],
  }
  const { id, version } = await db.rpc('saveBoard', {
    generation,
    board_format: 4,
    name: 'Направления',
    scene,
  })
  const board = { id, version, generation }
  const revision = (await db.rpc('state')).rev
  const saved = await client.call('read_board', { id, generation, full: true })
  assert.deepEqual(
    saved.scene.nodes.map((n) => [n.item, n.x, n.y]),
    cards.map((n) => [n.item, n.x, n.y])
  )
  const item = await client.call('read_material', {
    id: ids[1],
    library_id: generation,
    board_id: id,
    node_id: 'c1',
  })
  assert.equal(item.title, 'Туман')
  const { metadata } = await png(client.send, board, { tag_id: light })
  assert.equal(metadata.tag_id, light)
  assert.equal(metadata.node_count, 2)
  assert.equal(metadata.edge_count, 1)
  assert.deepEqual(metadata.pins, [{ tag: light, name: 'Свет', number: 2, color: '#8844be' }])
  const { metadata: wrapped } = await png(client.send, board, { tag_id: world })
  assert.equal(wrapped.pins[0].name, worldName)
  assert.ok(wrapped.region.height >= metadata.region.height + 80, 'Leave space for a multiline tag')
  await client.call('render_board', { id, tag_id: light, node_ids: ['c2'] }, true)
  const one = async (key) => (await png(client.send, board, { node_ids: [key], scale: 1 })).data
  const before = await one('c1')
  assert.ok(before.equals(await one('c1')))
  assert.equal((await db.rpc('state')).rev, revision)
  assert.equal((await client.call('read_board', { id })).version, version)
  await db.rpc('trash', { ids: [ids[1], ids[2]], trashed: true })
  const hidden = await one('c1')
  assert.ok(!before.equals(hidden))
  assert.ok(
    hidden.equals(await one('c2')),
    'Hidden cards with different texts must have identical placeholders'
  )
  await db.rpc('trash', { ids: [ids[1], ids[2]], trashed: false })
  assert.ok(before.equals(await one('c1')))
  await db.rpc('trashBoard', { id, version, generation })
  await client.call('render_board', { id }, true)
}

const db = await start(await fresh())
try {
  await db.rpc('previews', { done: false })
  const state = await db.rpc('state'),
    generation = state.generation ?? state.identity
  const { id: tag } = await db.rpc('createTag', { generation, name: 'Workshop' })
  const { id, version } = await db.rpc('saveBoard', {
    name: 'Полигон',
    generation,
    board_format: 4,
    scene: {
      nodes: [{ ...nodes[0], tagIds: [tag] }, ...nodes.slice(1), ink],
      pins: [{ tag, color: '#125ba9' }],
      edges,
    },
  })
  const board = { id, version, generation }
  const saved = await db.rpc('board', { id, generation })
  const rev = (await db.rpc('state')).rev
  const client = await connectToMcp(db, { readonly: true })
  const { send, call } = client
  const samples = {}
  for (const theme of ['light', 'dark']) {
    const result = await png(send, board, { theme, mode: 'detail', scale: 2 })
    assert.equal(result.metadata.scale, 2)
    assert.equal(result.metadata.node_count, 9)
    assert.equal(result.metadata.edge_count, 6)
    samples[theme] = result
  }
  assert.ok(!samples.light.data.equals(samples.dark.data))
  if (process.argv.includes('--browser')) await browserParity(db, samples)
  const group = await png(send, board, { node_ids: ['step0', 'step1'] })
  assert.equal(group.metadata.node_count, 2)
  assert.equal(group.metadata.edge_count, 1)
  assert.equal(group.metadata.mode, 'detail')
  const region = { x: 112, y: 20, width: 68, height: 26 }
  const crop = await png(send, board, { region, scale: 2 })
  assert.deepEqual(crop.metadata.region, region)
  assert.equal(crop.metadata.node_count, 0)
  assert.equal(crop.metadata.edge_count, 1)
  assert.equal(crop.metadata.width, 136)
  for (const args of [
    { generation: 'different' },
    { expected_version: version + 1 },
    { node_ids: ['missing'] },
    { node_ids: ['step0', 'step0'] },
    { tag_id: 999 },
    { scale: 4.2 },
    { region, node_ids: ['ink'] },
    { path: 'unsafe' },
    { url: 'http://127.0.0.1:1' },
  ])
    await call('render_board', { id, ...args }, true)
  assert.equal((await db.rpc('state')).rev, rev)
  assert.deepEqual(await db.rpc('board', { generation, id }), saved)
  await directions(db, client, generation)
  await db.rpc('agentAccess', { id: 0 })
  await call('render_board', { id }, true)
  await db.rpc('agentAccess', { id: 1 })
  await closeMcpClients()
  await db.stop()
  const offline = await connectToMcp(db, { readonly: true, current: true })
  const repeat = await png(offline.send, board, { mode: 'detail', scale: 2 })
  assert.ok(
    samples.light.data.equals(repeat.data),
    'One snapshot should have identical online and offline pixels'
  )
  console.log(
    'MCP PNG PASS · open and closed library, directions, hidden cards, crops, scale and permissions'
  )
} finally {
  await closeMcpClients()
  await db.stop()
}
