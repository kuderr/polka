import { launch, fresh, delay, root } from './helpers.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const engine = process.argv[2] || 'chromium'
const browser = await launch(engine)
const run = async (w, h, theme) => {
  const { page, ctx, open, shot, btn, errors } = await fresh(browser, w, h, theme, {
    hasTouch: w <= 660,
    reducedMotion: process.argv.includes('--motion') ? 'no-preference' : 'reduce',
  })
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
      await click(
        l('.labtabs button').nth(['search', 'reader', 'menu', 'look', 'ocr', 'smart', 'tabs'].indexOf(id))
      )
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
        'body,.lab,.window,.panel,.appbar,.labhead,.labfoot,.readheader,.readerbody,.photofoot,.dragfoot,.seg,.smarttitle,.smartbody,.dialog[open],.smartgrid,.menustage,.filters,.cardcommands,.canvas,.ocrbody,.toast,.listrow,.sourcefield,.findbox,.refwindow,.refpicker,.refrow,.placepanel,.placebar,.placetab,.tabrail,.placepicker,.placechoices,.placechoice,.placeundo'
      )) {
        if (!el.offsetWidth) continue
        if (el.scrollWidth > el.clientWidth + 3)
          v.push(el.className + ' overflow ' + el.scrollWidth + '/' + el.clientWidth)
      }
      const pin = document.querySelector('.refwindow')
      if (pin) {
        const a = pin.getBoundingClientRect(),
          b = document
            .querySelector(document.querySelector('.lab-look') ? '.canvas' : '.window')
            .getBoundingClientRect()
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
    const field = l('.findbox input')
    const rows = l('.resultlist button')
    const focusIs = (locator) => locator.evaluate((node) => document.activeElement === node)
    await field.press('ArrowDown')
    await check(focusIs(rows.first()), 'Down starts at first result')
    await page.keyboard.press('ArrowDown')
    await check(focusIs(rows.nth(1)), 'Down moves to second result')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await check(focusIs(field), 'Up from first result returns to search')
    await l('.scope').press('ArrowUp')
    await l('.scopes button:last-child:focus').waitFor()
    await page.keyboard.press('Enter')
    equal(await rows.count(), 0, 'Inbox empty')
    await click('Искать везде · 4')
    equal(await field.inputValue(), 'туман', 'broader scope retains query')
    equal(await rows.count(), 4, 'scope restored')
    await field.fill('хвойном'.normalize('NFD'))
    equal(await rows.count(), 1, 'normalized Cyrillic query')
    equal(
      (await rows.first().locator('h3 mark').innerText()).toLowerCase(),
      'хвойном',
      'match retains original title text'
    )
    await field.fill('атмосфера')
    await check(rows.first().locator('small mark').isVisible(), 'matched folder is shown')
    await field.press('Enter')
    await check(
      l(mobile ? '.foldermatch mark' : '.path mark').isVisible(),
      'folder context remains visible in detail'
    )
    equal(await l('.readheader .arrows').count(), 0, 'folder match is not a paragraph')
    await page.keyboard.press('Escape')
    await field.fill('epicgames.com')
    equal(await rows.count(), 2, 'source domains are searchable')
    await field.press('Control+Enter')
    await check(
      l('.sourceaddress textarea')
        .inputValue()
        .then((url) => url.startsWith('https://dev.epicgames.com/')),
      'offline source address'
    )
    await page.keyboard.press('Escape')
    await field.press('Enter')
    await check(l('.sourcefield mark.current').isVisible(), 'source field highlighted')
    await page.keyboard.press('Escape')
    await field.fill('туман')
    if (mobile) await click(rows.first())
    else await field.press('Enter')
    await check(focusIs(l('.notescroll')), 'card receives focus')
    const visibleMark = () =>
      l('.notescroll mark.current').evaluate((el) => {
        const sheet = el.closest('.notescroll').getBoundingClientRect(),
          r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && r.top >= sheet.top - 1 && r.bottom <= sheet.bottom + 1
      })
    await check(visibleMark(), 'First match visible')
    await page.keyboard.press('Enter')
    equal(await l('.readheader .arrows span').innerText(), '2 из 3', 'Enter advances in text')
    const scroll = await l('.notescroll').evaluate((el) => {
      el.scrollTop = 118
      return el.scrollTop
    })
    await delay(50)
    await scene('reader')
    await scene('search')
    equal(await field.inputValue(), 'туман', 'query survives scene switch')
    equal(await l('.readheader .arrows span').innerText(), '2 из 3', 'same occurrence')
    equal(await l('.notescroll').evaluate((el) => el.scrollTop), scroll, 'same reading position')
    await l('.notescroll').press('Shift+Enter')
    equal(await l('.readheader .arrows span').innerText(), '1 из 3', 'Shift+Enter reverses')
    await click('Следующее совпадение')
    await check(visibleMark(), 'Second visible')
    await click('Следующее совпадение')
    await check(visibleMark(), 'Third visible')
    await click('Следующее совпадение')
    equal(await l('.readheader .arrows span').innerText(), '1 из 3', 'wrap')
    await click('На доску')
    const boardInput = l('.boardchoices input')
    await boardInput.fill('е')
    await boardInput.press('Enter')
    await check(focusIs(l('.boardchoices .listrow').first()), 'ambiguous name focuses a choice')
    equal(await l('.toast.placement').count(), 0, 'ambiguous name adds nothing')
    await page.keyboard.press('Enter')
    await l('.toast.placement').waitFor()
    equal(await l('dialog[open]').count(), 0, 'returns to passage after placement')
    await check(visibleMark(), 'placement keeps the match visible')
    await view('placement')
    await click('Показать')
    await view('board')
    equal(await l('.sampleboard button').count(), 2, 'added')
    await click('Готово')
    await check(btn('Отменить').isVisible(), 'undo remains after inspection')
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
    await click('Сбросить поиск')
    equal(await field.inputValue(), '', 'reset from empty query')
    equal(await l('.scope span').innerText(), 'Свет и атмосфера', 'local reset preserves scope')
    await click(l('.resultlist button').nth(1))
    await click('На доску')
    await boardInput.fill('Д'.repeat(54))
    await live('long name')
    await click(l('.boardchoices .listrow').last())
    await live('long placement')
    await click('Показать')
    await live('long title in board preview')
    await click('Готово')
    await click('Отменить')
    await click('На доску')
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
    await scene('tabs')
    await live('single place')
    const visibleTabs = page.getByRole('tab')
    const location = (name) => page.getByRole('tab', { name, exact: true })
    const openPlace = async (name, newTab = true) => {
      if (mobile) await click('Папки и доски')
      if (newTab) await click('Открыть в новой вкладке · ' + name)
      else
        await click(
          page.getByRole('navigation', { name: 'Папки и доски' }).getByRole('button', { name, exact: true })
        )
    }
    const project = 'Свет и атмосфера'
    const board = 'Разбор освещения'
    const where = l('.placebar input')
    equal(await visibleTabs.count(), 0, 'no strip for a single place')
    await l('.reftrigger').press('Shift+q')
    await check(l('.refpicker input').isVisible(), 'first invocation opens the library')
    await l('.refpicker input').press('Escape')
    await l('.refwindow').waitFor({ state: 'hidden' })
    await where.fill('туман')
    await where.press('Shift+q')
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)))
    equal(await l('.refwindow').count(), 0, 'shortcut leaves typing alone')
    await check(focusIs(where), 'closing the reference does not steal focus on the next frame')
    await where.fill('туман')
    await click(l('.placegrid button').first())
    const newTab = btn('Новая вкладка')
    const plusPosition = () => newTab.evaluate((button) => Math.round(button.getBoundingClientRect().right))
    const initialPlus = await plusPosition()
    const restore = btn('Вернуть закрытую вкладку')
    const chooser = l('.placepicker input')
    const choices = l('.placechoice')
    equal(await restore.count(), 0, 'no history control until a tab closes')
    await check(
      page.evaluate(() =>
        ['KeyT', 'KeyW', 'Shift+KeyT'].every((combo) =>
          ['ctrlKey', 'metaKey'].every((mod) =>
            document.activeElement.dispatchEvent(
              new KeyboardEvent('keydown', {
                bubbles: true,
                cancelable: true,
                [mod]: true,
                code: combo.split('+').pop(),
                shiftKey: combo.includes('Shift'),
              })
            )
          )
        )
      ),
      'web study leaves browser shortcuts alone'
    )
    await newTab.press('Enter')
    equal(await choices.count(), 8, 'all sample folders and boards in one place')
    await check(
      mobile ? l('.placepicker').isVisible() : focusIs(chooser),
      'open searchable chooser without a blank tab'
    )
    await view('new-tab')
    const pickerTop = () =>
      chooser.evaluate(async (input) => {
        await Promise.all(
          input
            .closest('dialog')
            .getAnimations()
            .map((a) => a.finished)
        )
        return Math.round(input.getBoundingClientRect().top)
      })
    const startY = await pickerTop()
    await chooser.fill('Нет такой доски')
    await chooser.press('Enter')
    equal(await choices.count(), 0, 'empty result keeps chooser open')
    await check(l('.placepicker .empty').isVisible(), 'empty chooser offers another search')
    equal(await pickerTop(), startY, 'search box stays in place for empty results')
    await chooser.press('Escape')
    await l('.placepicker').waitFor({ state: 'hidden' })
    equal(await visibleTabs.count(), 0, 'Escape leaves single place alone')
    await check(focusIs(newTab), 'cancel restores invoking control')
    equal(await where.inputValue(), 'туман', 'cancel preserves folder query')
    equal(await l('.placegrid button[aria-pressed=true]').count(), 1, 'cancel preserves selection')
    await click(newTab)
    await click(l('.placefilter .reftabs button').nth(1))
    equal(await choices.count(), 5, 'folders filter')
    await click(l('.placefilter .reftabs button').nth(2))
    equal(await choices.count(), 3, 'boards filter')
    await chooser.press('ArrowDown')
    equal(await l('.placechoice[aria-selected=true] span').innerText(), board, 'arrows move through choices')
    await check(focusIs(chooser), 'arrows keep text input active')
    await chooser.fill('  ОСВЕЩЕНИЯ ')
    equal(await choices.count(), 1, 'case-insensitive fragment')
    equal(await pickerTop(), startY, 'filtering keeps the chooser input in place')
    await chooser.evaluate((el) =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })
      )
    )
    await check(chooser.isVisible(), 'composition confirmation does not open a place')
    await chooser.press('Enter')
    equal(await visibleTabs.count(), 2, 'second place opens the strip')
    await check(focusIs(location(board)), 'focus newly created tab')
    await click(l('.placecanvas .icon').last())
    await l('.placecanvas').press('ArrowRight')
    const transform = await l('.placecamera').evaluate((el) => el.style.transform)
    await openPlace('Референсы')
    equal(await visibleTabs.count(), 3, 'three destinations')
    await click(newTab)
    await chooser.fill('атмосфера')
    await check(l('.placechoice small').getByText('Уже открыта').isVisible(), 'marks open places')
    await click(choices.first())
    equal(await visibleTabs.count(), 3, 'revisit reuses tab')
    equal(await where.inputValue(), 'туман', 'per-tab search')
    equal(await l('.placegrid button[aria-pressed=true]').count(), 1, 'per-tab selection')
    await location(project).press('ArrowRight')
    await l('.placecanvas').waitFor()
    await check(focusIs(location(board)), 'arrow navigation keeps focus on active tab')
    equal(await l('.placecamera').evaluate((el) => el.style.transform), transform, 'per-board camera')
    equal(await l('.placecanvas .zoomlabel').innerText(), '125%', 'per-board zoom')
    equal(await plusPosition(), initialPlus, 'new tab button stays aligned with three tabs')
    await view('three-tabs')
    await click('Закрепить доску')
    equal(await l('.refboard button').count(), 2, 'board in floating window')
    const reference = await l('.refwindow').elementHandle()
    const sameReference = (node, title) =>
      node.isConnected &&
      document.querySelectorAll('.refwindow').length === 1 &&
      node.querySelector('.draghandle span')?.innerText === title
    await click(location(project))
    await view('tabs-plus-reference')
    equal(await where.inputValue(), 'туман', 'switching with a floating board preserves query')
    equal(await l('.refboard button').count(), 2, 'board stays visible above second tab')
    await check(reference.evaluate(sameReference, board), 'switching tabs keeps the same reference window')
    await click(newTab)
    await chooser.press('Escape')
    await l('.placepicker').waitFor({ state: 'hidden' })
    await check(
      reference.evaluate(sameReference, board),
      'canceling the tab picker keeps the same reference window'
    )
    await click('Закрепить выбранный материал')
    await check(
      reference.evaluate(sameReference, 'Утро в хвойном лесу'),
      'pinning another target reuses the same reference window'
    )
    await click(location(board))
    await click('Закрепить доску')
    await click(location(project))
    await click('Открепить')
    await reference.dispose()
    await location(project).press('Delete')
    equal(await location(board).getAttribute('aria-selected'), 'true', 'close returns to previous place')
    await click('Закрыть вкладку · Референсы')
    equal(await visibleTabs.count(), 0, 'strip disappears with one place left')
    equal(await l('.placecanvas .zoomlabel').innerText(), '125%', 'closing sibling preserves view')
    await click(newTab)
    equal(await plusPosition(), initialPlus, 'reopen control does not move new tab button')
    await view('new-tab-with-history')
    await check(
      l('.placeundo').getByText('Референсы', { exact: false }).isVisible(),
      'chooser names the last closed tab'
    )
    await click(l('.placeundo'))
    equal(
      await location('Референсы').getAttribute('aria-selected'),
      'true',
      'reopen last closed sibling first'
    )
    await click(restore)
    equal(await location(project).getAttribute('aria-selected'), 'true', 'reopen prior closed tab')
    equal(await visibleTabs.first().innerText(), project, 'reopened at original position')
    equal(await where.inputValue(), 'туман', 'restore folder query')
    equal(await l('.placegrid button[aria-pressed=true]').count(), 1, 'restore folder selection')
    equal(await restore.count(), 0, 'no extra history entries')
    await click('Закрыть вкладку · ' + board)
    await click(restore)
    equal(
      await l('.placecamera').evaluate((el) => el.style.transform),
      transform,
      'restore board camera and zoom'
    )
    await click('Закрыть вкладку · ' + project)
    await click('Закрыть вкладку · Референсы')
    await openPlace('Вся библиотека', false)
    const offset = await l('.placegrid').evaluate((el) => {
      el.scrollTop = 168
      return el.scrollTop
    })
    await delay(50)
    await openPlace(board)
    await click(location('Вся библиотека'))
    equal(await l('.placegrid').evaluate((el) => el.scrollTop), offset, 'per-folder scroll')
    await location('Вся библиотека').press('Delete')
    await restore.press('Enter')
    equal(await l('.placegrid').evaluate((el) => el.scrollTop), offset, 'restore scroll on reopen')
    await click('Закрыть вкладку · ' + board)
    await openPlace(board)
    await click(restore)
    equal(await location(board).count(), 1, 'manual open invalidates an older restore for the same place')
    equal(
      await location('Референсы').getAttribute('aria-selected'),
      'true',
      'older closed place remains available'
    )
    await click(location('Вся библиотека'))
    if (!mobile && engine !== 'webkit') {
      const switchTo = page
        .getByRole('navigation', { name: 'Папки и доски' })
        .getByRole('button', { name: 'Материалы', exact: true })
      await switchTo.click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
      equal(
        await location('Вся библиотека').getAttribute('aria-selected'),
        'true',
        'modified click opens in background'
      )
      await location('Материалы').click({ button: 'middle' })
      equal(await location('Материалы').count(), 0, 'middle click closes tab')
    } else {
      if (mobile) await click('Папки и доски')
      const switchTo = page
        .getByRole('navigation', { name: 'Папки и доски' })
        .getByRole('button', { name: 'Материалы', exact: true })
      await switchTo.press('Control+Enter')
      equal(await location('Материалы').getAttribute('aria-selected'), 'true', 'keyboard opens in new tab')
      await location('Материалы').press('Delete')
      equal(await location('Материалы').count(), 0, 'keyboard closes tab')
    }
    await scene('search')
    await l('.scope').press('Shift+q')
    await l('.refboard').waitFor()
    equal(await l('.draghandle span').innerText(), board, 'shortcut reopens the last board across scenes')
    const refBounds = async () => l('.refwindow').boundingBox()
    const originalBounds = await refBounds()
    await click(l('.refboard button').first())
    await l('.draghandle').press('ArrowRight')
    equal(await l('.draghandle span').innerText(), 'Материалы в Unreal Engine', 'cycles only board members')
    await page.keyboard.press('Escape')
    await check(l('.refboard').isVisible(), 'Escape returns to board before hiding')
    await click('Выбрать доску или материал')
    await view('picker')
    const picker = l('.refpicker input')
    await click(l('.reftabs button').nth(1))
    equal(await l('.refrow').count(), 3, 'all boards including the changed board')
    await picker.fill('этюд')
    await picker.press('Enter')
    equal(await l('.refboard button').count(), 2, 'sees placement from search')
    await l('.draghandle').press('Control+k')
    await click(l('.reftabs button').nth(2))
    equal(await l('.refrow').count(), 8, 'all sample materials beyond the five photos')
    await picker.fill('нетсовпадений')
    await check(l('.no-refs').isVisible(), 'empty picker')
    await picker.fill('глубина')
    await picker.press('ArrowDown')
    await page.keyboard.press('Enter')
    equal(await l('.draghandle span').innerText(), 'Свет и глубина', 'title match prioritized over note body')
    equal(
      JSON.stringify(await refBounds()),
      JSON.stringify(originalBounds),
      'source change keeps window geometry'
    )
    await click('Выбрать доску или материал')
    await picker.press('Escape')
    equal(await l('.draghandle span').innerText(), 'Свет и глубина', 'cancel preserves item')
    await l('.draghandle').press('Shift+q')
    equal(await l('.refwindow').count(), 0, 'shortcut hides floating reference')
    await page.waitForFunction(() => document.activeElement?.matches('.scope'))
    await check(focusIs(l('.scope')), 'reference returns to invoking control')
    equal(await field.inputValue(), '', 'overlay shortcuts leave search untouched')
    status('tabs and reference')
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
      await scene('search')
      await check(
        l('video').evaluate((v) => v.paused),
        'hidden video pauses'
      )
      await scene('reader')
      await check(
        l('video').evaluate((v) => v.paused && v.currentTime > 8),
        'revisiting video keeps paused time'
      )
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
    const copyMenu = l('[data-key=share]')
    await copyMenu.press('ArrowRight')
    await check(l('.upmenu').isVisible(), 'Right opens actions instead of changing variant')
    await page.keyboard.press('ArrowLeft')
    await l('[data-key=share]:focus').waitFor()
    await check(focusIs(copyMenu), 'Left restores parent action')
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
    await click('Увеличить')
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
    await l('.dragfoot input').press('Escape')
    await check(focusIs(l('.look .primary')), 'Escape from opacity restores focus')
    equal(await l('.photofoot .zoomlabel').innerText(), '125%', 'unpin keeps zoom')
    await click(l('.look .primary'))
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
    await click('Окно референса')
    await click('Выбрать доску или материал')
    await l('.refpicker input').waitFor()
    equal(await l('.refrow').count(), 13, 'picker includes both temporary items and all boards')
    await l('.refpicker input').fill('лестнице')
    await l('.refpicker input').press('Enter')
    equal(await l('.draghandle span').innerText(), 'Отражения на лестнице', 'temporary item can be pinned')
    await click('Открепить')
    await scene('look')
    await scene('smart')
    equal(await l('.smartgrid button').count(), 5, 'example survives scene change')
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
    equal(await l('.planlist button').count(), 10, 'roadmap describes all ten ideas')
    const download = page.waitForEvent('download')
    await click('Скачать план (EN)')
    const file = await download
    const text = await readFile(await file.path(), 'utf8')
    const base = 'https://github.com/kuderr/polka/blob/v1.5.2/'
    const local = text.replaceAll(base + 'docs/', '').replaceAll(base, '../')
    await check(!text.includes('](../') && text.includes(base + 'src/useBodyQuery.ts'), 'portable code links')
    equal(local, await readFile(root + '/docs/NEXT.md', 'utf8'), 'downloaded plan matches the proposal')
    await click('Закрыть')
    await click(l('.themetoggle'))
    await live('other theme')
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('Storage blocked', 'SecurityError')
        },
      })
    })
    await page.reload()
    await click(l('.smarttitle .button'))
    await click(l('dialog .primary'))
    await check(
      l('.toast')
        .innerText()
        .then((s) => s.includes('до закрытия демо')),
      'temporary filter feedback with blocked storage'
    )
    await scene('reader')
    await click('Следующая страница')
    await click('Закрыть материал')
    await check(
      l('.resumebody .eyebrow')
        .innerText()
        .then((s) => s.toLowerCase().includes('до закрытия демо')),
      'temporary reading feedback with blocked storage'
    )
    await click('Продолжить чтение')
    equal(await l('.pager span').innerText(), '4 / 6', 'in-memory page with blocked storage')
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
