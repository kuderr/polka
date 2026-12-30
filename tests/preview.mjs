// Optional online smoke test. Uses only public sample URLs from primary documentation.
import { fresh, start, wait } from './fixture.mjs'
import assert from 'node:assert/strict'
const server = await start(await fresh())
try {
  const before = performance.now()
  const items = [
    { url: 'https://www.rust-lang.org/learn' },
    { url: 'https://ui.shadcn.com/docs/components/button' },
    { url: 'https://example.org/' },
    { url: 'https://tauri.app/', title: 'Ручная подпись' },
    { url: 'http://127.0.0.1/skip' },
  ]
  const ids = await server.rpc('add', { items })
  console.log('saved', ids.count, 'in', Math.round(performance.now() - before), 'ms')
  let state
  for (let k = 0; k < 110; k++) {
    state = (await server.rpc('state')).items
    if (state.every((i) => ['missing', 'ready'].includes(i.state))) break
    await wait(400)
  }
  console.log(state.map((i) => [i.title, i.state, i.description.length, !!i.cover]))
  assert.equal(state[0].state, 'missing')
  assert.equal(state[1].title, 'Ручная подпись')
  assert.ok(
    state
      .slice(2)
      .some((i) => i.state === 'ready' && i.title !== new URL(i.url).hostname.replace(/^www\./, ''))
  )
  const img = state.find((i) => i.cover)
  if (img) {
    const r = await fetch(server.base + '/api/media/' + img.cover, {
      headers: { Authorization: 'Bearer ' + server.key },
    })
    assert.ok((await r.arrayBuffer()).byteLength > 100)
  }
} finally {
  await server.stop()
}
