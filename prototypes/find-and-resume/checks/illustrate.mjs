import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { fresh, launch } from './helpers.mjs'

// Render the review illustrations from sample content in disposable contexts.
const browser = await launch()
try {
  for (const scene of [
    'search',
    'reader',
    'menu',
    'look',
    'picker',
    'newtab',
    'tabs',
    'compare',
    'ocr',
    'smart',
  ]) {
    const theme = ['look', 'picker', 'reader', 'ocr'].includes(scene) ? 'dark' : 'light'
    const { ctx, page, open, btn, errors } = await fresh(
      browser,
      scene === 'compare' ? 1280 : 1140,
      scene === 'compare' ? 900 : 780,
      theme
    )
    await open(scene === 'picker' ? 'look' : ['compare', 'newtab'].includes(scene) ? 'tabs' : scene)
    if (scene === 'reader') {
      await btn('Следующая страница').click()
      await btn('Увеличить').click()
      await btn('Видео').click()
      await page.waitForFunction(() => document.querySelector('video')?.readyState >= 1)
      await page.locator('video').evaluate((video) => {
        video.currentTime = 8
      })
      await page.waitForFunction(() => {
        const video = document.querySelector('video')
        return video.currentTime >= 7.9 && !video.seeking
      })
      await btn('Закрыть материал').click()
      await btn('Продолжить видео').waitFor()
    }
    if (scene === 'look') {
      await page.locator('.look .primary').click()
      await page.locator('.dragfoot input').fill('87')
    }
    if (scene === 'picker') {
      await page.locator('.look .primary').click()
      await btn('Выбрать доску или материал').click()
    }
    if (scene === 'newtab') {
      await page.locator('.placebar input').fill('туман')
      await btn('Открыть в новой вкладке · Разбор освещения').click()
      await btn('Открыть в новой вкладке · Референсы').click()
      await btn('Закрыть вкладку · Референсы').click()
      await btn('Новая вкладка').click()
    }
    if (scene === 'tabs' || scene === 'compare') {
      await page.locator('.placebar input').fill('туман')
      await page.locator('.placegrid button').first().click()
      for (const name of ['Разбор освещения', 'Референсы'])
        await btn('Открыть в новой вкладке · ' + name).click()
      await page.getByRole('tab', { name: 'Разбор освещения' }).click()
      if (scene === 'compare') {
        await btn('Закрепить доску').click()
        await page.getByRole('tab', { name: 'Свет и атмосфера' }).click()
        for (let step = 0; step < 16; step++) await page.locator('.draghandle').press('Shift+ArrowDown')
        await page.locator('.draghandle').evaluate((el) => el.blur())
      }
    }
    if (scene === 'ocr') await btn('Multiply').click()
    if (scene === 'smart') {
      await page.locator('.smarttitle .button').click()
      await page.locator('dialog .primary').click()
      await page.locator('.toast').waitFor({ state: 'hidden', timeout: 8000 })
    }
    await page.mouse.move(0, 0)
    await page.evaluate(() => Promise.all(Array.from(document.images, (image) => image.decode())))
    const path = fileURLToPath(new URL('../images/' + scene + '.jpg', import.meta.url))
    await page.locator('.window').screenshot({ path, quality: 91, animations: 'disabled' })
    assert.deepEqual(errors, [])
    await ctx.close()
  }
} finally {
  await browser.close()
}
