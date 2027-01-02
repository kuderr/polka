import { rolldown } from 'rolldown'
import { readFileSync as file, writeFileSync as save, existsSync as exists, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(here, '../..')
const output = resolve(process.env.POLKA_DEMO_OUT || join(here, 'Polka-lab.html'))
const cache = join(root, 'build/find-and-resume')
mkdirSync(cache, { recursive: true })
const src = (name) => file(name, 'utf8')
function data(fileName, mime) {
  return 'data:' + mime + ';base64,' + file(fileName).toString('base64')
}
const images = Object.fromEntries(
  ['forest', 'hall', 'morning', 'nodes', 'spheres'].map((k) => [
    k,
    data(join(root, 'public/examples/' + k + '.jpg'), 'image/jpeg'),
  ])
)
images.logo = data(join(root, 'assets/polka.svg'), 'image/svg+xml')
const fonts = ['latin', 'cyrillic']
  .map(
    (kind) =>
      '@font-face{font-family:Inter; font-style:normal;font-weight:100 900;font-display:swap;src:url(' +
      data(
        join(root, 'node_modules/@fontsource-variable/inter/files/inter-' + kind + '-wght-normal.woff2'),
        'font/woff2'
      ) +
      ') format("woff2"); unicode-range:' +
      (kind === 'latin'
        ? 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
        : 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116') +
      '}'
  )
  .join('\n')
const license =
  src(join(root, 'LICENSE')) +
  '\n' +
  ['react', 'react-dom', 'scheduler', 'lucide-react', '@fontsource-variable/inter']
    .map((p) => p + '\n' + src(join(root, 'node_modules', p, 'LICENSE')))
    .join('\n')
const bundle = await rolldown({
  input: join(here, 'src/app.tsx'),
  cwd: here,
  platform: 'browser',
  // The whole file runs in a browser. React server component boundaries have no effect here.
  onLog(level, log, forward) {
    if (log.code === 'MODULE_LEVEL_DIRECTIVE' && log.message.includes('use client')) return
    forward(level, log)
  },
  transform: { jsx: { runtime: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' } },
})
const {
  output: [chunk],
} = await bundle.generate({ format: 'iife', minify: true })
await bundle.close()
const stage = src(join(here, 'frame.html'))
const css = ['base', 'shelf', 'viewer', 'workflows', 'places']
  .map((n) => src(join(here, 'src/' + n + '.css')))
  .join('\n')
// The exported plan may be opened outside a checkout.
const plan = src(join(root, 'docs/NEXT.md')).replace(
  /\]\(([^)]+)\)/g,
  (_, href) => '](' + new URL(href, 'https://github.com/kuderr/polka/blob/v1.5.2/docs/').href + ')'
)
function render(clip, duration = 0) {
  const payload = { images, clip, duration, plan }
  return stage
    .replace('%%STYLE%%', () => fonts + css)
    .replace('%%CONTENT%%', () => JSON.stringify(payload).replaceAll('<', '\\u003c'))
    .replace('%%SCRIPT%%', () => chunk.code.replace(/<\/script/gi, '<\\/script'))
    .replace('%%LICENSE%%', () => license.replaceAll('--', '–'))
    .replace('%%ICON%%', images.logo)
}

// Record the sample from a disposable, offline copy of the preview scene.
// The first pass does not need a video to play in the separate reader scene.
const recording = join(cache, 'pin.mp4')
if (!exists(recording) || process.argv.includes('--record')) {
  execFileSync('ffmpeg', ['-version'])
  const bootstrap = join(cache, 'preview.html')
  save(bootstrap, render(''))
  execFileSync(process.execPath, [join(here, 'checks/film.mjs')], {
    stdio: 'inherit',
    env: { ...process.env, POLKA_DEMO_OUT: bootstrap },
  })
}
const frame = execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-ss',
  '8',
  '-i',
  recording,
  '-an',
  '-frames:v',
  '1',
  '-vf',
  'scale=640:-2',
  '-q:v',
  '3',
  '-f',
  'image2pipe',
  '-vcodec',
  'mjpeg',
  '-',
])
images.poster = 'data:image/jpeg;base64,' + frame.toString('base64')
const duration = Number(
  execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      recording,
    ],
    { encoding: 'utf8' }
  )
)
if (!Number.isFinite(duration) || duration <= 0) throw Error('Missing reference recording duration')
const html = render(data(recording, 'video/mp4'), duration)
save(output, html)
console.log('Offline demo', output, Math.round(Buffer.byteLength(html) / 1024) + ' KiB')
