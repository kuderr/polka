// Server process timing starts before spawn and ends at an authenticated read.
// Waiting for stdout avoids the 80 ms polling interval in the client fixtures.
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { cp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { fresh } from './fixture.mjs'

const run = promisify(execFile)
const now = () => performance.now()

async function server(binary, root) {
  const started = now()
  const child = spawn(binary, [], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, POLKA_BIND: '127.0.0.1:0', POLKA_DATA: root },
    windowsHide: true,
  })
  child.stderr.resume()
  async function stop() {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }
  try {
    const base = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Timed out waiting for Polka')), 30_000)
      timeout.unref()
      let line = ''
      child.once('error', reject)
      child.once('exit', () => reject(Error('Test server stopped before listening')))
      child.stdout.on('data', (data) => {
        line += data
        const url = line.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/)?.[0]
        if (url) {
          clearTimeout(timeout)
          resolve(url)
        }
      })
    })
    const key = await readFile(path.join(root, 'access.key'), 'utf8')
    async function post(url, body, type) {
      const response = await fetch(base + url, {
        method: 'POST',
        body,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': type },
        signal: AbortSignal.timeout(30_000),
      })
      assert.ok(response.ok, 'Fixture request failed: ' + response.status)
      return response.json()
    }
    const rpc = (op, args = {}) => post('/api/rpc', JSON.stringify({ op, ...args }), 'application/json')
    const url = base + '/#pass=' + (await rpc('openWeb')).pass
    return { rpc, post, stop, url, pid: child.pid, serverMs: now() - started }
  } catch (error) {
    await stop()
    throw error
  }
}

export const hit = 8374
function lesson(i, rich, tags) {
  const long = rich && i % 500 === hit % 500
  return {
    title: 'Урок ' + i + ' · ' + ['Blueprints', 'Материалы', 'Интерфейс', 'Проекты'][i % 4],
    url: 'https://example.org/lesson/' + i,
    body:
      'Повторить задание ' +
      i +
      ' и проверить отражение на мокром асфальте. Берём проект без стартового контента и настраиваем камеру. ' +
      (long ? 'Наблюдения за светом и тенью на протяжении дня.\n'.repeat(700) : '') +
      (i === hit ? 'ориентир' : ''),
    ...(tags ? { tag_names: ['topic' + (i % 200), 'group' + (i % 10)] } : {}),
  }
}

function scene(count) {
  const columns = Math.ceil(Math.sqrt(count))
  const nodes = [],
    edges = []
  for (let i = 0; i < count; i++) {
    nodes.push({
      id: 'm' + i,
      item: i + 1,
      kind: 'card',
      w: 230,
      h: 180,
      x: (i % columns) * 320,
      y: Math.floor(i / columns) * 256,
    })
    if (i % columns) {
      edges.push({
        id: 'w' + i,
        from: 'm' + (i - 1),
        to: 'm' + i,
        start: 'r',
        end: 'l',
        ...(i % 7 === 0 ? { text: 'Шаг ' + i } : {}),
      })
    }
  }
  return { nodes, edges }
}

// Build the dataset once. Every launch gets a private copy of that stopped
// server's files. Migrate each version's copy before timing steady-state runs.
export async function fixtures(builds, { size, board, rich, tags }) {
  const root = await fresh()
  const seed = await server(builds[0].binary, root)
  try {
    const nav = await seed.rpc('navigation', { incremental: true })
    if (tags) assert.ok(Array.isArray(nav.tags), 'Tag runs require a tag-aware seed server')
    const generation = nav.generation ?? nav.identity
    await seed.rpc('previews', { done: false, generation })
    const { id: folder } = await seed.rpc('folder', { name: 'Программа', generation })
    for (let offset = 0; offset < size; offset += 500) {
      const items = Array.from({ length: Math.min(500, size - offset) }, (_, k) =>
        lesson(offset + k, rich, tags)
      )
      const added = await seed.rpc('add', { items, folder, generation })
      assert.equal(added.count, items.length)
      assert.equal(added.ids.at(-1), offset + items.length)
    }
    if (rich) {
      const { Resvg } = await import('@resvg/resvg-js')
      for (let i = 0; i < 6; i++) {
        const image = new Resvg(
          '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect fill="#364b5e" width="640" height="360"/><circle fill="#e9b374" cx="' +
            (100 + 80 * i) +
            '" cy="180" r="72"/></svg>'
        )
          .render()
          .asPng()
        const query = new URLSearchParams({ name: 'preview.png', cover: String(size - i), generation })
        await seed.post('/api/file?' + query, image, 'application/octet-stream')
      }
    }
    if (board)
      await seed.rpc('saveBoard', { scope: 0, name: 'Карта ' + board, scene: scene(board), generation })
  } finally {
    await seed.stop()
  }
  const sources = new Map()
  for (const { binary } of builds) {
    const dir = await fresh()
    await cp(root, dir, { recursive: true })
    const db = await server(binary, dir)
    try {
      if (tags) assert.equal((await db.rpc('navigation', { incremental: true })).tags.length, 210)
    } finally {
      await db.stop()
    }
    sources.set(binary, dir)
  }
  return async (binary, task) => {
    const dir = await fresh()
    await cp(sources.get(binary), dir, { recursive: true })
    const db = await server(binary, dir)
    try {
      return await task(db)
    } finally {
      await db.stop()
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}

// Only query processes started by this run. RSS is neither exclusive memory
// nor the peak commit figure in the older Windows report.
async function processRSS(pids) {
  const ids = pids.join(',')
  const { stdout } =
    process.platform === 'win32'
      ? await run('powershell.exe', [
          '-NoProfile',
          '-Command',
          'Get-Process -Id ' +
            ids +
            ' -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $([long]($_.WorkingSet64 / 1024))" }',
        ])
      : await run('ps', ['-o', 'pid=,rss=', '-p', ids])
  return new Map(
    stdout
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/).map(Number))
  )
}

export async function memory(browser, page, pid) {
  const browserSession = await browser.newBrowserCDPSession()
  const tab = await page.context().newCDPSession(page)
  return async (collect = false) => {
    if (collect) await tab.send('HeapProfiler.collectGarbage')
    const { processInfo } = await browserSession.send('SystemInfo.getProcessInfo')
    const renderers = processInfo.filter((p) => p.type === 'renderer').map((p) => p.id)
    const rss = await processRSS([pid, ...renderers])
    const { usedSize, embedderHeapUsedSize } = await tab.send('Runtime.getHeapUsage')
    const { nodes, documents } = await tab.send('Memory.getDOMCounters')
    assert.ok(rss.has(pid) && renderers.some((id) => rss.has(id)))
    return {
      serverRSSMiB: rss.get(pid) / 1024,
      rendererRSSMiB: Math.max(...renderers.map((id) => rss.get(id) || 0)) / 1024,
      jsMiB: usedSize / 1048576,
      embedderMiB: embedderHeapUsedSize / 1048576,
      nodes,
      documents,
    }
  }
}
