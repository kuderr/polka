import { Resvg } from '@resvg/resvg-js'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const raw = await readFile(new URL('../assets/installer.svg', import.meta.url))
const out = process.argv[2]
if (!out) throw Error('Expected a destination for the installer artwork')
await mkdir(out, { recursive: true })
for (const zoom of [1, 2]) {
  const renderer = new Resvg(raw, { fitTo: { mode: 'zoom', value: zoom }, font: { loadSystemFonts: false } })
  const image = renderer.render()
  if (image.width !== 640 * zoom || image.height !== 344 * zoom)
    throw Error('Finder layout and artwork size must agree')
  await writeFile(path.join(out, zoom === 1 ? 'Polka.png' : 'Polka@2x.png'), image.asPng())
}
