import assert from 'node:assert/strict'
import { launchBrowser, pressTab } from './browser.mjs'
import { fresh, start, wait } from './fixture.mjs'
import { closeMcpClients, connectToMcp, inspectTools } from './mcp-client.mjs'

const db = await start(await fresh())
let browser, replacement
try {
  await db.rpc('previews', { done: false })
  await db.rpc('agentAccess', { id: 1 })
  browser = await launchBrowser()
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 820 },
    reducedMotion: 'reduce',
    colorScheme: 'light',
    hasTouch: true,
  })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const requests = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/media/')) requests.push(url)
  })
  await page.addInitScript(() => {
    // Count only object URLs still owned by the UI. Do not retain the blobs.
    const make = URL.createObjectURL,
      revoke = URL.revokeObjectURL
    const live = new Map()
    URL.createObjectURL = (data) => {
      const url = make(data)
      live.set(url, data.size)
      return url
    }
    URL.revokeObjectURL = (url) => {
      live.delete(url)
      revoke(url)
    }
    window.imageMemory = () => ({ count: live.size, bytes: [...live.values()].reduce((a, b) => a + b, 0) })
  })
  const key = (stroke) => page.keyboard.press(stroke)
  const preview = page.getByRole('dialog', { name: 'Быстрый просмотр' })
  const button = (name) => preview.getByRole('button', { name, exact: true })
  const action = page.getByRole('menuitem', { name: 'Быстрый просмотр', exact: true })
  const row = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const card = (id) => row(id).locator('.material-body')
  const current = (title, width) =>
    page.waitForFunction(
      ([title, width]) => {
        const img = document.querySelector('.quick-preview .image-viewer img')
        return (
          img?.alt === title && img.naturalWidth === width && getComputedStyle(img).objectFit === 'contain'
        )
      },
      [title, width]
    )
  const focused = async (id) => {
    await preview.waitFor({ state: 'detached' })
    await page.waitForFunction((id) => {
      const node = document.activeElement
      const box = node.getBoundingClientRect()
      return (
        node.matches('.material-body') &&
        +node.closest('article').dataset.itemid === id &&
        box.top >= document.querySelector('.app-header').getBoundingClientRect().bottom &&
        box.bottom <= (document.querySelector('.shelf-selection')?.getBoundingClientRect().top ?? innerHeight)
      )
    }, id)
  }
  const selected = () =>
    page.locator('article.selected').evaluateAll((nodes) => nodes.map((node) => +node.dataset.itemid))
  const query = page.locator('.quick-search input')
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))

  // Five similar lighting studies, two kinds of covers and three actual files.
  // Unequal original widths make it possible to detect a stale frame.
  const shots = (count, large = false) =>
    page.evaluate(
      ([count, large]) =>
        Array.from({ length: count }, (_, i) => {
          const canvas = document.createElement('canvas')
          canvas.width = large ? 1400 + i : 160
          canvas.height = large ? 800 : 90
          const context = canvas.getContext('2d')
          context.fillStyle = 'hsl(' + (20 + i) + ' 48% 64%)'
          context.fillRect(0, 0, canvas.width, canvas.height)
          context.fillStyle = '#ffedcd'
          context.beginPath()
          context.arc(
            canvas.width * 0.55 + (i % 30),
            canvas.height * 0.4,
            canvas.height * 0.1,
            0,
            2 * Math.PI
          )
          context.fill()
          return canvas.toDataURL()
        }),
      [count, large]
    )
  const samples = await shots(5, true)
  const title = (i) => 'Этюд ' + (i + 1)
  const image = (i) => current(title(i), 1400 + i)
  const ids = []
  for (const [i, screenshot] of samples.entries()) {
    if (i === 1 || i === 3) {
      ids.push(
        (
          await db.rpc('add', {
            items: [{ title: title(i), screenshot, url: i === 3 ? 'https://example.test/lighting' : '' }],
          })
        ).ids[0]
      )
    } else {
      const upload = await fetch(db.base + '/api/file?name=light-' + i + '.png&folder=0&plan=0&cover=0', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + db.key },
        body: Buffer.from(screenshot.split(',')[1], 'base64'),
      })
      assert.ok(upload.ok)
      const id = (await upload.json()).ids[0]
      await db.rpc('edit', { id, title: title(i), body: '' })
      ids.push(id)
    }
  }
  const {
    ids: [note],
  } = await db.rpc('add', {
    items: [
      { title: 'Этюд 2а', body: 'Проверить окно' },
      { title: 'Ночной кадр', screenshot: samples[0] },
    ],
  })
  const initial = await db.rpc('state')
  const original = (id) => {
    const i = initial.items.find((item) => item.id === id)
    return db.base + '/api/media/' + (i.originalCover || i.attachment)
  }
  await page.goto(db.url)
  await card(note).waitFor()
  await key('Shift+i')
  await page.locator('.mat-gallery').waitFor()
  await key('ControlOrMeta+k')
  await query.fill('Этюд')
  await page.waitForFunction(() => document.querySelectorAll('.mat-gallery .material').length === 6)
  // MCP sees these live IDs in recent order. Preview and selection stay local.
  const { send, call } = await connectToMcp(db, { access: 'read' })
  await inspectTools(send, 1)
  const { access, library_id } = await call('library_overview')
  assert.equal(access, 'read')
  const matches = []
  let offset = 0
  do {
    const result = await call('search_materials', { library_id, query: 'Этюд', limit: 2, offset })
    matches.push(...result.items.filter((i) => i.kind === 'image' || i.has_cover))
    offset = result.next_offset
  } while (offset)
  const onShelf = await page
    .locator('.material:has(.preview img)')
    .evaluateAll((rows) => rows.map((r) => +r.dataset.itemid))
  assert.deepEqual(
    matches.map((i) => i.id),
    onShelf
  )
  for (const { id, version } of matches) {
    const read = await call('read_material', { id, expected_version: version, library_id })
    assert.equal(read.title, title(ids.indexOf(id)))
    assert.equal(read.has_cover, true)
    assert.ok(!('originalCover' in read || 'attachment' in read || 'path' in read))
  }
  await page.locator('.sort-btn').click()
  await page.getByRole('menuitem', { name: 'По названию', exact: true }).click()
  await card(note).press('q')
  assert.equal(await preview.count(), 0)
  await card(ids[0]).press('x')
  await card(ids[1]).focus()
  await card(ids[1]).dispatchEvent('keydown', { code: 'KeyQ', key: 'й', isComposing: true })
  assert.equal(await preview.count(), 0)
  await page.waitForFunction(() => {
    const covers = [...document.querySelectorAll('.material .preview img.remote')]
    return covers.length === 5 && covers.every((img) => img.naturalWidth)
  })
  requests.length = 0
  await card(ids[1]).dispatchEvent('keydown', { code: 'KeyQ', key: 'й' })
  await image(1)
  await preview.getByText('2 из 5', { exact: true }).waitFor()
  await button('Выбрать карточку').dispatchEvent('keydown', {
    code: 'ArrowRight',
    key: 'ArrowRight',
    isComposing: true,
  })
  await button('Выбрать карточку').dispatchEvent('keydown', { code: 'KeyQ', key: 'й', repeat: true })
  await image(1)
  await key('ArrowLeft')
  await image(0)
  assert.ok(await button('Предыдущее изображение').isDisabled())
  await key('ArrowLeft')
  await image(0)
  for (let i = 1; i < 5; i++) {
    await key('ArrowRight')
    await image(i)
  }
  assert.ok(await button('Следующее изображение').isDisabled())
  await key('ArrowRight')
  await image(4)
  await key('ArrowLeft')
  await image(3)
  await key('Space')
  assert.equal(await button('Выбрать карточку').getAttribute('aria-pressed'), 'true')
  await key('q')
  await focused(ids[3])
  assert.deepEqual(await selected(), [ids[0], ids[3]])
  // The thumbnail strip can reuse every visible shelf tile on this page.
  assert.deepEqual(
    requests.map((url) => url.href),
    [1, 0, 1, 2, 3, 4, 3].map((i) => original(ids[i]))
  )
  assert.equal(await query.inputValue(), 'Этюд')
  assert.equal((await db.rpc('state')).rev, initial.rev)

  // The dialog starts on the picture. Enter opens it, while Tab hands
  // Enter and Space back to the focused controls, including zoom.
  await card(ids[2]).press('q')
  await image(2)
  await page.locator('.quick-preview:focus').waitFor()
  await pressTab(page)
  await preview.locator('.preview-heading button:focus').waitFor()
  await key('Space')
  await preview.locator('.image-viewer .actual').waitFor()
  await key('Enter')
  await preview.locator('.image-viewer .actual').waitFor({ state: 'hidden' })
  await key('ArrowRight')
  await image(3)
  await page.locator('.quick-preview:focus').waitFor()
  await key('Enter')
  await page.locator('.card-dialog[data-state=open]').getByText(title(3), { exact: true }).first().waitFor()
  await key('Escape')
  await focused(ids[3])
  assert.deepEqual(await selected(), [ids[0], ids[3]])
  assert.equal(await query.inputValue(), 'Этюд')

  // Slow original followed by a newer one. Keep the saved cover visible,
  // then reject the late result and allow a failed original to be retried.
  await page.evaluate((url) => {
    const blob = Response.prototype.blob
    Response.prototype.blob = async function () {
      if (this.url !== url) return blob.call(this)
      Response.prototype.blob = blob
      const data = await blob.call(this)
      // Simulate a decoder finishing after network cancellation is too late.
      await new Promise((resolve) => {
        window.releaseOriginal = resolve
      })
      return data
    }
  }, original(ids[3]))
  await key('q')
  await preview.locator('.preview-image > img.remote').waitFor()
  await page.waitForFunction(() => !!window.releaseOriginal)
  await key('ArrowRight')
  await image(4)
  await page.evaluate(() => window.releaseOriginal())
  await wait(60)
  await image(4)
  await page.route(original(ids[3]), (route) => route.fulfill({ status: 503 }))
  await key('ArrowLeft')
  await preview.getByRole('alert').waitFor()
  await page.unroute(original(ids[3]))
  await button('Повторить').click()
  await image(3)
  await key('Escape')
  await focused(ids[3])

  // Right-click and the ellipsis route work while the target is selected
  // as part of a group. The thumbnail strip and touch buttons stay in reach.
  await card(ids[3]).click({ button: 'right' })
  await action.click()
  await image(3)
  await button('Предыдущее изображение').click()
  await image(2)
  await button('Закрыть').click()
  await focused(ids[2])
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await row(ids[0]).locator('.item-actions button[aria-haspopup=menu]').tap()
  await action.tap()
  await image(0)
  await button('Следующее изображение').tap()
  await image(1)
  await button(title(2)).tap()
  await image(2)
  const swipeLeft = () =>
    preview.locator('.preview-image').evaluate((node) => {
      for (const [type, field, x] of [
        ['touchstart', 'touches', 260],
        ['touchend', 'changedTouches', 65],
      ]) {
        const event = new Event(type, { bubbles: true })
        Object.defineProperty(event, field, { value: [{ clientX: x, clientY: 215 }] })
        node.dispatchEvent(event)
      }
    })
  await swipeLeft()
  await image(3)
  await button('Предыдущее изображение').tap()
  await image(2)
  await preview.locator('.image-viewer img').tap()
  await preview.locator('.image-viewer .actual').waitFor()
  await swipeLeft()
  await preview.locator('.preview-heading').getByRole('button', { name: 'Вписать в окно' }).tap()
  await image(2)
  assert.ok(
    await preview.evaluate(
      (dialog) =>
        dialog.scrollWidth <= dialog.clientWidth && document.documentElement.scrollWidth <= innerWidth
    )
  )
  await button('Выбрать карточку').tap()
  await button('Закрыть').tap()
  await focused(ids[2])
  assert.deepEqual(await selected(), [ids[0], ids[2], ids[3]])
  await key('q')
  await image(2)
  await db.rpc('trash', { ids: [ids[2]], trashed: true })
  await refresh()
  await focused(ids[3])
  assert.deepEqual(await selected(), [ids[0], ids[3]])
  await call('read_material', { id: ids[2], library_id }, true)
  await closeMcpClients()

  await page.setViewportSize({ width: 1280, height: 820 })
  await key('Escape')
  await key('Escape')
  await query.waitFor({ state: 'detached' })
  const frames = await shots(180)
  const word = 'Полутень'
  const longBody = 'Сравнить свет и тени. '.repeat(130)
  await db.rpc('add', {
    items: frames.map((screenshot, i) => ({
      title: 'Кадр ' + (i + 1),
      screenshot,
      body: i === 0 ? longBody + word : '',
    })),
  })
  const { items } = await db.rpc('state')
  const originals = new Set(items.map((item) => item.originalCover || item.attachment).filter(Boolean))
  const originalRequests = () => requests.filter((url) => originals.has(url.pathname.split('/').at(-1)))
  requests.length = 0
  await page.evaluate(() =>
    localStorage.setItem('polka.shortcuts', JSON.stringify({ nextItem: 'KeyY', previousItem: 'Shift+KeyY' }))
  )
  await page.reload()
  await page.locator('.mat-gallery[data-windowed]').waitFor()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2))
  // The gallery adjusts scrollY to hold the top row in place as cover ratios
  // arrive. Wait for the new window and its layout, not just the image bytes.
  await page.waitForFunction(() => {
    const pictures = [...document.querySelectorAll('.mat-gallery .preview img')]
    if (!pictures.length || pictures[0].getBoundingClientRect().top >= 0) return false
    if (pictures.at(-1).getBoundingClientRect().bottom < innerHeight) return false
    return pictures.every((img) => {
      const { top, bottom, width } = img.getBoundingClientRect()
      // RemoteImage only requests covers within 320 px of the viewport.
      if (!img.src && (bottom < -320 || top > innerHeight + 320)) return true
      // galleryLayout reserves 48 px per note for the caption in this fixture.
      const height = img.closest('article').getBoundingClientRect().height - 48
      return img.naturalWidth && Math.abs(width - (height * img.naturalWidth) / img.naturalHeight) < 3
    })
  })
  const [a, b] = await page.locator('.material').evaluateAll((rows) =>
    rows
      .filter((r) => {
        const { top, bottom } = r.getBoundingClientRect()
        return top > 90 && bottom < innerHeight - 100
      })
      .map((r) => ({ id: +r.dataset.itemid, title: r.querySelector('.mat-title').textContent }))
  )
  assert.equal(originalRequests().length, 0)
  await card(a.id).focus()
  const before = await card(a.id).evaluate((el) => ({
    y: scrollY,
    top: el.getBoundingClientRect().top,
    memory: window.imageMemory(),
  }))
  for (let i = 0; i < 4; i++) {
    await key('q')
    await current(a.title, 160)
    if (!i) {
      await key('j')
      await current(a.title, 160)
    }
    await key(i ? 'ArrowRight' : 'y')
    await current(b.title, 160)
    await key('Space')
    await key(i ? 'ArrowLeft' : 'Shift+y')
    await current(a.title, 160)
    await key('Escape')
    await focused(a.id)
    await page.waitForFunction((count) => window.imageMemory().count === count, before.memory.count)
    assert.deepEqual(await page.evaluate(() => window.imageMemory()), before.memory)
    assert.equal(await page.evaluate(() => scrollY), before.y)
    assert.equal(await card(a.id).evaluate((el) => el.getBoundingClientRect().top), before.top)
  }
  assert.equal(originalRequests().length, 12)
  // A focused card can be partly behind the sticky header after a wheel
  // scroll. An unchanged preview should preserve this exact reading position.
  await card(a.id).evaluate((el) =>
    window.scrollBy(
      0,
      el.getBoundingClientRect().top -
        document.querySelector('.app-header').getBoundingClientRect().bottom +
        32
    )
  )
  const partial = await page.evaluate(() => scrollY)
  for (const route of ['keyboard', 'context']) {
    if (route === 'keyboard') await key('q')
    else {
      const box = await card(a.id).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8, { button: 'right' })
      await action.click()
    }
    await current(a.title, 160)
    await key('Escape')
    await page.waitForFunction(
      (id) => +document.activeElement?.closest('.material-body')?.closest('article')?.dataset.itemid === id,
      a.id
    )
    assert.equal(await page.evaluate(() => scrollY), partial)
  }
  await key('q')
  await current(a.title, 160)
  await key('Home')
  await current('Кадр 1', 160)
  await key('Escape')
  const first = items.find((i) => i.title === 'Кадр 1')
  await focused(first.id)

  // Only the tail of this long note matches. Revalidating an unrelated edit
  // should preserve its selection and preview even before the server replies.
  await key('ControlOrMeta+k')
  await query.fill(word)
  await page.locator('.quick-search[aria-busy="false"]').waitFor()
  assert.equal(await page.locator('.material').count(), 1)
  await card(first.id).focus()
  await key('q')
  await current(first.title, 160)
  await key('Space')
  await page.evaluate(() => {
    const read = Response.prototype.json
    Response.prototype.json = async function () {
      const response = await read.call(this)
      if (response?.hits && response.generation) {
        Response.prototype.json = read
        await new Promise((resolve) => {
          window.refreshHits = resolve
        })
      }
      return response
    }
  })
  await db.rpc('add', { items: [{ title: 'Другой материал', body: 'Отдельная тема' }] })
  await refresh()
  await page.waitForFunction(() => !!window.refreshHits)
  assert.deepEqual(await selected(), [first.id])
  await current(first.title, 160)
  await page.evaluate(() => window.refreshHits())
  await page.locator('.quick-search[aria-busy="false"]').waitFor()
  assert.deepEqual(await selected(), [first.id])
  await current(first.title, 160)

  // Route the connection to a different real library with overlapping IDs.
  // Neither the old pixels nor the prior selection may cross generations.
  replacement = await start(await fresh())
  await replacement.rpc('previews', { done: false })
  await replacement.rpc('add', {
    items: Array.from({ length: first.id }, (_, i) => ({
      title: 'Другая библиотека ' + (i + 1),
      screenshot: samples[4],
      body: i ? '' : longBody,
    })),
  })
  const leaked = []
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/rpc' && route.request().postDataJSON().op === 'bodySearch')
      leaked.push(route.request().postDataJSON().terms)
    if (url.pathname === '/api/rpc' && route.request().postDataJSON().op !== 'state') return route.continue()
    const response = await route.fetch({
      url: replacement.base + url.pathname + url.search,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + replacement.key },
    })
    await route.fulfill({ response })
  })
  await refresh()
  await row(first.id)
    .getByText('Другая библиотека ' + first.id, { exact: true })
    .waitFor()
  await preview.waitFor({ state: 'detached' })
  assert.deepEqual(await selected(), [])
  assert.equal(await query.inputValue(), '')
  await wait(180)
  assert.deepEqual(leaked, [])
  await card(first.id).press('q')
  await current('Другая библиотека ' + first.id, 1404)
  await key('Escape')
  await focused(first.id)
  assert.deepEqual(errors, [])
  console.log(
    'QUICK PREVIEW PASS · files, covers, sorted search, MCP, selection, touch, retry, deletion, virtual return and library replacement'
  )
} finally {
  await closeMcpClients()
  await browser?.close()
  await replacement?.stop()
  await db.stop()
}
