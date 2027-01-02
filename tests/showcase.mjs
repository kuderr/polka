// Renders the real sample project in an isolated profile, including both themes and the settings drawer.
import { launchBrowser } from './browser.mjs'
import { showcaseExtras } from './showcase-extras.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import { start, fresh, wait, result } from './fixture.mjs'

import { chooseLanguage, languages, tr } from '../src/i18n.ts'
import { copyFile, mkdir } from 'node:fs/promises'
import { dir } from './fixture.mjs'

const examples = {
  ru: [
    'Разбор освещения',
    'Как передать глубину кадра?',
    161,
    'Оставить ближние деревья тёмными. Дальний лес почти растворить в тумане.',
    'Сместить солнце к краю кадра. Проверить, читаются ли силуэты.',
    'туман',
    'контровой',
    'проверить',
    'отражения',
    'сравнить',
  ],
  en: [
    'Lighting study',
    'How do we create depth?',
    125,
    'Keep nearby trees dark. Let the distant forest fade into the fog.',
    'Move the sun to the edge of the frame. Check the silhouettes.',
    'fog',
    'backlight',
    'test',
    'reflections',
    'compare',
  ],
  es: [
    'Estudio de luz',
    '¿Cómo crear profundidad?',
    127,
    'Oscurecer los árboles cercanos. Perder el fondo en la niebla.',
    'Mover el sol hacia un borde. Comprobar las siluetas.',
    'niebla',
    'contraluz',
    'probar',
    'reflejos',
    'comparar',
  ],
  'pt-BR': [
    'Estudo de luz',
    'Como criar profundidade?',
    111,
    'Escurecer as árvores da frente. Dissolver o fundo na névoa.',
    'Deslocar o sol para a borda. Conferir as silhuetas.',
    'névoa',
    'contraluz',
    'testar',
    'reflexos',
    'comparar',
  ],
  de: [
    'Lichtstudie',
    'Wie entsteht Bildtiefe?',
    102,
    'Nahe Bäume dunkel halten. Den Wald im Nebel auflösen.',
    'Die Sonne an den Rand setzen. Silhouetten prüfen.',
    'Nebel',
    'Gegenlicht',
    'prüfen',
    'Reflexe',
    'Vergleich',
  ],
  fr: [
    'Étude de lumière',
    'Comment créer de la profondeur ?',
    202,
    'Garder les arbres proches sombres. Fondre le fond dans la brume.',
    'Décaler le soleil vers le bord. Vérifier les silhouettes.',
    'brume',
    'contre-jour',
    'vérifier',
    'reflets',
    'comparer',
  ],
  ja: [
    '光の研究',
    '奥行きはどう表現する？',
    29,
    '手前の木を暗くし、遠くの森は霧に溶け込ませる。',
    '太陽を画面の端に移す。シルエットが見えるか確認。',
    '霧',
    '逆光',
    '確認',
    '反射',
    '比較',
  ],
  'zh-CN': [
    '光照分析',
    '如何表现画面的纵深感？',
    90,
    '压暗近处的树木，让远处的森林隐入薄雾。',
    '把太阳移到画面边缘，检查剪影是否清晰。',
    '雾',
    '逆光',
    '验证',
    '反射',
    '对比',
  ],
}
// Regenerate just the gallery, focus and detail images with
// node tests/showcase.mjs --all --site --extras-only
const tour = process.argv.includes('--tour') ? process.argv[process.argv.indexOf('--tour') + 1] : null
const extrasOnly = process.argv.includes('--extras-only')
const codes =
  process.env.POLKA_SHOWCASE_LOCALE?.split(',') ??
  (process.argv.includes('--all') ? Object.keys(languages) : ['ru'])
for (const code of codes) await showcase(code)

async function showcase(code) {
  await chooseLanguage(code, false)
  const [boardName, question, underline, trees, sun, fog, backlight, check, reflection, compare] =
    examples[code]
  const file = (name) => path.join(result, 'polka-' + (code === 'ru' ? '' : code + '-') + name + '.png')
  const db = await start(await fresh())
  const browser = await launchBrowser()
  const page = await browser.newPage({
    locale: code,
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
  })
  const B = (key, parent = page) => parent.getByRole('button', { name: tr(key), exact: true })
  const errors = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  page.setDefaultTimeout(7500)
  const shots = []
  async function shot(name) {
    shots.push(name)
    await page.evaluate(() => document.fonts.ready)
    await page.mouse.move(820, 41)
    await wait(450)
    await page.screenshot({ path: file(name) })
  }
  try {
    await db.rpc('previews', { done: false })
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort('blockedbyclient'))
    // Use a portable desktop path for examples. A browser without Tauri's
    // bootstrap deliberately cannot know where the app was installed.
    await page.addInitScript(
      ({ base, key }) => {
        window.isTauri = true
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
          unregisterCallback: () => {},
          transformCallback: () => 1,
          invoke: async (name) => {
            if (name === 'bootstrap')
              return {
                base,
                key,
                root: 'C:\\Users\\Demo\\AppData\\Local\\Polka\\Library',
                files: 'C:\\Users\\Demo\\AppData\\Local\\Polka\\Library\\files',
                launcher: 'C:\\Apps\\Polka\\Polka.exe',
              }
            if (name === 'sync_folder') return { state: 'off' }
            if (name === 'reference_shortcut') return 'available'
            if (name === 'set_language' || name.startsWith('plugin:')) return 1
            throw Error('Unexpected native call ' + name)
          },
        }
      },
      { base: db.base, key: db.key }
    )
    await page.goto(db.base)
    await B('Попробовать на примере Unreal Engine').click()
    await B('Освещение с Lumen').waitFor()
    const library = await db.rpc('state')
    const id = (name) => library.items.find((i) => i.title === tr(name)).id
    const scope = library.folders.find((f) => f.name === tr('Свет и атмосфера')).id
    const card = (key, title, x, y) => ({ id: key, kind: 'card', item: id(title), x, y, w: 245, h: 202 })
    const note = (id, text, tone, x, y, w = 215, h = 155) => ({ id, kind: 'note', text, tone, x, y, w, h })
    const line = (id, from, to, text, tone, start = 'r', end = 'l', dashed = false) => ({
      id,
      from,
      to,
      text,
      start,
      end,
      tone,
      dashed,
    })
    const scene = {
      nodes: [
        {
          id: 'title',
          kind: 'text',
          x: -8,
          y: -14,
          w: 460,
          h: 56,
          tone: 'ink',
          text: question,
        },
        {
          id: 'underline',
          kind: 'ink',
          x: underline,
          y: 22,
          w: 159,
          h: 18,
          weight: 4,
          tone: 'green',
          points: [
            [3, 11],
            [11, 10],
            [28, 8],
            [42, 8],
            [61, 7],
            [79, 6],
            [91, 6],
            [115, 5],
            [136, 6],
            [151, 8],
          ],
        },
        card('cold', 'Холодный рассвет', 0, 80),
        card('warm', 'Туман в хвойном лесу', 0, 372),
        note('planes', trees, 'mint', 367, 108, 214, 144),
        note('light', sun, 'yellow', 367, 401, 214, 144),
        card('lumen', 'Освещение с Lumen', 707, 79),
        card('materials', 'Материалы в Unreal Engine', 707, 372),
        {
          id: 'sun',
          kind: 'ink',
          x: 532,
          y: 501,
          w: 45,
          h: 41,
          tone: 'orange',
          weight: 3,
          points: [
            [15, 20],
            [14, 15],
            [17, 12],
            [23, 11],
            [26, 15],
            [28, 18],
            [26, 23],
            [23, 26],
            [18, 26],
            [14, 23],
            [14, 19],
            [15, 17],
          ],
        },
        ...Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2
          return {
            id: 'ray' + i,
            kind: 'ink',
            x: 532,
            y: 501,
            w: 45,
            h: 41,
            tone: 'orange',
            weight: 2.7,
            points: [11, 14, 17].map((n) => [
              Math.round(21 + Math.cos(a) * n),
              Math.round(19 + Math.sin(a) * n),
            ]),
          }
        }),
      ],
      edges: [
        line('a', 'cold', 'planes', fog, 'green'),
        line('b', 'warm', 'light', backlight, 'orange'),
        line('c', 'planes', 'lumen', check, 'green'),
        line('d', 'light', 'materials', reflection, 'orange'),
        line('e', 'cold', 'warm', compare, 'ink', 'b', 't', true),
        line('f', 'lumen', 'materials', '', 'ink', 'b', 't', true),
      ],
    }
    const saved = await db.rpc('saveBoard', { scope, name: boardName, scene })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const entry = page.locator('.drawer').getByRole('button', { name: boardName, exact: true })
    await entry.waitFor({ timeout: 11000 })
    if (tour) {
      const { recordTour } = await import('./tours/record.mjs')
      await recordTour(tour, { db, page, B, tr, code, library, scope, entry, boardName })
      assert.deepEqual(errors, [])
      return
    }
    await entry.click()
    await page.waitForFunction(
      () => [...document.querySelectorAll('.node-card img')].filter((el) => el.naturalWidth > 0).length === 4
    )
    await B('Вместить доску').click()
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden', timeout: 8500 })
    await wait(500)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    if (!extrasOnly) {
      await shot('board')
      const blocks = await page
        .locator('.block-copy')
        .evaluateAll((nodes) => nodes.map((el) => el.scrollHeight - el.clientHeight))
      assert.ok(
        blocks.every((v) => v <= 2),
        'Clipped text: ' + blocks
      )
      await B('Настройки', page.locator('.drawer')).click()
      await B('Агенты · MCP', page.getByRole('dialog')).click()
      const setup = await page.locator('.connection-code').innerText()
      assert.ok(setup.includes('C:\\Apps\\Polka\\Polka.exe'))
      assert.ok(!setup.includes('POLKA_DATA') && !setup.includes(db.key))
      await shot('preferences')
      await page.keyboard.press('Escape')
      await B('Полка').click()
      await shot('cards')
      await B('На сегодня', page.locator('.drawer')).click()
      await page.locator('.study-main').waitFor()
      await shot('study')
      await entry.click()
      await page.locator('.wire-text').first().waitFor()
    }
    await showcaseExtras({ db, page, B, code, library, shot })
    assert.equal((await db.rpc('board', { id: saved.id })).scene.nodes.length, scene.nodes.length)
    assert.deepEqual(errors, [])
    if (process.argv.includes('--site')) {
      const folder = path.join(dir, 'site/media', code === 'ru' ? '' : code.toLowerCase())
      await mkdir(folder, { recursive: true })
      for (const name of shots) await copyFile(file(name), path.join(folder, name + '.png'))
    }
    console.log(code, 'SHOWCASE PASS ·', shots.join(', '))
  } finally {
    await browser.close()
    await db.stop()
  }
}
