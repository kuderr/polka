import assert from 'node:assert/strict'
import { addPhotos } from '../showcase-extras.mjs'

export default async function gallery({ db, page, B, tr, library, hold, click, point, move, wait }) {
  const folder = library.folders.find((f) => f.name === tr('Референсы')).id
  await addPhotos(db, page, folder)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await B('Референсы', page.locator('.drawer')).click()
  const options = page.locator('.sort-btn')
  const option = (name) => page.getByRole('menuitem', { name: tr(name), exact: true })
  await options.click()
  await option('Изображения').click()
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('.mat-grid img')]
    return images.length === 5 && images.every((img) => img.naturalWidth)
  })

  async function checkPhotos() {
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll('.mat-gallery img')]
      return (
        images.length === 5 &&
        images.every((img) => {
          const b = img.getBoundingClientRect()
          return (
            img.naturalWidth &&
            b.height > 0 &&
            b.bottom < innerHeight &&
            getComputedStyle(img).objectFit === 'contain' &&
            Math.abs(b.width - (img.naturalWidth * b.height) / img.naturalHeight) < 2
          )
        })
      )
    })
    return page
      .locator('.mat-gallery img')
      .evaluateAll((images) => images.map((img) => img.getBoundingClientRect().width))
  }

  await wait(250)
  await hold(1)
  await click(B('Галерея', page.locator('.view-toggle')), 0.65)
  const before = await checkPhotos()
  await hold(1.2)
  await click(options)
  const large = option('Крупные карточки')
  await large.waitFor()
  await hold(0.8)
  await click(large)
  await page.locator('.density-large .mat-gallery').waitFor()
  const after = await checkPhotos()
  assert.ok(
    after.every((width, i) => width > before[i]),
    'All five photos should grow'
  )
  assert.ok(Math.max(...after) > 3 * Math.min(...after), 'Keep the panorama and portrait distinct')
  await move(await point(page.locator('.page-title'), 0.58))
  await hold(1.5)
}
