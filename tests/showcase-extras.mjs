import assert from 'node:assert/strict'
import { tr } from '../src/i18n.ts'
import { wait } from './fixture.mjs'

// These are the contents of a temporary study card. The UI uses the real translations.
const lesson = {
  ru: [
    'Сравнение двух вариантов света',
    'Сохраните положение камеры. Между кадрами меняйте только направление солнца.',
    'Выберите ракурс, где видны колонны и дальняя стена.',
    'Поверните источник света на 30° и сделайте второй кадр.',
    'Сравните тени и отражения на полу.',
    'В каком кадре лучше видна глубина зала?',
    'Сохранить исходный кадр',
    'Сравнить тени',
    'Записать наблюдения',
  ],
  en: [
    'Comparing two lighting setups',
    'Keep the camera still. Change only the direction of the sunlight.',
    'Frame the columns and the back wall.',
    'Rotate the light by 30° and take a second shot.',
    'Compare the shadows and reflections on the floor.',
    'Which shot gives the hall more depth?',
    'Save the first shot',
    'Compare the shadows',
    'Write down what changed',
  ],
  es: [
    'Dos formas de iluminar la sala',
    'Mantén la cámara fija. Cambia solo la dirección de la luz solar.',
    'Encuadra las columnas y la pared del fondo.',
    'Gira la luz 30° y haz una segunda toma.',
    'Compara las sombras y los reflejos en el suelo.',
    '¿En qué toma se aprecia mejor la profundidad de la sala?',
    'Guardar la primera toma',
    'Comparar las sombras',
    'Anotar los cambios',
  ],
  'pt-BR': [
    'Duas opções de iluminação',
    'Mantenha a câmera fixa. Mude apenas a direção da luz do sol.',
    'Enquadre as colunas e a parede do fundo.',
    'Gire a luz em 30° e faça uma segunda imagem.',
    'Compare as sombras e os reflexos no chão.',
    'Qual imagem transmite melhor a profundidade do salão?',
    'Salvar a primeira imagem',
    'Comparar as sombras',
    'Anotar as mudanças',
  ],
  de: [
    'Zwei Lichtstimmungen im Vergleich',
    'Lass die Kamera an derselben Stelle. Ändere nur den Einfallswinkel des Sonnenlichts.',
    'Nimm die Säulen und die Rückwand ins Bild.',
    'Drehe die Lichtquelle um 30° und mach eine zweite Aufnahme.',
    'Vergleiche die Schatten und Spiegelungen auf dem Boden.',
    'Auf welchem Bild wirkt der Saal tiefer?',
    'Erstes Bild speichern',
    'Schatten vergleichen',
    'Änderungen notieren',
  ],
  fr: [
    'Deux éclairages à comparer',
    'Gardez la caméra fixe. Modifiez uniquement la direction des rayons du soleil.',
    'Cadrez les colonnes et le mur du fond.',
    'Tournez la source de 30° et prenez une deuxième vue.',
    'Comparez les ombres et les reflets au sol.',
    'Quelle vue donne le plus de profondeur à la salle ?',
    'Garder la première vue',
    'Comparer les ombres',
    'Noter les différences',
  ],
  ja: [
    '2つの光の当て方を比べる',
    'カメラを固定し、太陽光の向きだけを変えて撮影します。',
    '柱と奥の壁が見える構図を選びます。',
    '光源を30度回転させて、もう1枚撮影します。',
    '床の影と反射を見比べます。',
    'ホールの奥行きをより感じられるのはどちらですか？',
    '最初の画像を保存する',
    '影を見比べる',
    '違いを記録する',
  ],
  'zh-CN': [
    '比较两种布光方案',
    '固定相机位置，只改变阳光的照射方向。',
    '选择能同时看到立柱和后墙的构图。',
    '将光源旋转 30°，再拍一张。',
    '比较地面上的阴影和反射。',
    '哪张图更能体现大厅的纵深感？',
    '保存第一张图',
    '比较阴影',
    '记录差异',
  ],
}

export function noteBody(library, item, code) {
  const [heading, intro, first, second, third, question, save, compare, record] = lesson[code]
  return [
    '## ' + heading,
    intro,
    '',
    '1. ' + first,
    '2. ' + second,
    '3. ' + third,
    '',
    '> ' + question,
    '',
    '- [x] ' + save,
    '- [ ] ' + compare,
    '- [ ] ' + record,
    '',
    ...library.items.filter((i) => i.id !== item.id && i.url).map((i) => '[' + i.title + '](' + i.url + ')'),
  ].join('\n')
}

// Upload standalone portrait, panorama and landscape examples. The gallery
// should display each file in full, with no changes to the application's CSS.
export async function addPhotos(db, page, folder) {
  const samples = [
    ['morning', 218, 388, 126, 0],
    ['forest', 700, 306, 0, 33],
    ['hall', 251, 388, 431, 0],
    ['spheres', 700, 383, 0, 2],
    ['nodes', 700, 384, 0, 2],
  ]
  for (const [name, w, h, x, y] of samples.reverse()) {
    const data = await page.evaluate(
      async ({ name, w, h, x, y }) => {
        const image = new Image()
        image.src = '/examples/' + name + '.jpg'
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d').drawImage(image, -x, -y)
        return canvas.toDataURL()
      },
      { name, w, h, x, y }
    )
    const response = await fetch(
      db.base + '/api/file?name=' + name + '.png&folder=' + folder + '&plan=0&cover=0',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + db.key, 'Content-Type': 'application/octet-stream' },
        body: Buffer.from(data.split(',')[1], 'base64'),
      }
    )
    assert.ok(response.ok)
  }
}

export async function showcaseExtras({ db, page, B, code, library, shot }) {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  async function darkShot(name) {
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await shot(name)
  }
  const view = (name) => B(name, page.locator('.view-toggle')).click()
  const focus = page.locator('.board-focus[role="toolbar"]')
  await page.locator('.node-note[data-id="planes"]').click()
  await B('Фокус', page.locator('.board-options')).click()
  await focus.waitFor()
  await wait(350)
  // Pan the canvas up slightly so the second, dimmed row remains in view.
  const box = await page.locator('.work-area').boundingBox()
  await page.mouse.move(box.x + box.width * 0.7, box.y + 215)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + 113, { steps: 10 })
  await page.mouse.up()
  assert.equal(await page.locator('.node-card.outside-focus').count(), 2)
  assert.equal(await page.locator('.node-note.outside-focus').count(), 1)
  const cards = await page.locator('.node-card').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect()
      return box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
    })
  )
  assert.ok(cards.every(Boolean), 'The complete chain and the dimmed row should fit on screen')
  await darkShot('focus')
  await page.keyboard.press('Escape')
  const item = library.items.find((i) => i.title === tr('Освещение с Lumen'))
  await db.rpc('edit', {
    id: item.id,
    version: item.updated,
    title: item.title,
    body: noteBody(library, item, code),
  })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await view('Полка')
  await B('Освещение с Lumen').click()
  await page.locator('.task-line').nth(2).waitFor()
  await page.locator('.note-markdown blockquote:last-child').waitFor()
  await page.waitForFunction(() => {
    const img = [...document.querySelectorAll('.detail-shell img')]
    return img.length === 4 && img.every((i) => i.naturalWidth > 0)
  })
  await darkShot('detail')
  await page.keyboard.press('Escape')
  const folder = library.folders.find((f) => f.name === tr('Референсы')).id
  await addPhotos(db, page, folder)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const tree = page.locator('.drawer')
  await B('Референсы', tree).click()
  await view('Галерея')
  for (const option of ['Крупные карточки', 'Изображения']) {
    await page.locator('.sort-btn').click()
    await page.getByRole('menuitem', { name: tr(option), exact: true }).click()
  }
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('.mat-gallery img')]
    return (
      imgs.length === 5 &&
      imgs.every((img) => {
        const b = img.getBoundingClientRect()
        return (
          img.naturalWidth &&
          b.bottom < innerHeight &&
          getComputedStyle(img).objectFit === 'contain' &&
          Math.abs(b.width - (b.height * img.naturalWidth) / img.naturalHeight) < 2
        )
      })
    )
  })
  await darkShot('gallery')
}
