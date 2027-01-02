import assert from 'node:assert/strict'
import { launchBrowser } from './browser.mjs'
import { fresh, start } from './fixture.mjs'
import { uploadFile } from './reader.mjs'

const db = await start(await fresh())
let browser
try {
  await db.rpc('previews', { done: false })
  const sheet = [
    'Кадр;Сцена;Выдержка;ISO',
    '0001;Рассвет;1/60;400',
    '0002;"Туман; лес";1/100;320',
    '0003;"Тёплый\n""свет""";1/125;320',
    '0004;=1+2;1/160;500',
  ].join('\r\n')
  const json = '{"frame":9007199254740993,"frame":-0,"lights":[{"name":"Небо","intensity":0.55}]}'
  const note = [
    '# Воздушная перспектива',
    '',
    'Сравнить **тени** на разной глубине.',
    '',
    '![Кадр](https://example.test/no-image.png)',
    '',
    '<img src="https://example.test/image" onerror="alert(1)">',
    '<script>window.injected=true</script>',
  ].join('\n')
  const put = (file, data) => uploadFile(db, file, Buffer.from(data))
  const csv = await put('Замеры.CSV', sheet)
  const tsv = await put(
    'Плёнка и настройки камеры на рассвете в начале осени.tsv',
    'Кадр\tСцена\n' +
      Array.from({ length: 111 }, (_, i) => i + 1 + '\t' + (i === 0 ? 'Ф'.repeat(65536) : 'Берег')).join('\n')
  )
  const scene = await put('Камера.json', json)
  const lines = await put(
    'Журнал.jsonl',
    'false\n{"event":"ok"}\n' + '1\n'.repeat(98) + '{"\\u0000":"last"}\n'
  )
  const markdown = await put('Занятие.md', note)
  const malformed = await put('Ошибка.json', '{"one":1,}')
  const complex = await put('Широкая.csv', ','.repeat(257))
  const binary = await put('Сбой.tsv', [255, 0, 254, 1])
  const oversized = await put('Длинная.csv', Buffer.alloc(4 * 1024 * 1024 + 1, 0x31))
  const before = await db.rpc('state')
  browser = await launchBrowser({ classicScrollbars: true })
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(11000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (dialog) => {
    errors.push(dialog.type())
    void dialog.dismiss()
  })
  await page.route(
    (url) => /^https?:/.test(url.protocol) && url.origin !== db.base,
    (route) => {
      errors.push(new URL(route.request().url()).origin)
      return route.abort()
    }
  )
  const key = (stroke) => page.keyboard.press(stroke)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const material = (id) => page.locator('.material[data-itemid="' + id + '"] .material-body')
  const reader = page.locator('.card-media[data-state=open]')
  const raw = reader.locator('.structured-file > pre')
  const open = async (id) => {
    await material(id).click()
    await button('Читать').click()
    await reader.waitFor()
  }
  const close = async () => {
    await button('К карточке').click()
    await button('Читать').waitFor()
    assert.ok(await button('Читать').evaluate((el) => el === document.activeElement))
    await key('Escape')
    await page.locator('.card-dialog').waitFor({ state: 'hidden' })
  }
  const fit = async () => {
    const rect = await reader.boundingBox()
    const { width, height } = page.viewportSize()
    assert.ok(
      rect &&
        rect.x >= -1 &&
        rect.y >= -1 &&
        rect.x + rect.width <= width + 1 &&
        rect.y + rect.height <= height + 1
    )
    assert.ok(
      await reader.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
      )
    )
    const [titleEnd, buttonStart] = await reader.evaluate((el) => {
      const title = el.querySelector('[data-slot=dialog-title]')
      return [
        title.getBoundingClientRect().right - parseFloat(getComputedStyle(title).paddingRight),
        el.querySelector('.file-source-toggle').getBoundingClientRect().x,
      ]
    })
    assert.ok(titleEnd <= buttonStart)
  }
  await page.goto(db.url)
  await open(csv)
  const rows = reader.locator('tbody tr')
  const query = reader.getByRole('searchbox', { name: 'Найти в таблице' })
  await query.waitFor()
  assert.equal(await rows.count(), 4)
  assert.deepEqual(await rows.nth(1).locator('td').allTextContents(), ['0002', 'Туман; лес', '1/100', '320'])
  assert.equal(await rows.nth(2).locator('td').nth(1).textContent(), 'Тёплый\n"свет"')
  assert.equal(await rows.nth(3).locator('td').nth(1).textContent(), '=1+2')
  await query.fill('туман')
  assert.equal(await rows.count(), 1)
  await button('Исходник').click()
  assert.equal(await raw.textContent(), sheet)
  await button('Просмотр').click()
  assert.equal(await query.inputValue(), 'туман')
  await query.fill('нет совпадений')
  await reader.getByText('Совпадений нет').waitFor()
  await query.press('Escape')
  await rows.first().waitFor()
  assert.equal(await query.inputValue(), '')
  const heading = button('Первая строка — заголовок')
  await heading.click()
  assert.equal(await rows.count(), 5)
  await heading.focus()
  await key('z')
  await reader.and(page.locator('.card-full')).waitFor()
  await query.press('z')
  await query.press('i')
  assert.equal(await query.inputValue(), 'zi')
  // Some browsers consume the first Escape themselves to leave native full
  // screen. Others deliver it to the search input. Both keep the file open.
  await query.press('Escape')
  await page.waitForFunction(() => {
    const input = document.querySelector('.card-media input[type=search]')
    return input && (!input.value || !input.closest('.card-full'))
  })
  if ((await query.inputValue()) || (await reader.evaluate((el) => el.classList.contains('card-full'))))
    await key('Escape')
  await rows.first().waitFor()
  assert.equal(await query.inputValue(), '')
  await reader.and(page.locator(':not(.card-full)')).waitFor()
  await page.waitForFunction(() => !document.fullscreenElement)
  await close()
  await page.setViewportSize({ width: 360, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(tsv)
  await rows.first().waitFor()
  await fit()
  assert.equal(await rows.count(), 100)
  const longCell = rows.first().locator('td').last().locator('span')
  assert.equal((await longCell.textContent()).length, 65536)
  assert.ok(
    await longCell.evaluate((el) => el.clientHeight < 0.3 * innerHeight && el.scrollHeight > el.clientHeight)
  )
  await longCell.focus()
  await longCell.press('End')
  await page.waitForFunction(() => document.activeElement?.scrollTop > 0)
  await button('Следующая страница').click()
  assert.equal(await rows.count(), 11)
  assert.equal(await rows.first().locator('td').first().textContent(), '101')
  await query.fill('111')
  assert.equal(await rows.count(), 1)
  assert.equal(await rows.first().locator('td').first().textContent(), '111')
  await close()
  await open(scene)
  const tree = reader.locator('.json-tree')
  await tree.waitFor()
  await fit()
  assert.deepEqual(await tree.locator('code').allTextContents(), ['9007199254740993', '-0'])
  const lights = tree.locator('summary').first()
  await lights.press('ArrowRight')
  const entry = tree.locator('summary').nth(1)
  await entry.waitFor()
  await lights.press('ArrowRight')
  assert.ok(await entry.evaluate((el) => el === document.activeElement))
  await entry.press('ArrowLeft')
  assert.ok(await lights.evaluate((el) => el === document.activeElement))
  await entry.press('Enter')
  await tree.getByText('"Небо"', { exact: true }).waitFor()
  await button('Исходник').click()
  assert.equal(await raw.textContent(), json)
  await button('Просмотр').click()
  await tree.getByText('"Небо"', { exact: true }).waitFor()
  await lights.press('ArrowLeft')
  await tree.getByText('"Небо"', { exact: true }).waitFor({ state: 'hidden' })
  await close()
  await open(lines)
  await tree.locator('summary').click()
  await tree.getByText('"ok"', { exact: true }).waitFor()
  assert.equal(await tree.locator('summary').count(), 1)
  await tree.getByRole('button', { name: /Показать ещё/ }).click()
  assert.equal(await tree.locator('summary').count(), 2)
  await tree.locator('summary').last().click()
  await tree.getByText('"last"', { exact: true }).waitFor()
  assert.ok((await tree.innerText()).includes('"\\u0000"'))
  await close()
  await open(markdown)
  await reader.getByRole('heading', { name: 'Воздушная перспектива' }).waitFor()
  await fit()
  assert.equal(await reader.locator('strong').innerText(), 'тени')
  assert.equal(await reader.locator('script,img,iframe').count(), 0)
  assert.equal(await page.evaluate(() => window.injected), undefined)
  await button('Исходник').click()
  assert.equal(await raw.textContent(), note)
  await close()
  for (const [id, source] of [
    [malformed, '{"one":1,}'],
    [complex, ','.repeat(257)],
  ]) {
    await open(id)
    await reader.locator('.structured-file [role=status]').waitFor()
    assert.equal(await raw.textContent(), source)
    await close()
  }
  await open(binary)
  await reader.getByRole('alert').waitFor()
  await close()
  await material(oversized).click()
  await page.locator('.card-dialog').waitFor()
  await button('Сохранить файл').waitFor()
  assert.equal(await button('Читать').count(), 0)
  assert.deepEqual((await db.rpc('state')).items, before.items)
  assert.deepEqual(errors, [])
  console.log(
    'Structured CSV, TSV, JSON, JSONL and inert Markdown, sources, fallback, full screen and unchanged cards passed'
  )
} finally {
  await browser?.close()
  await db.stop()
}
