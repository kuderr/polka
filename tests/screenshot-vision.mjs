// Optional macOS-only integration benchmark. The regular browser suite uses
// deterministic regions so it also runs without an OCR framework.
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { fresh } from './fixture.mjs'

const labels = [
  'Multiply',
  'Линейный цвет',
  'Маска',
  'Multiply Multiply',
  'Затухание',
  'Смешать',
  'Multiply',
  'Освещение',
  'Texture',
  'Канал',
  'Нормаль',
  'Шум',
]

function sample(dark, zoom, empty) {
  const bg = dark ? '#21232e' : '#f6f7fa'
  const card = dark ? '#343949' : '#fff'
  const ink = dark ? '#f7f9ff' : '#232735'
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="660">',
    '<rect width="100%" height="100%" fill="' + bg + '"/>',
  ]
  for (const [i, label] of labels.entries()) {
    const row = Math.floor(i / 3)
    const x = 26 + (i % 3) * 318,
      y = 36 + row * 152
    svg.push(`<rect x="${x}" y="${y}" width="285" height="112" rx="8" fill="${card}"/>`)
    if (!empty)
      svg.push(
        `<text x="${x + 16}" y="${y + 32}" fill="${ink}"
          font-family="Arial" font-weight="600" font-size="${12 + row * 2}">${label}</text>`
      )
  }
  return new Resvg(svg.join('') + '</svg>', { fitTo: { mode: 'zoom', value: zoom } }).render().asPng()
}

if (process.platform !== 'darwin') throw Error('Run this check on macOS 13 or later.')
const folder = await fresh()
for (const name of ['light', 'dark', 'retina', 'negative']) {
  const image = sample(name === 'dark' || name === 'retina', name === 'retina' ? 2 : 1, name === 'negative')
  await writeFile(join(folder, name + '.png'), image)
}
const build = execFileSync(
  'cargo',
  [
    'test',
    '--locked',
    '--release',
    '--manifest-path',
    'src-tauri/Cargo.toml',
    '--lib',
    '--no-run',
    '--message-format=json',
  ],
  { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
)
const binary = build
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .find((item) => item.target?.name === 'polka_core' && item.executable)?.executable
if (!binary) throw Error('Library test executable missing')
execFileSync(
  '/usr/bin/time',
  ['-l', binary, '--exact', 'screenshot_text::tests::generated', '--ignored', '--nocapture'],
  {
    stdio: 'inherit',
    env: { ...process.env, POLKA_VISION_FIXTURES: folder },
  }
)
