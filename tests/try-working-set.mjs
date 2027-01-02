// The manual review uses the same server, data and UI as the joint regression test.
// It never connects to an installed application or to a personal browser profile.
import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { dir, exe, fresh, start } from './fixture.mjs'
import { uploadFile } from './reader.mjs'
import { workingSet } from './working-set-data.mjs'

const launch = process.argv.includes('--open') && !process.argv.includes('--check')
const film = process.argv.find((arg) => arg.startsWith('--film='))?.slice(7)
const channel = process.env.CHROME_CHANNEL || 'chromium'

async function booklet() {
  const browser = await chromium.launch({ channel, headless: true })
  try {
    const sample = async (name) =>
      'data:image/jpeg;base64,' +
      (await readFile(path.join(dir, 'public', 'examples', name + '.jpg'))).toString('base64')
    const images = Object.fromEntries(
      await Promise.all(
        ['forest', 'morning', 'hall', 'spheres'].map(async (name) => [name, await sample(name)])
      )
    )
    const sheet = await browser.newPage({ viewport: { width: 1100, height: 550 } })
    const pages = [
      [
        'Свет и глубина',
        'Как разделить планы и направить взгляд с помощью света, цвета и тумана.',
        'morning',
      ],
      ['Силуэт', 'Передвиньте камеру так, чтобы тёмная фигура выделялась на фоне неба.', 'forest'],
      [
        'Боковой свет',
        'Поверните источник под небольшим углом к поверхности. Оцените длину тени.',
        'spheres',
      ],
      [
        'Воздушная<br>перспектива',
        'Чем дальше деревья от камеры, тем светлее их силуэты. На горизонте лес почти сливается с небом.',
        'forest',
      ],
      ['Ритм света', 'Сравните соседние арки. Попробуйте продолжить ритм светлых пятен на полу.', 'hall'],
      [
        'Свой этюд',
        'Сделайте два снимка с одного ракурса в разное время суток. Выберите более выразительный силуэт.',
        'morning',
      ],
    ]
    const html =
      `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
 @page { size:1100px 550px; margin:0 }
 *{box-sizing:border-box}body{margin:0;color:#1b302f;background:#f8f6ef;font:20px/1.48 Arial}
 article{width:1100px;height:550px;display:grid;grid-template-columns:435px auto;break-after:page;overflow:hidden}
 article:last-child{break-after:auto}
 article>div{padding:42px 45px 40px;display:flex;flex-direction:column}
 h1{font:normal 50px/.99 Georgia;letter-spacing:-.043em;margin:0 0 25px}
 p{margin:0;color:#34433f;font-size:19px;line-height:1.55}
 header{display:flex;justify-content:space-between;font:bold 12px Arial;letter-spacing:.13em;text-transform:uppercase;padding-bottom:18px;border-bottom:1px solid #b1b8ae;color:#39594e}
 header span{font-weight:normal;letter-spacing:.06em}
 main{margin:54px 0 auto}
 footer{display:flex;gap:8px;align-items:center;margin-bottom:43px}i{width:31px;height:16px;border-radius:20px}
 img{width:100%;height:550px;object-fit:cover}
 </style></head><body>` +
      pages
        .map(
          ([title, text, img], i) =>
            `<article><div><header>Свет и глубина <span>0${i + 1} / 06</span></header><main><h1>${title}</h1><p>${text}</p></main><footer><i style="background:#122728"></i><i style="background:#505f54"></i><i style="background:#89846b"></i><i style="background:#bd9f7a"></i><i style="background:#e8c99a"></i></footer></div><img src="${images[img]}"></article>`
        )
        .join('') +
      '</body></html>'
    await sheet.setContent(html)
    await sheet.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map((img) => img.decode()))
    })
    return await sheet.pdf({ preferCSSPageSize: true, printBackground: true })
  } finally {
    await browser.close()
  }
}

// A second board gives reviewers several real pictures to compare without
// changing the board and search results shown in the walkthrough.
async function comparisonBoard(db, { project, generation, first, last, child, building }) {
  const nodes = [last, first, building, child].map((item, i) => ({
    id: 'photo-' + i,
    kind: 'card',
    item,
    x: (i % 2) * 370,
    y: Math.floor(i / 2) * 260,
    w: 340,
    h: 230,
  }))
  await db.rpc('saveBoard', {
    generation,
    board_format: 4,
    scope: project,
    name: 'Сравнить кадры',
    scene: { nodes, edges: [] },
  })
}

async function check(p, db, hasVideo) {
  const button = (name) => p.getByRole('button', { name, exact: true })
  await p.keyboard.press('ControlOrMeta+k')
  const query = p.locator('.quick-search input')
  await query.fill('блики')
  await p.locator('.material').nth(4).waitFor()
  await button('Область поиска').click()
  await p.getByRole('menuitemradio', { name: 'Только эта папка', exact: true }).click()
  await p.waitForFunction(() => document.querySelectorAll('.material').length === 3)
  await button('Новая вкладка').click()
  const picker = p.locator('.place-picker').getByRole('combobox')
  await picker.fill('Сравнить кадры')
  await picker.press('Enter')
  const photo = (n) => p.locator('.react-flow__node[data-id="photo-' + n + '"]')
  await photo(0).click()
  const camera = () => p.locator('.react-flow__viewport').evaluate((node) => node.style.transform)
  const before = await camera()
  await p.keyboard.press('Enter')
  const detail = p.locator('.card-dialog[data-state=open]')
  const title = detail.locator('.detail-title')
  await title.filter({ hasText: 'Солнце сквозь хвойный лес' }).waitFor()
  assert.equal(await detail.locator('.card-strip-thumb[data-card-id]').count(), 4)
  assert.equal(await detail.locator('.card-strip-pick').count(), 0)
  await p.keyboard.press('z')
  const expanded = detail.and(p.locator('.card-full'))
  await expanded.waitFor()
  await p.keyboard.press('i')
  await expanded.locator('.card-info-toggle[aria-expanded=false]').waitFor()
  await p.keyboard.press('ArrowRight')
  await title.filter({ hasText: 'Туман и глубина' }).waitFor()
  await expanded.locator('.card-info-toggle[aria-expanded=false]').waitFor()
  await p.keyboard.press('Escape')
  await detail.and(p.locator(':not(.card-full)')).waitFor()
  await p.waitForFunction(() => !document.fullscreenElement)
  await p.keyboard.press('i')
  await detail.locator('.card-info-toggle[aria-expanded=true]').waitFor()
  await p.keyboard.press('Escape')
  await detail.waitFor({ state: 'hidden' })
  await photo(0).and(p.locator(':focus')).waitFor()
  assert.ok(await photo(0).and(p.locator('.selected')).isVisible())
  assert.equal(await camera(), before)
  await button('Новая вкладка').click()
  await picker.fill('Тетрадь и видео')
  await picker.press('Enter')
  await p.getByRole('tab', { name: 'Тетрадь и видео' }).waitFor()
  await p.locator('.material').filter({ hasText: 'Свет и глубина' }).locator('.material-body').click()
  await button('Открыть PDF').click()
  const thumbnails = p.getByRole('listbox', { name: 'Миниатюры страниц' })
  await thumbnails.getByRole('option', { name: 'Страница 4', exact: true }).click()
  await button('Увеличить').click()
  const atPageFour = async () => {
    await p.getByText('4 / 6', { exact: true }).waitFor()
    await p.getByText('125%', { exact: true }).waitFor()
    await thumbnails.locator('[aria-current=page][aria-posinset="4"]').waitFor()
    await p.locator('.pdf-page[aria-busy=false] canvas[data-current][aria-busy=false]').waitFor()
  }
  await atPageFour()
  await p.keyboard.press('Escape')
  await button('Открыть PDF').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.card-dialog').waitFor({ state: 'hidden' })
  await button('Продолжить').click()
  await atPageFour()
  await p.keyboard.press('Escape')
  await button('Открыть PDF').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.card-dialog').waitFor({ state: 'hidden' })
  if (hasVideo) {
    await p.locator('.material').filter({ hasText: 'От поиска до доски' }).locator('.material-body').click()
    await button('Воспроизвести').click()
    await p.waitForFunction(() => document.querySelector('video')?.duration > 31)
    await p.locator('video').evaluate((player) => {
      player.currentTime = 12
    })
    await p.waitForFunction(() => !document.querySelector('video').seeking)
    await button('К карточке').click()
    await button('Воспроизвести').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.card-dialog').waitFor({ state: 'hidden' })
    await button('Продолжить').click()
    await p.waitForFunction(() => Math.abs(document.querySelector('video')?.currentTime - 12) < 0.1)
    await button('К карточке').click()
    await button('Воспроизвести').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.card-dialog').waitFor({ state: 'hidden' })
  }
  await p.getByRole('tab', { name: 'Этюд о лесе' }).click()
  await query.waitFor()
  assert.equal(await query.inputValue(), 'блики')
  assert.equal(new URL(p.url()).origin, db.base)
}

async function review() {
  delete process.env.POLKA_KEEP_TESTS
  await access(exe('polka-server'))
  const db = await start(await fresh())
  let browser
  let finish
  const done = new Promise((resolve) => {
    finish = resolve
  })
  const signals = ['SIGHUP', 'SIGINT', 'SIGTERM']
  const stop = () => finish()
  for (const sig of signals) process.on(sig, stop)
  try {
    await comparisonBoard(db, await workingSet(db))
    const { id: folder } = await db.rpc('folder', { name: 'Тетрадь и видео' })
    await uploadFile(db, 'Свет и глубина.pdf', await booklet(), folder)
    if (film) await uploadFile(db, 'От поиска до доски.mp4', await readFile(film), folder)
    browser = await chromium.launch({
      channel,
      headless: !launch,
      handleSIGHUP: false,
      handleSIGINT: false,
      handleSIGTERM: false,
    })
    const ctx = await browser.newContext({
      locale: 'ru-RU',
      viewport: launch ? null : { width: 820, height: 840 },
      serviceWorkers: 'block',
    })
    const external = []
    await ctx.route(
      (url) => /^https?:$/.test(url.protocol) && url.origin !== db.base,
      (route) => {
        external.push(new URL(route.request().url()).origin)
        return route.abort()
      }
    )
    const page = await ctx.newPage()
    page.on('close', stop)
    browser.on('disconnected', stop)
    db.proc.on('exit', stop)
    page.setDefaultTimeout(11000)
    await page.goto(db.url)
    const drawer = page.locator('.drawer-toggle')
    if ((await drawer.getAttribute('aria-expanded')) === 'false') await drawer.click()
    await page.locator('.drawer').getByRole('button', { name: 'Этюд о лесе', exact: true }).click()
    await page.locator('.material').nth(3).waitFor()
    if (launch) {
      console.log('Polka · Учебная библиотека. Все изменения исчезнут после закрытия окна.')
      console.log(
        'Найдите «блики» в области «Только эта папка». Нажмите ↓, затем Enter для открытия карточки и Esc для возврата.'
      )
      console.log(
        'Через «+» откройте «Сравнить кадры». Выберите картинку и нажмите Enter. Нажмите Z для полного экрана, I для сведений. Листайте стрелками ← и →.'
      )
      console.log(
        'В папке «Тетрадь и видео» откройте PDF «Свет и глубина». Выберите страницу 4 слева и увеличьте масштаб.'
      )
      console.log('Для выхода закройте окно Chromium или нажмите Ctrl+C здесь.')
      await done
    } else {
      await page.setViewportSize({ width: 1280, height: 840 })
      await check(page, db, Boolean(film))
      await page.close()
      await done
      assert.deepEqual(external, [])
      console.log(
        'DEMO PASS · isolated Chromium, three direct results, board comparison, full-screen card, details, 6-page PDF resumed at 4/6 and 125%' +
          (film ? ', MP4' : '') +
          ', query restored, no external requests'
      )
    }
  } finally {
    try {
      await browser?.close()
    } finally {
      await db.stop()
    }
    for (const sig of signals) process.off(sig, stop)
  }
}
review().catch((error) => {
  console.error(error.message.replace(/#pass=[^\s'"]+/g, '#pass=…'))
  process.exitCode = 1
})
