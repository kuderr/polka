import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { verifyPassages } from './match-navigation.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const state = await db.rpc('state')
  const generation = state.generation ?? state.identity
  const { id: folder } = await db.rpc('folder', { name: 'Архипелаг', generation })
  const { id: plan } = await db.rpc('plan', { name: 'Полярная практика', generation })
  const { id: tag } = await db.rpc('createTag', { name: 'Контур', generation })
  // The compass takes two UTF-16 code units but only one Unicode scalar.
  const prefix = '🧭 ' + 'На юг. '.repeat(292) + 'Юг'
  assert.equal([...prefix].length, 2048)
  const {
    ids: [short],
  } = await db.rpc('add', {
    generation,
    items: [
      { title: 'Введение', body: 'Справка. Импульс. Барьер.' },
      { title: 'Граница выдержки', body: prefix },
    ],
  })

  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(
    (url) => url.origin !== db.base,
    (route) => route.abort('blockedbyclient')
  )
  const queries = []
  let fail = false,
    mismatches = 0
  await page.route(db.base + '/api/rpc', async (route) => {
    const data = route.request().postDataJSON()
    if (data.op !== 'bodySearch') return route.continue()
    queries.push(data.terms)
    if (fail) {
      fail = false
      return route.fulfill({ status: 503, json: { error: 'Поиск временно недоступен' } })
    }
    if (mismatches && data.terms[0] === 'рубеж') {
      mismatches--
      const reply = await (await route.fetch()).json()
      return route.fulfill({ json: { ...reply, rev: reply.rev + 1 } })
    }
    return route.continue()
  })

  const search = page.locator('.quick-search')
  const input = search.locator('input')
  const dialog = page.locator('.card-dialog')
  const status = page.getByRole('status')
  const retry = status.getByRole('button', { name: 'Повторить', exact: true })
  const cards = async (...ids) => {
    await page.waitForFunction((wanted) => {
      if (!document.querySelector('.quick-search[aria-busy="false"]')) return false
      const shown = [...document.querySelectorAll('.material[data-itemid]')].map((e) =>
        Number(e.dataset.itemid)
      )
      return shown.length === wanted.length && wanted.every((id) => shown.includes(id))
    }, ids)
  }
  async function localQuery(value, ...expected) {
    await input.fill(value)
    await cards(...expected)
    // Let the search debounce expire before making a negative network assertion.
    await page.waitForTimeout(180)
    assert.deepEqual(queries, [])
  }
  async function delayedEnter(value) {
    // Delay delivery of a real, already decoded reply. Aborting a previous
    // fetch cannot cancel this continuation when the user changes the query.
    await page.evaluate(() => {
      const read = Response.prototype.json
      Response.prototype.json = async function () {
        const data = await read.call(this)
        if (Array.isArray(data?.hits) && data.generation) {
          Response.prototype.json = read
          await new Promise((resolve) => (window.deliverSearch = resolve))
        }
        return data
      }
    })
    await input.fill(value)
    await page.waitForFunction(() => !!window.deliverSearch)
    assert.equal(await search.getAttribute('aria-busy'), 'true')
    assert.equal(await page.locator('.material[data-itemid]').count(), 1)
    assert.ok(await page.locator(`[data-itemid="${short}"]`).isVisible())
    await input.press('Enter')
    assert.equal(await dialog.count(), 0)
  }
  const deliver = () =>
    page.evaluate(async () => {
      window.deliverSearch()
      delete window.deliverSearch
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })

  await page.goto(db.url)
  await page.locator(`[data-itemid="${short}"]`).waitFor()
  await page.keyboard.press('ControlOrMeta+k')
  await input.waitFor()
  assert.ok(await input.evaluate((node) => node === document.activeElement))
  await localQuery('справка', short)
  await input.fill('')

  const words = Array.from({ length: 256 }, (_, i) => 'этап' + String(i).padStart(3, '0')).join(' ')
  const rare = 'Е\u0308жик у Cafe\u0301'
  const title = 'Дневник экспедиции'
  const body = [prefix, rare, 'Импульс. Барьер. Реликт.', words, 'Рубеж'].join(' ')
  // The other notes match the rare text but miss a tag or the folder.
  const {
    ids: [outside],
  } = await db.rpc('add', {
    generation,
    items: [{ title: 'В другом месте', body: prefix + ' ' + rare, tag_ids: [tag] }],
  })
  const {
    ids: [, target],
  } = await db.rpc('add', {
    generation,
    folder,
    items: [
      { title: 'Без метки', body: [prefix, rare, words].join(' ') },
      { title, body, tag_ids: [tag] },
    ],
  })
  await db.rpc('addSteps', { generation, plan, ids: [target] })
  await page.locator(`[data-itemid="${target}"]`).waitFor()
  await localQuery('#Контур', outside, target)
  await input.fill('#Контур архипелаг CAFÉ ЕЖИК')
  await cards(target)
  assert.deepEqual(queries.at(-1), ['архипелаг', 'café', 'ежик'])

  await input.press('Enter')
  const active = dialog.locator('mark[data-active]')
  await active.waitFor()
  assert.equal(await active.textContent(), 'Е\u0308жик')
  assert.equal(await dialog.locator('.passage-count').textContent(), '1 из 2')
  await page.keyboard.press('Enter')
  assert.equal(await active.textContent(), 'Cafe\u0301')
  await page.keyboard.press('Escape')
  await input.and(page.locator(':focus')).waitFor()
  assert.equal(await input.inputValue(), '#Контур архипелаг CAFÉ ЕЖИК')

  // Only a bounded window needs DOM highlights, even when navigating to
  // the last occurrence in a frequently repeated word.
  await input.fill('#Контур архипелаг юг')
  await cards(target)
  await input.press('Enter')
  await active.waitFor()
  assert.equal(await dialog.locator('.passage-count').textContent(), '1 из 293')
  assert.ok((await dialog.locator('mark').count()) <= 161)
  await page.keyboard.press('Shift+Enter')
  assert.equal(await dialog.locator('.passage-count').textContent(), '293 из 293')
  assert.equal(await active.textContent(), 'Юг')
  assert.ok((await dialog.locator('mark').count()) <= 161)
  await page.keyboard.press('Escape')
  await input.and(page.locator(':focus')).waitFor()

  // A queued Enter belongs only to its original query.
  await delayedEnter('импульс')
  await input.fill('реликт')
  await cards(target)
  await deliver()
  await cards(target)
  assert.equal(await dialog.count(), 0)
  assert.ok(await input.evaluate((node) => node === document.activeElement))

  // The newer long note ranks ahead of the only local hit.
  await delayedEnter('импульс')
  await deliver()
  await dialog.locator('.detail-text').waitFor()
  assert.equal(await dialog.locator('.detail-text').textContent(), body)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  fail = true
  await input.fill('барьер')
  await retry.waitFor()
  await status.filter({ hasText: 'Поиск временно недоступен' }).waitFor()
  await cards(short)
  await input.press('Enter')
  assert.equal(await dialog.count(), 0, 'Enter must not open a partial result after a failed lookup')
  await retry.click()
  await cards(target, short)
  await retry.waitFor({ state: 'hidden' })

  // Two inconsistent snapshots must show a retry instead of a mixed result.
  // On manual retry one further mismatch can be resolved automatically.
  mismatches = 2
  const batchStart = queries.length
  await input.fill(words + ' рубеж')
  await retry.waitFor()
  await cards()
  const batches = () => queries.slice(batchStart).map((q) => q.length)
  assert.deepEqual(batches(), [256, 1, 256, 1])
  mismatches = 1
  await retry.click()
  await cards(target)
  assert.deepEqual(batches(), [256, 1, 256, 1, 256, 1, 256, 1])
  assert.equal(await retry.count(), 0)

  // A second client changes only the tail, leaving the shelf excerpt identical.
  await input.fill('реликт')
  await cards(target)
  const before = (await db.rpc('state')).items.find((item) => item.id === target)
  const updated = body.replace('Реликт', 'Открытие')
  await db.rpc('edit', { generation, id: target, version: before.updated, title, body: updated })
  await cards()
  assert.equal(await input.inputValue(), 'реликт')
  await input.fill('открытие')
  await cards(target)
  await search.getByRole('button', { name: 'Закрыть поиск' }).click()
  await page
    .locator('.desktop-drawer')
    .getByRole('button', { name: 'Полярная практика', exact: true })
    .click()
  const lesson = page.locator('.study-text').filter({ hasText: 'Открытие' })
  await lesson.waitFor()
  assert.equal(await lesson.textContent(), updated)
  assert.deepEqual(errors, [])
  await page.close()
  await verifyPassages(browser, db)
  console.log(
    'LONG NOTES PASS · shelf, Unicode, tags, pagination, delayed Enter, retry, live updates and study'
  )
} finally {
  await browser?.close()
  await db.stop()
}
