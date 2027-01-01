import { launch, fresh, delay, recording } from './helpers.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rename } from 'node:fs/promises'
const pending = recording + '.pending.mp4'
const browser = await launch()
try {
  const { page, open, btn, errors } = await fresh(browser, 1170, 770, 'light')
  await open('look')
  await page.addStyleTag({
    content:
      '.lab{padding:0!important;height:100dvh;grid-template-rows:1fr!important}.labhead,.labfoot{display:none!important}.window{border:0;border-radius:0}.indicator{width:24px;height:24px;position:fixed;z-index:100;pointer-events:none;border-radius:50%;border:2px solid white;box-shadow:0 2px 6px #0005,0 0 0 1px #0002;background:#184835aa}.indicator.touched{background:#83d9a8d9;transform:scale(.76)}',
  })
  await page.evaluate(() => {
    const el = document.createElement('i')
    el.className = 'indicator'
    el.id = 'cursor'
    document.body.appendChild(el)
  })
  await delay(120)
  const ff = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      '-framerate',
      '15',
      '-i',
      '-',
      '-an',
      '-vcodec',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '20',
      '-threads',
      '3',
      '-movflags',
      '+faststart',
      '-pix_fmt',
      'yuv420p',
      pending,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  let x = 803,
    y = 434,
    down = false,
    frames = 0
  const point = async (xx, yy) => {
    x = xx
    y = yy
    await page.mouse.move(xx, yy)
    await page.evaluate(
      ([xx, yy, d]) => {
        const el = document.getElementById('cursor')
        el.style.top = yy - 12 + 'px'
        el.style.left = xx - 12 + 'px'
        el.classList.toggle('touched', d)
      },
      [xx, yy, down]
    )
  }
  async function hold(n = 1) {
    const data = await page.screenshot({ type: 'jpeg', quality: 94 })
    for (let i = 0; i < n; i++) {
      if (!ff.stdin.write(data)) await once(ff.stdin, 'drain')
      frames++
    }
  }
  async function move(xx, yy, n = 10) {
    const ox = x,
      oy = y
    for (let i = 1; i <= n; i++) {
      const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / n)
      await point(ox + (xx - ox) * t, oy + (yy - oy) * t)
      await hold()
    }
  }
  async function over(el, n = 11, frac = 0.5) {
    const b = await el.boundingBox()
    if (!b) throw Error('Missing element ' + el)
    await move(b.x + b.width * frac, b.y + b.height / 2, n)
  }
  async function press() {
    down = true
    await page.mouse.down()
    await point(x, y)
    await hold(2)
  }
  async function release() {
    await page.mouse.up()
    down = false
    await point(x, y)
    await hold(3)
  }
  async function click(el) {
    await over(el)
    await press()
    await release()
    await hold(9)
  }
  await point(x, y)
  await hold(13)
  await click(btn('Закрепить поверх'))
  await page.locator('.draghandle').waitFor()
  await over(page.locator('.draghandle'))
  await press()
  await move(197, 171, 24)
  await release()
  await hold(12)
  const range = page.getByLabel('Непрозрачность')
  await over(range, 11, 0.91)
  await press()
  await move(x - 89, y, 15)
  await hold(10)
  await move(x + 69, y, 13)
  await release()
  await click(btn('Увеличить'))
  await over(page.locator('.resize'))
  await press()
  await move(x + 125, y + 95, 14)
  await release()
  await hold(10)
  await over(page.getByLabel('Теплота сцены'), 11, 0.07)
  await press()
  await move(x + 130, y, 16)
  await release()
  await hold(10)
  await click(btn('Сетка'))
  await over(page.locator('.draghandle'))
  await press()
  await move(681, 238, 18)
  await release()
  await hold(12)
  await click(btn('Выбрать доску или материал'))
  await click(page.locator('.reftabs button').nth(1))
  await hold(10)
  await click(page.locator('.refrow').filter({ hasText: 'Разбор освещения' }))
  await hold(14)
  await click(page.locator('.refboard button').first())
  await click(btn('Следующее фото'))
  await hold(12)
  await click(btn('Вернуться к доске'))
  await hold(10)
  await click(btn('Открепить'))
  await hold(12)
  ff.stdin.end()
  const [code] = await once(ff, 'close')
  console.log(code, 'frames', frames, 'sec', frames / 15, 'errors', errors)
  if (code !== 0 || errors.length) throw Error('Could not record the reference preview')
  await rename(pending, recording)
} finally {
  await browser.close()
}
