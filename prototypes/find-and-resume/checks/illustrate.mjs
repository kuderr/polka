import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { fresh, launch } from './helpers.mjs'

// Render the six review illustrations from sample content in disposable contexts.
const browser = await launch()
try {
  for (const scene of ['search', 'reader', 'menu', 'look', 'ocr', 'smart']) {
    const theme = ['look', 'reader', 'ocr'].includes(scene) ? 'dark' : 'light'
    const { ctx, page, open, btn, errors } = await fresh(browser, 1140, 780, theme)
    await open(scene)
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
