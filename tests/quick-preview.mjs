import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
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
  const detail = page.locator('.card-dialog[data-state=open]')
  const main = detail.locator('.detail-main')
  const cover = main.locator('.card-cover')
  const info = detail.locator('.card-info-toggle')
  const side = detail.locator('.detail-side')
  const strip = detail.locator('.card-strip')
  const previous = detail.locator('.card-strip-prev')
  const next = detail.locator('.card-strip-next')
  const pick = detail.locator('.card-strip-pick')
  const thumb = (id) => strip.locator('.card-strip-thumb[data-card-id="' + id + '"]')
  const button = (name) => detail.getByRole('button', { name, exact: true })
  const action = page.getByRole('menuitem', { name: 'Открыть карточку', exact: true })
  const row = (id) => page.locator('.material[data-itemid="' + id + '"]')
  const card = (id) => row(id).locator('.material-body')
  const current = (title, width = 780) =>
    page.waitForFunction(
      ([title, width]) => {
        const card = document.querySelector('.card-dialog[data-state=open]')
        if (card?.querySelector('.detail-title')?.textContent !== title) return false
        const photo = card.querySelector('.detail-main .card-cover')
        if (!width) return !photo
        const img = photo?.querySelector('img')
        return img?.naturalWidth === width && getComputedStyle(img).objectFit === 'contain'
      },
      [title, width]
    )
  const full = (title, width) =>
    page.waitForFunction(
      ([title, width]) => {
        const img = document.querySelector('.image-viewer img')
        return (
          img?.alt === title && img.naturalWidth === width && getComputedStyle(img).objectFit === 'contain'
        )
      },
      [title, width]
    )
  const panel = async (shown) => {
    await detail.locator('.card-info-toggle[aria-expanded="' + shown + '"]').waitFor()
    await side.waitFor({ state: shown ? 'visible' : 'hidden' })
    await main.waitFor()
  }
  const focused = async (id) => {
    await detail.waitFor({ state: 'detached' })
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

  // Three image files and two covers share the same thumbnail width.
  // Distinct originals catch stale results after switching in the viewer.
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
  const image = (i) => current(title(i))
  const originalImage = (i) => full(title(i), 1400 + i)
  const caption = 'Сравнить свет у кромки леса.'
  const upload = async (name, body, title) => {
    const response = await fetch(db.base + '/api/file?name=' + name + '&folder=0&plan=0&cover=0', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + db.key },
      body,
    })
    assert.ok(response.ok)
    const id = (await response.json()).ids[0]
    await db.rpc('edit', { id, title, body: '' })
    return id
  }
  const ids = []
  for (const [i, screenshot] of samples.entries()) {
    if (i === 1 || i === 3) {
      ids.push(
        (
          await db.rpc('add', {
            items: [
              {
                title: title(i),
                screenshot,
                body: i === 1 ? caption : '',
                url: i === 3 ? 'https://example.test/lighting' : '',
              },
            ],
          })
        ).ids[0]
      )
    } else {
      ids.push(await upload('light-' + i + '.png', Buffer.from(screenshot.split(',')[1], 'base64'), title(i)))
    }
  }
  const file = await upload('light.txt', 'Значения экспозиции', title(5))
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
  await page.waitForFunction(() => document.querySelectorAll('.mat-gallery .material').length === 7)
  // MCP and the shelf expose the same live materials. Selection and panel visibility stay local.
  const { send, call } = await connectToMcp(db, { access: 'read' })
  await inspectTools(send, 1)
  const { access, library_id } = await call('library_overview')
  assert.equal(access, 'read')
  const matches = []
  let offset = 0
  do {
    const result = await call('search_materials', { library_id, query: 'Этюд', limit: 2, offset })
    matches.push(...result.items)
    offset = result.next_offset
  } while (offset)
  const onShelf = await page.locator('.material').evaluateAll((rows) => rows.map((r) => +r.dataset.itemid))
  assert.deepEqual(
    matches.map((i) => i.id),
    onShelf
  )
  for (const { id, version } of matches) {
    const read = await call('read_material', { id, expected_version: version, library_id })
    assert.equal(read.title, initial.items.find((item) => item.id === id).title)
    assert.equal(read.has_cover, ids.includes(id))
    assert.ok(!('originalCover' in read || 'attachment' in read || 'path' in read))
  }
  await page.locator('.sort-btn').click()
  await page.getByRole('menuitem', { name: 'По названию', exact: true }).click()
  const order = [ids[0], ids[1], note, ids[2], ids[3], ids[4], file]
  await page.waitForFunction((order) => {
    const rows = [...document.querySelectorAll('.material')]
    return order.every((id, i) => +rows[i]?.dataset.itemid === id)
  }, order)
  await page.waitForFunction(() => {
    // Five saved covers. The text file now also has a generated thumbnail.
    const covers = [...document.querySelectorAll('.material .preview img.remote:not([data-poster])')]
    return covers.length === 5 && covers.every((img) => img.naturalWidth)
  })
  requests.length = 0

  // The retired shortcut and an IME confirmation must not open another dialog.
  await card(ids[1]).press('q')
  await card(ids[1]).dispatchEvent('keydown', { code: 'Enter', key: 'Enter', isComposing: true })
  assert.equal(await page.getByRole('dialog').count(), 0)
  await card(note).click()
  const textNote = () => current('Этюд 2а', 0)
  await textNote()
  await panel(true)
  // Old profiles may have moved Open and given I to another card action.
  await page.evaluate(() => {
    localStorage.setItem('polka.shortcuts', JSON.stringify({ openItem: 'KeyL', nextItem: 'KeyI' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'polka.shortcuts' }))
  })
  assert.equal(await info.getAttribute('aria-keyshortcuts'), null)
  await page.evaluate(() => {
    localStorage.removeItem('polka.shortcuts')
    window.dispatchEvent(new StorageEvent('storage', { key: 'polka.shortcuts' }))
  })
  assert.equal(await info.getAttribute('aria-keyshortcuts'), 'I')
  await key('i')
  await panel(false)
  await main.getByText('Проверить окно', { exact: true }).waitFor()
  await key('ArrowLeft')
  await image(1)
  await panel(false)
  await main.getByText(caption, { exact: true }).waitFor()
  await strip.waitFor()
  const thumbnails = () =>
    strip
      .locator('.card-strip-thumb[data-card-id]')
      .evaluateAll((buttons) => buttons.map((button) => +button.dataset.cardId))
  assert.deepEqual(await thumbnails(), order.slice(0, 6))
  await thumb(ids[1]).and(page.locator('[aria-current=true]')).waitFor()
  for (const [code, key] of [
    ['ArrowRight', 'ArrowRight'],
    ['KeyI', 'ш'],
    ['Space', ' '],
  ]) {
    await detail.dispatchEvent('keydown', { code, key, isComposing: true })
  }
  await image(1)
  await panel(false)
  assert.equal(await pick.getAttribute('aria-pressed'), 'false')
  await detail.dispatchEvent('keydown', { code: 'KeyI', key: 'ш' })
  await panel(true)
  await main.getByText(caption, { exact: true }).waitFor()
  await key('Escape')
  await focused(ids[1])

  // The editor owns typing, selection and cursor movement. Cancel the draft
  // so this navigation test never changes the underlying material.
  await card(note).press('Enter')
  await textNote()
  await button('Изменить').click()
  const field = detail.locator('.note-editor textarea')
  await field.fill('Текст')
  await field.press('End')
  await key('Space')
  await key('i')
  await key('ArrowLeft')
  await key('ArrowRight')
  assert.equal(await field.inputValue(), 'Текст i')
  await button('Отмена').click()
  await textNote()
  await panel(true)
  await main.getByText('Проверить окно', { exact: true }).waitFor()
  await key('Escape')
  await focused(note)
  assert.deepEqual(await selected(), [])

  // Both ends of the strip stop at the current filter boundaries.
  // The intervening note, link and plain text attachment all participate.
  await card(ids[0]).press('x')
  await card(ids[1]).press('Enter')
  await image(1)
  await key('ArrowLeft')
  await image(0)
  assert.ok(await previous.isDisabled())
  await key('ArrowLeft')
  await image(0)
  await key('ArrowRight')
  await image(1)
  await key('ArrowRight')
  await textNote()
  for (const i of [2, 3, 4]) {
    await key('ArrowRight')
    await image(i)
    if (i === 3) await button('Открыть источник').waitFor()
  }
  await key('ArrowRight')
  await current(title(5), 0)
  await button('Сохранить файл').waitFor()
  assert.deepEqual(await thumbnails(), order.slice(-6))
  await thumb(file).and(page.locator('[aria-current=true]')).waitFor()
  for (const area of [main, thumb(file)]) {
    await area.locator('img[data-poster=text]').evaluate((img) => img.decode())
  }
  assert.ok(await next.isDisabled())
  await key('ArrowRight')
  await current(title(5), 0)
  await key('ArrowLeft')
  await image(4)
  await key('ArrowLeft')
  await image(3)
  await key('Space')
  assert.equal(await pick.getAttribute('aria-pressed'), 'true')
  await key('Escape')
  await focused(ids[3])
  assert.deepEqual(await selected(), [ids[0], ids[3]])
  assert.equal(await query.inputValue(), 'Этюд')
  assert.equal((await db.rpc('state')).rev, initial.rev)
  // Browsing details uses covers only. Originals belong to the full viewer.
  const sourceUrls = new Set(ids.map(original))
  assert.deepEqual(
    requests.filter((url) => sourceUrls.has(url.href)),
    []
  )

  // Keyboard activation stays with focused controls. The same preference
  // applies when closing one item and reopening another.
  await card(ids[2]).press('Enter')
  await image(2)
  await info.press('Space')
  await panel(false)
  assert.equal(await pick.getAttribute('aria-pressed'), 'false')
  await info.press('Enter')
  await panel(true)
  await cover.focus()
  await key('Enter')
  await originalImage(2)
  const zoom = page.locator('.image-viewer button')
  await zoom.press('Space')
  await page.locator('.image-viewer .actual').waitFor()
  await key('Enter')
  await page.locator('.image-viewer .actual').waitFor({ state: 'hidden' })
  await key('Escape')
  await image(2)
  await key('ArrowRight')
  await image(3)
  await key('i')
  await panel(false)
  await key('Escape')
  await focused(ids[3])
  assert.deepEqual(await selected(), [ids[0], ids[3]])
  assert.equal(await query.inputValue(), 'Этюд')

  // Finish an earlier image decode after closing its viewer and opening a
  // different original. Neither stale pixels nor an object URL may survive.
  await page.evaluate((url) => {
    const blob = Response.prototype.blob
    Response.prototype.blob = async function () {
      if (this.url !== url) return blob.call(this)
      Response.prototype.blob = blob
      const data = await blob.call(this)
      await new Promise((resolve) => {
        window.releaseOriginal = resolve
      })
      return data
    }
  }, original(ids[3]))
  await key('Enter')
  await image(3)
  await panel(false)
  await cover.click()
  await page.locator('.image-viewer').waitFor()
  await page.waitForFunction(() => !!window.releaseOriginal)
  await key('Escape')
  await image(3)
  await key('ArrowRight')
  await image(4)
  await cover.click()
  await originalImage(4)
  const memory = await page.evaluate(() => window.imageMemory())
  await page.evaluate(() => {
    window.releaseOriginal()
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  })
  await originalImage(4)
  assert.deepEqual(await page.evaluate(() => window.imageMemory()), memory)
  await key('Escape')
  await image(4)
  await page.route(original(ids[3]), (route) => route.fulfill({ status: 503 }))
  await key('ArrowLeft')
  await image(3)
  await cover.click()
  await page.locator('[role=dialog]:has(.image-viewer) [role=alert]').waitFor()
  await page.unroute(original(ids[3]))
  await key('Escape')
  await image(3)
  await cover.click()
  await originalImage(3)
  await key('Escape')
  await image(3)
  await key('Escape')
  await focused(ids[3])

  // A single item's context menu and overflow button open the same dialog.
  // The existing group selection must survive either route.
  await card(ids[2]).click({ button: 'right' })
  await action.waitFor()
  assert.equal(await page.getByRole('menuitem', { name: 'Быстрый просмотр' }).count(), 0)
  await action.click()
  await image(2)
  await previous.click()
  await textNote()
  await button('Закрыть').click()
  await focused(note)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await row(ids[1]).locator('.item-actions button[aria-haspopup=menu]').tap()
  await action.tap()
  await image(1)
  await panel(false)
  await next.tap()
  await textNote()
  await thumb(ids[2]).tap()
  await image(2)
  const swipeLeft = () =>
    main.evaluate((node) => {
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
  await previous.tap()
  await image(2)
  await cover.tap()
  await originalImage(2)
  await zoom.tap()
  await page.locator('.image-viewer .actual').waitFor()
  await page.getByRole('button', { name: 'Вписать', exact: true }).tap()
  await page.locator('.image-viewer .actual').waitFor({ state: 'hidden' })
  await key('Escape')
  await image(2)
  assert.ok(
    await detail.evaluate(
      (dialog) =>
        dialog.scrollWidth <= dialog.clientWidth && document.documentElement.scrollWidth <= innerWidth
    )
  )
  await pick.tap()
  await button('Закрыть').tap()
  await focused(ids[2])
  assert.deepEqual(await selected(), [ids[0], ids[2], ids[3]])
  await card(ids[2]).press('Enter')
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
    await key('Enter')
    await current(a.title, 160)
    if (!i) {
      await panel(false)
      assert.equal((await thumbnails()).length, 6)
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
  assert.equal(originalRequests().length, 0)
  // A focused card can be partly behind the sticky header after a wheel
  // scroll. An unchanged card should preserve this exact reading position.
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
    if (route === 'keyboard') await key('Enter')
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
  // Home and End still belong to the reading pane. Moving beyond the
  // visible gallery row must restore focus to the newly visited card.
  await key('Enter')
  await current(a.title, 160)
  await key('Home')
  await key('End')
  await current(a.title, 160)
  const journey = await page.locator('.material').evaluateAll((rows, start) => {
    const after = rows.slice(rows.findIndex((row) => +row.dataset.itemid === start) + 1)
    const end = after.findIndex((row) => row.getBoundingClientRect().top >= innerHeight)
    return after.slice(0, end + 1).map((row) => ({
      id: +row.dataset.itemid,
      title: row.querySelector('.material-body').title,
    }))
  }, a.id)
  assert.ok(journey.length > 0)
  for (const item of journey) {
    await key('ArrowRight')
    await current(item.title, 160)
  }
  await key('Escape')
  await focused(journey.at(-1).id)
  const first = items.find((i) => i.title === 'Кадр 1')
  await key('Home')
  await focused(first.id)

  // Only the tail of this long note matches. Revalidating an unrelated edit
  // should preserve its selection and open card even before the server replies.
  await key('ControlOrMeta+k')
  await query.fill(word)
  await page.locator('.quick-search[aria-busy="false"]').waitFor()
  assert.equal(await page.locator('.material').count(), 1)
  await card(first.id).press('Space')
  await card(first.id).press('Enter')
  await current(first.title, 160)
  await main.locator('.detail-text').filter({ hasText: word }).waitFor()
  await key('Home')
  await key('ArrowDown')
  await key('End')
  await current(first.title, 160)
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
  const replacementTail = 'Полный текст новой библиотеки.'
  await replacement.rpc('add', {
    items: Array.from({ length: first.id }, (_, i) => ({
      title: 'Другая библиотека ' + (i + 1),
      screenshot: samples[4],
      body: i + 1 === first.id ? longBody + replacementTail : '',
    })),
  })
  const leaked = []
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/rpc') {
      const rpc = route.request().postDataJSON()
      if (rpc.op === 'bodySearch') leaked.push(rpc.terms)
      // The same server must provide the catalog row and its full note.
      if (rpc.op !== 'state' && rpc.op !== 'cardBody') return route.continue()
    }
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
  await detail.waitFor({ state: 'detached' })
  assert.deepEqual(await selected(), [])
  assert.equal(await query.inputValue(), '')
  // Allow the 60 ms body-search debounce to fire if the query crossed generations.
  await wait(180)
  assert.deepEqual(leaked, [])
  const replacementTitle = 'Другая библиотека ' + first.id
  await card(first.id).press('Enter')
  await current(replacementTitle)
  const replacementText = main.locator('.detail-text')
  await replacementText.filter({ hasText: replacementTail }).waitFor()
  assert.ok(!(await replacementText.textContent()).includes(word))
  await cover.click()
  await full(replacementTitle, 1404)
  await key('Escape')
  await current(replacementTitle)
  await key('Escape')
  await focused(first.id)
  assert.deepEqual(errors, [])
  console.log(
    'CARD STRIP PASS · files, covers, note, sorted search, MCP, panel, selection, touch, retry, deletion, virtual return and library replacement'
  )
} finally {
  await closeMcpClients()
  await browser?.close()
  await replacement?.stop()
  await db.stop()
}
