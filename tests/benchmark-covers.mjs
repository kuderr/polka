// Optional fixture for --covers. Allocate real, distinct files only inside
// the throwaway profile. No automatic fetching or personal material.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dir, fresh, start } from './fixture.mjs'

async function examples() {
  const warm = await start(await fresh())
  try {
    const names = ['forest', 'hall', 'morning', 'nodes', 'spheres']
    const { ids } = await warm.rpc('add', { items: names.map((title) => ({ title })) })
    for (const [i, name] of names.entries()) {
      const upload = await fetch(warm.base + '/api/file?name=example.jpg&cover=' + ids[i], {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + warm.key },
        body: await readFile(join(dir, 'public/examples', name + '.jpg')),
      })
      assert.equal(upload.status, 200)
    }
    const { items } = await warm.rpc('state')
    return await Promise.all(items.map((item) => readFile(join(warm.root, 'files', item.cover))))
  } finally {
    await warm.stop()
  }
}

export async function coverLibrary(server, count, longNotes) {
  const pool = await examples()
  await server.rpc('previews', { done: true })
  await server.stop()
  const db = new DatabaseSync(join(server.root, 'polka.sqlite'))
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM items WHERE state='ready' AND cover=''").get().n,
      count
    )
    db.exec('BEGIN')
    const set = db.prepare('UPDATE items SET cover=? WHERE id=?')
    // Vary the JPEG comment, leaving the pixels unchanged. The cache must not
    // be able to serve a whole scroll from the first five hashes.
    for (let at = 0; at < count; at += 40) {
      await Promise.all(
        Array.from({ length: Math.min(40, count - at) }, async (_, k) => {
          const i = at + k
          const jpg = pool[i % pool.length]
          assert.equal(jpg.readUInt16BE(0), 0xffd8)
          const comment = Buffer.from('Polka test ' + i)
          const marker = Buffer.from([0xff, 0xfe, 0, comment.length + 2])
          const bytes = Buffer.concat([jpg.subarray(0, 2), marker, comment, jpg.subarray(2)])
          const hash = createHash('sha256').update(bytes).digest('hex')
          await writeFile(join(server.root, 'files', hash), bytes)
          set.run(hash, i + 1)
        })
      )
    }
    if (longNotes) addNotes(db, count)
    db.exec('COMMIT; VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
    assert.equal(db.prepare('SELECT count(DISTINCT cover) AS n FROM items').get().n, count)
  } finally {
    db.close()
  }
  return start(server.root)
}

function addNotes(db, count) {
  const tag = db.prepare('INSERT INTO tags(name, normalized) VALUES(?, ?)')
  for (let i = 0; i < 50; i++) tag.run('topic' + i, 'topic' + i)
  db.exec(`
    INSERT INTO item_tags (item, tag) SELECT id, (id%40)+1 FROM items;
    INSERT INTO item_tags (item, tag) SELECT id, 41+(id%10) FROM items;
  `)
  const set = db.prepare('UPDATE items SET body=? WHERE id=?')
  const words =
    'свет материалы материалы учебник черновик задача порядок пример вариант движение горизонт начало конец начало измерить камера длина точка уровень разбор файл модель коллаж референс история серый оттенки фон структура стекло проекты уроки оранжевый настройка фасад город рисунок дата фильтр карта архив пример экспозиция выдержка фонарь площадь семья книги портрет номер редакция прямая объём глубина композиция отражение работа размер крупный средний планы шрифт дизайн варианты цвет идея папка иллюстрация экран расположение прототип макет кадр солнце лампа курсы сцена тема список последовательность материалы свойства окно подготовка проба'.split(
      ' '
    )
  let seed = 20270101
  function word() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return words[Math.floor((seed * words.length) / 4294967296)]
  }
  for (let id = 1; id <= count; id++) {
    const text = Array.from({ length: id % 10 === 0 ? 595 : 19 }, word).join(' ')
    set.run(text + (id === 8375 ? ' ориентир' : ''), id)
  }
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM items WHERE length(body)>2048').get().n,
    Math.floor(count / 10)
  )
}

export async function visibleCovers(page) {
  const metrics = await page.evaluate(async () => {
    const images = [...document.querySelectorAll('.material img.remote')].filter((img) => {
      const r = img.getBoundingClientRect()
      return r.width > 0 && r.top < innerHeight && r.bottom > 0 && r.right > 0 && r.left < innerWidth
    })
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    await Promise.all(
      images.map(async (img) => {
        while (!img.src) {
          if (performance.now() > 15000) throw Error('Missing cover')
          await frame()
        }
        await img.decode()
      })
    )
    await frame()
    await frame()
    const visibleCoversMs = performance.now()
    const animations = images.flatMap((image) => image.getAnimations())
    await Promise.all(animations.map((animation) => animation.finished))
    const settledMs = performance.now()
    const media = performance.getEntriesByType('resource').filter((r) => r.name.includes('/api/media/'))
    return {
      visibleCoversMs: +visibleCoversMs.toFixed(1),
      settledMs: +settledMs.toFixed(1),
      covers: images.length,
      reducedMotion:
        matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.classList.contains('reduce'),
      mediaRequests: media.length,
      mediaBytes: media.reduce((bytes, r) => bytes + r.encodedBodySize, 0),
      deviceScaleFactor: devicePixelRatio,
    }
  })
  assert.ok(metrics.covers > 0 && metrics.mediaRequests >= metrics.covers && metrics.mediaBytes > 0)
  assert.equal(metrics.reducedMotion, false)
  return metrics
}
