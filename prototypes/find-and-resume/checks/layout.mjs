import { launch, fresh, delay } from './helpers.mjs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chromium'
const browser = await launch(engine)
const sizes = [
  [320, 640],
  [360, 740],
  [390, 844],
  [430, 800],
  [550, 650],
  [640, 700],
  [660, 720],
  [661, 710],
  [720, 670],
  [760, 690],
  [761, 670],
  [800, 650],
  [880, 700],
  [881, 680],
  [940, 720],
  [1024, 740],
  [1041, 725],
  [1120, 760],
  [1141, 740],
  [1280, 835],
  [1440, 900],
  [1680, 960],
]
const issues = []
let done = 0
try {
  const { page, open, errors } = await fresh(browser)
  page.setDefaultTimeout(16000)
  for (const name of [
    'search',
    'reader',
    'menu',
    'look',
    'pin',
    'picker',
    'boardref',
    'ocr',
    'smart',
    'tabs',
    'newtab',
    'reopen',
    'three',
    'camera',
    'both',
  ]) {
    const places = ['newtab', 'reopen', 'three', 'camera', 'both'].includes(name)
    await open(
      name === 'pin' ? 'look' : ['picker', 'boardref'].includes(name) ? 'menu' : places ? 'tabs' : name
    )
    if (name === 'pin') await page.locator('.look .primary').click()
    if (['picker', 'boardref'].includes(name)) await page.keyboard.press('Shift+q')
    if (name === 'boardref') await page.locator('.refrow').nth(1).click()
    if (places && name !== 'newtab') {
      for (const title of ['Разбор освещения', 'Референсы'])
        await page.getByRole('button', { name: 'Открыть в новой вкладке · ' + title }).click()
      if (name !== 'three') await page.getByRole('tab', { name: 'Разбор освещения' }).click()
      if (name === 'both') await page.getByRole('button', { name: 'Закрепить доску' }).click()
    }
    if (name === 'reopen') {
      await page.getByRole('button', { name: 'Закрыть вкладку · Разбор освещения' }).click()
      await page.getByRole('button', { name: 'Закрыть вкладку · Референсы' }).click()
    }
    if (['newtab', 'reopen'].includes(name))
      await page.getByRole('button', { name: 'Новая вкладка', exact: true }).click()
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      if (name === 'search' && width <= 760 && (await page.locator('.resultlist').isVisible())) {
        await page.locator('.resultlist button').first().click()
        await delay(60)
      }
      const problems = await page.evaluate(() => {
        const r = []
        for (const n of document.querySelectorAll(
          'body,.lab,.window,.panel,.appbar,.labhead,.labfoot,.readheader,.readerbody,.photofoot,.dragfoot,.seg,.smarttitle,.smartbody,.dialog[open],.smartgrid,.menustage,.filters,.cardcommands,.canvas,.ocrbody,.docarea,.scope,.resulttitle,.examplequeries,.resultnav,.zoomset,.ocrnote,.simcontrols,.mobileNav,.labtabs,.smartgrid button,.paperheading,.refwindow,.refpicker,.refrow,.reftabs,.refboard,.placepanel,.placebar,.placetree,.placesnav,.placetab,.placebody,.placegrid,.placerow,.placepicker,.placefilter,.placechoices,.placechoice,.placeundo,.tabtools,.tabrail'
        )) {
          if (!n.offsetWidth) continue
          if (n.scrollWidth > n.clientWidth + 3)
            r.push(n.className + ' overflow ' + n.scrollWidth + '/' + n.clientWidth)
        }
        const pin = document.querySelector('.refwindow')
        if (pin) {
          const a = pin.getBoundingClientRect(),
            b = document
              .querySelector(document.querySelector('.lab-look') ? '.canvas' : '.window')
              .getBoundingClientRect()
          if (a.left < b.left || a.top < b.top || a.right > b.right + 2 || a.bottom > b.bottom + 2)
            r.push('reference outside')
          const strip = document.querySelector('.placetabs')
          if (strip && a.top < strip.getBoundingClientRect().bottom) r.push('reference covers tab strip')
        }
        const hit = document.querySelector('.notescroll mark.current')
        if (hit) {
          const a = hit.getBoundingClientRect(),
            b = document.querySelector('.notescroll').getBoundingClientRect()
          if (a.top < b.top - 1 || a.bottom > b.bottom + 1) r.push('match outside')
        }
        const img = document.querySelector('.photoarea img')
        if (img && img.getBoundingClientRect().width < innerWidth * 0.5) r.push('tiny image')
        const picker = document.querySelector('.variants')
        if (picker) {
          const first = picker.getBoundingClientRect(),
            last = document.querySelector('.cardcommands').getBoundingClientRect()
          if (first.top < last.bottom - 1 || first.bottom > innerHeight - 30) r.push('picker covers actions')
        }
        return r
      })
      if (problems.length) issues.push([name, width, problems])
      done++
    }
  }
  console.log(engine, done, 'layouts', issues.length, 'issues', JSON.stringify(issues), errors)
  assert.equal(issues.length + errors.length, 0)
} finally {
  await browser.close()
}
