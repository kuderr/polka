import { launch, fresh, delay, root } from './helpers.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const engine = process.argv[2] || 'chromium'
const browser = await launch(engine)
const run = async (w, h, theme) => {
  const { page, ctx, open, shot, btn, errors } = await fresh(browser, w, h, theme, { hasTouch: w <= 660 })
  page.setDefaultTimeout(16000)
  let count = 0
  const mobile = w <= 760
  const l = (s) => page.locator(s)
  const click = async (target) => {
    const el = typeof target === 'string' ? btn(target) : target
    if (mobile) return el.tap()
    if (engine !== 'webkit') return el.click()
    // WebKit can deliver non-finite coordinates to Playwright's click interceptor.
    // Exercise native keyboard activation on this desktop configuration.
    await el.scrollIntoViewIfNeeded()
    assert.ok(await el.isEnabled(), 'disabled target ' + el)
    await el.press((await el.evaluate((n) => n.matches('input[type=checkbox]'))) ? 'Space' : 'Enter')
  }
  const scene = async (id) => {
    if (w <= 880) await l('.mobileNav select').selectOption(id)
    else
      await click(l('.labtabs button').nth(['search', 'reader', 'menu', 'look', 'ocr', 'smart'].indexOf(id)))
    await l('.lab-' + id).waitFor()
  }
  const check = async (condition, name) => {
    assert.ok(await condition, name)
    count++
  }
  const equal = (a, b, name) => {
    assert.equal(a, b, name)
    count++
  }
  const live = async (name) => {
    await delay(60)
    const issues = await page.evaluate(() => {
      const v = []
      for (const el of document.querySelectorAll(
        'body,.lab,.window,.panel,.appbar,.labhead,.labfoot,.readheader,.readerbody,.photofoot,.dragfoot,.seg,.smarttitle,.smartbody,.dialog[open],.smartgrid,.menustage,.filters,.cardcommands,.canvas,.ocrbody'
      )) {
        if (!el.offsetWidth) continue
        if (el.scrollWidth > el.clientWidth + 3)
          v.push(el.className + ' overflow ' + el.scrollWidth + '/' + el.clientWidth)
      }
      const pin = document.querySelector('.refwindow')
      if (pin) {
        const a = pin.getBoundingClientRect(),
          b = document.querySelector('.canvas').getBoundingClientRect()
        if (a.left < b.left || a.top < b.top || a.right > b.right + 2 || a.bottom > b.bottom + 2)
          v.push('reference outside')
      }
      return v
    })
    assert.deepEqual(issues, [], name + ' ' + JSON.stringify(issues))
    count++
    if (errors.length) throw Error(errors.slice(0, 3).join(' | '))
  }
  const view = async (name) => {
    await live(name)
    if (engine === 'chromium') await shot('test-' + name + '-' + w)
  }
  const status = (s) => console.log(engine, w, s, count)
  try {
    await open('search')
    await view('home')
    equal(await l('.resultlist button').count(), 4, 'results')
    if (mobile) await click(l('.resultlist button').first())
    const visibleMark = () =>
      l('.notescroll mark.current').evaluate((el) => {
        const sheet = el.closest('.notescroll').getBoundingClientRect(),
          r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && r.top >= sheet.top - 1 && r.bottom <= sheet.bottom + 1
      })
    await check(visibleMark(), 'First match visible')
    await click('Следующее совпадение')
    await check(visibleMark(), 'Second visible')
    await click('Следующее совпадение')
    await check(visibleMark(), 'Third visible')
    await click('Следующее совпадение')
    equal(await l('.readheader .arrows span').innerText(), '1 из 3', 'wrap')
    await click('На доску')
    await click(l('.boardchoices .listrow').first())
    await view('board')
    equal(await l('.sampleboard button').count(), 2, 'added')
    await click('Назад')
    await click('На доску')
    await check(l('.boardchoices .listrow').first().getByText('Показать').isVisible(), 'show existing')
    await click(l('.boardchoices .listrow').first())
    equal(await l('.sampleboard button').count(), 2, 'no duplicate')
    await page.keyboard.press('Escape')
    await l('dialog').waitFor({ state: 'detached' })
    if (mobile) await click('К результатам')
    await click(l('.scope'))
    await click(l('.scopes button').nth(1))
    equal(await l('.resultlist button').count(), 3, 'folder')
    await l('.findbox input').fill('#Свет')
    equal(await l('.resultlist button').count(), 3, 'in scope with tag')
    await l('.findbox input').fill('нетсовпадений')
    equal(await l('.resultlist button').count(), 0, 'empty')
    await click('Вернуть пример')
    await click(l('.resultlist button').nth(1))
    await click('На доску')
    await l('.boardchoices input').fill('Тестовая доска')
    await click(l('.boardchoices .listrow').last())
    await click('Отменить')
    equal(await l('.boardchoices .listrow').count(), 3, 'undo restores board directory')
    await click('Закрыть')
    if (mobile) await click('К результатам')
    await l('.findbox input').fill('силуэт')
    await l('.findbox input').press('Enter')
    await check(visibleMark(), 'enter opens a match')
    equal((await l('.notescroll mark.current').innerText()).toLowerCase(), 'силуэт', 'highlighted passage')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.matches('.resultlist [aria-pressed=true]'))
    equal(await l('.findbox input').inputValue(), 'силуэт', 'return preserves query')
    await page.keyboard.press('Escape')
    equal(await l('.findbox input').inputValue(), '', 'second Escape clears query')
    status('search')
    await scene('reader')
    await live('reader')
    await click('Следующая страница')
    await click('Увеличить')
    await click('Закрыть материал')
    await view('resume')
    await click('Продолжить чтение')
    equal(await l('.pager span').innerText(), '4 / 6', 'page')
    equal(await l('.zoomlabel').innerText(), '125%', 'zoom')
    await page.reload()
    await l('.pager span').waitFor()
    equal(await l('.pager span').innerText(), '4 / 6', 'page reload')
    equal(await l('.zoomlabel').innerText(), '125%', 'zoom reload')
    await click('Видео')
    await page.waitForFunction(
      () => document.querySelector('video')?.readyState >= 1 || document.querySelector('video')?.error
    )
    const videoMeta = await l('video').evaluate((v) => ({
      length: v.duration,
      code: v.error?.code,
      msg: v.error?.message,
      can: v.canPlayType('video/mp4'),
      webm: v.canPlayType('video/webm; codecs="vp8"'),
    }))
    console.log('media', videoMeta)
    if (videoMeta.length > 10) {
      await l('video').evaluate((v) => {
        v.currentTime = 7.8
      })
      await page.waitForFunction(
        () => document.querySelector('video').currentTime > 7.69 && !document.querySelector('video').seeking
      )
      await delay(240)
      await click('Закрыть материал')
      await click('Продолжить видео')
      await page.waitForFunction(() => document.querySelector('video')?.currentTime > 7.5)
      await check(
        l('video').evaluate((v) => v.paused && v.currentTime < 8.2),
        'resume without autoplay'
      )
      await view('video')
      await l('video').evaluate((v) => v.play())
      await page.waitForFunction(() => document.querySelector('video').currentTime > 8.3)
      await l('video').evaluate((v) => v.pause())
      await click('С начала')
      await page.waitForFunction(() => document.querySelector('video').currentTime < 0.1)
      await check(
        l('video').evaluate((v) => v.currentTime < 0.1),
        'video start'
      )
    } else {
      throw Error('Missing local video ' + JSON.stringify(videoMeta))
    }
    status('reader')
    await scene('menu')
    await live('menu')
    for (const [name, n] of [
      ['В 1.5.2', 15],
      ['Частые', 6],
      ['Группы', 9],
    ]) {
      await click(name)
      equal(await l('.commandgroup button').count(), n, 'commands ' + name)
      if (n !== 15 && h >= 735)
        await check(
          l('.cardcommands').evaluate((el) => el.clientHeight >= el.scrollHeight - 2),
          name + ' fits'
        )
      await live('menu ' + name)
    }
    await click('Копирование и экспорт')
    await click(l('[data-key=save]'))
    await view('export')
    await check(
      l('.clipboard')
        .inputValue()
        .then((v) => v.includes('## Экспозиция')),
      'full markdown'
    )
    await click(l('label input[type=checkbox]'))
    await check(
      l('.clipboard')
        .inputValue()
        .then((v) => v.includes('#Курс')),
      'tag'
    )
    await click('Выделить текст')
    await page.waitForFunction(() => {
      const el = document.querySelector('.clipboard')
      return el.selectionEnd - el.selectionStart === el.value.length
    })
    await check(
      l('.clipboard').evaluate((el) => el.selectionEnd - el.selectionStart === el.value.length),
      'selected'
    )
    await click('Закрыть')
    await click('Открыть меню')
    await click(l('[data-key=trash]'))
    await click('Вернуть на полку')
    await page.keyboard.press('2')
    equal(await l('.commandgroup button').count(), 6, '2')
    await page.keyboard.press('ArrowLeft')
    equal(await l('.commandgroup button').count(), 9, 'prev')
    await click(l('[data-key=move]'))
    await click(page.getByRole('dialog').getByText('Входящие'))
    await check(
      l('.materialstate')
        .innerText()
        .then((t) => t.includes('Входящие')),
      'moved'
    )
    status('menus')
    await scene('look')
    await live('look')
    await page.keyboard.press('q')
    await l('.photogrid button').first().waitFor()
    await page.keyboard.press('Space')
    equal(await l('.photogrid [aria-pressed=true]').count(), 1, 'space selects')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('q')
    equal(await l('.photofoot h2').innerText(), 'Освещение с Lumen', 'next')
    await page.keyboard.press('Escape')
    equal(await l('.photogrid [aria-pressed=true]').count(), 1, 'selection preserved')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('q')
    await click(l('.look .primary'))
    await view('pin')
    const handle = l('.draghandle'),
      box = await handle.boundingBox()
    await page.mouse.move(box.x + 22, box.y + 13)
    await page.mouse.down()
    await page.mouse.move(mobile ? box.x + 50 : box.x - 110, box.y + 75, { steps: 10 })
    await page.mouse.up()
    const moved = await handle.boundingBox()
    await check(moved.y > box.y + 15 || moved.x < box.x - 10, 'dragged')
    const size = l('.resize')
    const width = (await l('.refwindow').boundingBox()).width
    await size.press('ArrowLeft')
    await check((await l('.refwindow').boundingBox()).width < width, 'keyboard resize')
    await size.press('ArrowRight')
    await l('.dragfoot input').fill('68')
    await click('Увеличить')
    await click('Сетка')
    await view('moved')
    equal(await l('.dragfoot output').textContent(), '68%', 'opacity')
    await click('Следующее фото')
    equal(await l('.draghandle span').textContent(), 'Освещение с Lumen', 'pin switched')
    await click('Открепить')
    await check(l('.lightbox').isVisible(), 'unpinned')
    status('look')
    await scene('ocr')
    await live('ocr')
    await click('Multiply')
    equal(await l('.foundrows button').count(), 2, 'two multiplies')
    const before = await l('[data-found]').boundingBox()
    await click('Следующее совпадение')
    const after = await l('[data-found]').boundingBox()
    await check(after.y > before.y, 'highlight moved')
    await click('Увеличить фрагмент')
    await view('fragment')
    await click(l('.switch'))
    equal(await l('[data-found]').count(), 0, 'disabled')
    await click('Включить пример')
    await l('.recognition input').fill('unknown')
    await click('Показать весь текст')
    await check(
      l('.foundrows button')
        .count()
        .then((n) => n > 10),
      'all'
    )
    status('ocr')
    await scene('smart')
    await live('smart')
    equal(await l('.smartgrid button').count(), 4, 'smart count')
    await click(l('.smarttitle .button'))
    await click(l('dialog .primary'))
    await click('Добавить пример')
    await click('Добавить')
    equal(await l('.smartgrid button').count(), 5, 'rule')
    await click('Добавить пример')
    await page.getByLabel('Тег примера').selectOption('Курс')
    await click('Добавить')
    equal(await l('.smartgrid button').count(), 5, 'not matching')
    await view('rule')
    await click('Удалить подборку')
    await click('Удалить')
    equal(await l('.smartgrid button').count(), 10, 'all still owned')
    await click('Вернуть')
    equal(await l('.smartgrid button').count(), 5, 'undo remove')
    await page.reload()
    await l('.smartgrid button').first().waitFor()
    await check(btn('Удалить подборку').isVisible(), 'saved rule restored')
    equal(await l('.smartgrid button').count(), 4, 'rule survives reload without temporary cards')
    await click('План')
    await view('plan')
    const download = page.waitForEvent('download')
    await click('Скачать план (EN)')
    const file = await download
    const text = await readFile(await file.path(), 'utf8')
    const base = 'https://github.com/kuderr/polka/blob/v1.5.2/'
    const local = text.replaceAll(base + 'docs/', '').replaceAll(base, '../')
    await check(!text.includes('](../') && text.includes(base + 'src/useBodyQuery.ts'), 'portable code links')
    equal(local, await readFile(root + '/docs/NEXT.md', 'utf8'), 'downloaded plan matches the proposal')
    await click('Закрыть')
    await click(l('.labtools .icon'))
    await live('other theme')
    assert.deepEqual(errors, [], 'console/network')
    status('PASS')
  } catch (e) {
    console.error(errors.slice(0, 4))
    await shot('failure-' + engine + '-' + w)
    throw e
  } finally {
    await ctx.close()
  }
}
try {
  if (process.argv[3] !== 'mobile') await run(1280, 835, 'light')
  if (process.argv[3] !== 'desktop') await run(360, 760, 'dark')
} finally {
  await browser.close()
}
