import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { picturePath } from './site-languages.mjs'

// The three plots use independent vertical scales. Within each one all three
// sizes share a zero baseline and the same maximum. Never re-scale on input.
const results = JSON.parse(await readFile(new URL('../site/measurements.json', import.meta.url), 'utf8'))
const sizes = [10000, 50000, 100000]
assert.equal(results.previews, true)
assert.equal(results.reducedMotion, false)
assert.equal(results.runs.length, sizes.length * 5)
const added = results.runs[0].archiveItems - results.runs[0].items
assert(Number.isSafeInteger(added) && added > 0)
const samples = sizes.map((count) => {
  const runs = results.runs.filter((run) => run.items === count)
  assert.equal(runs.length, 5)
  assert(runs.every((run) => run.archiveItems === count + added))
  assert(runs.every((run) => run.covers > 0 && run.mediaBytes > 0 && run.settledMs >= run.visibleCoversMs))
  return runs
})
function median(runs, metric) {
  const values = runs.map((run) => run[metric])
  assert(
    values.every((value) => Number.isFinite(value) && value > 0),
    metric
  )
  return values.sort((a, b) => a - b)[2]
}
const timings = ['visibleCoversMs', 'firstQueryEndToEndMs', 'newNoteEndToEndMs'].map((metric) =>
  samples.map((runs) => median(runs, metric))
)
const { scroll } = results
assert.equal(scroll.runs.length, 5)
assert.equal(scroll.durationMs, 4000)
assert.equal(scroll.deviceScaleFactor, results.deviceScaleFactor)
const footprints = scroll.runs.map((run) => run.scrolled)

const inline = (s) =>
  s.replace(
    /access\.key|Polka(?:-Setup)?\.exe|Polka\.app|manifest\.json|(?:chrome|edge):\/\/extensions|sudo apt install \.\/Polka-linux-amd64\.deb/g,
    '<code>$&</code>'
  )
const steps = (list) => `<ol>${list.map((s) => `<li>${inline(s)}</li>`).join('')}</ol>`
const context = (id, name, body, icon) => `<details class="explain" id="${id}">
    <summary>${name}${icon('chevron', 16)}</summary>
    <div>${body}</div>
  </details>`

// Native radios keep form semantics and keyboard behavior even without site.js.
function chooser(name, labels, legend, active) {
  return `<fieldset class="switcher">
    <legend>${legend}</legend>
    ${labels.map((label, i) => `<label><input id="${name}-${i}" type="radio" aria-label="${label}" name="${name}" value="${i}"${i === active ? ' checked' : ''}><span>${label}</span></label>`).join('\n    ')}
  </fieldset>`
}

function storage({ storage: s }, icon, lang, pages) {
  const tutorial = `<a class="text-link" href="server-${lang.toLowerCase()}.html#server">${pages.server} ${icon('arrow', 14)}</a>`
  const device = (num, kind, shape) => `<div class="sync-point ${kind}">
      <div class="sync-art" aria-hidden="true">${shape}</div>
      <span>${s.paths[num]}</span>
    </div>`
  const screen = `<div class="display"><i></i><i></i><i></i></div>`
  const folder = `<div class="archive">${icon('shelf', 31)}</div>`
  const server = `<div class="server-stack"><i>${icon('shelf', 16)}</i><i></i><i></i></div>`
  return `<section class="storage wrap" id="storage" aria-labelledby="storage-title">
    <div class="storage-intro">
      <h2 id="storage-title">${s.title}</h2>
      <p>${s.lead}</p>
      ${context('sync', s.how, steps(s.steps) + `<p>${s.safety}</p>`, icon)}
      ${context('move', s.zip, `<p>${s.zipInfo}</p>`, icon)}
      ${context('hosting', s.host, `<p>${inline(s.access)}</p>${tutorial}`, icon)}
    </div>
    <div class="storage-demo">
      ${chooser('where', s.modes, s.nav, 1)}
      <div class="sync-flow">
        ${device(0, 'computer', screen)}
        <i class="wire" aria-hidden="true"></i>
        ${device(1, 'directory', folder)}
        ${device(3, 'hosted', server)}
        <i class="wire remote" aria-hidden="true"></i>
        ${device(2, 'laptop remote', screen)}
      </div>
      <div class="route-description" aria-live="polite">
        <p>${s.local}</p><p>${s.cloud}</p>
        <div class="server-caption"><p>${s.remote}</p>${tutorial}</div>
      </div>
    </div>
  </section>`
}

function speed({ speed: s }, lang, icon, repo) {
  const count = new Intl.NumberFormat(lang, { useGrouping: 'always' })
  const duration = new Intl.NumberFormat(lang, {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
    useGrouping: 'always',
  })
  const groups = sizes.map((n) => count.format(n))
  const time = (ms) => `${duration.format(ms)} ${s.ms}`
  const memory = s.memory
    .replace('{cards}', count.format(scroll.items))
    .replace(
      '{images}',
      new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(
        median(scroll.runs, 'mediaBytes') / 1e6
      )
    )
    .replace('{server}', count.format(Math.round(median(footprints, 'serverMiB'))))
    .replace('{renderer}', count.format(Math.round(median(footprints, 'rendererMiB'))))
    .replace('{gpu}', count.format(Math.round(median(footprints, 'gpuMiB'))))
  const stat = (label, i) => {
    const row = timings[i]
    const max = Math.max(...row)
    return `<article class="timing">
      <h3>${icon(['screen', 'find', 'note'][i], 21)}${label}</h3>
      <div class="reading">${row.map((ms, k) => `<span data-series="${k}">${duration.format(ms)} <small>${s.ms}</small></span>`).join('')}</div>
      <div class="bars" aria-hidden="true">${row
        .map(
          (ms, k) =>
            `<label for="size-${k}" data-series="${k}" title="${groups[k]} · ${time(ms)}"><i style="height:${((ms / max) * 100).toFixed(2)}%"></i><span>${groups[k]}</span></label>`
        )
        .join('')}</div>
    </article>`
  }
  const table = (key, caption, columns, metrics, format = time) => `<table data-count="${key}">
      <caption>${caption}</caption>
      <thead><tr>${columns.map((label) => `<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${samples
        .map(
          (runs) => `<tr>
        <th scope="row">${count.format(runs[0][key])}</th>
        ${metrics.map((metric) => `<td>${format(median(runs, metric))}</td>`).join('')}
      </tr>`
        )
        .join('')}</tbody>
    </table>`
  const method = `<p>${s.notes[0]}</p>
    <p>${s.notes[1]} ${s.scale}</p>
    ${table('items', s.detail + '\u00a0·\u00a0' + s.ms, s.detailColumns, ['openToFirstCardMs', 'settledMs', 'repeatSearchEndToEndMs'], duration.format)}
    <p class="footprint">${memory}</p>
    ${table('archiveItems', s.archive.replace('{added}', count.format(added)), s.columns, ['backupMs', 'restoreMs'])}
    <p class="machine">Polka ${results.polka} · ${results.os} · ${results.cpu} · ${results.memoryGiB} GiB · Chromium ${results.chromium} · ${results.viewport.join(' × ')} · ${results.deviceScaleFactor}×</p>
    <div class="test-links">
      <a class="text-link" href="${repo}/blob/v${results.polka}/tests/benchmark.mjs">${s.test} ${icon('arrow', 16)}</a>
      <a class="text-link" href="measurements.json" download="Polka-${results.polka}-measurements.json">JSON ${icon('download', 16)}</a>
    </div>`
  return `<section id="speed" class="speed wrap" aria-labelledby="speed-title">
    <div class="speed-heading">
      <div><h2 id="speed-title">${s.title}</h2><p>${s.lead.replace('{version}', results.polka).replace('{cpu}', results.cpu)}</p></div>
      ${chooser('size', groups, s.label, 2)}
    </div>
    <div class="bench-grid" aria-live="polite" aria-atomic="true">${s.metrics.map(stat).join('\n    ')}</div>
    ${context('method', s.method, method, icon)}
  </section>`
}

function guide({ guide: g }, { downloads: download, pages }, lang, icon) {
  const systems = ['Windows', 'macOS', 'Linux · Debian 12']
  const platforms = g.install.map((s, i) => `<dt>${systems[i]}</dt><dd>${inline(s)}</dd>`).join('\n')
  return `<section id="guide" class="guide wrap" aria-labelledby="guide-title">
    <h2 id="guide-title">${g.title}</h2>
    <div class="instructions">
       ${context('install', download.install, `<dl>${platforms}</dl>`, icon)}
       ${context('begin', g.start, `<p>${g.begin}</p>`, icon)}
       ${context('clipper', g.extension, steps(g.steps), icon)}
       ${context('web', g.server, `<p>${inline(g.web)}</p><a class="text-link" href="server-${lang.toLowerCase()}.html">${pages.server} ${icon('arrow', 14)}</a>`, icon)}
    </div>
  </section>`
}

export function copyButton(icon, agents, label = agents.copy) {
  return `<button type="button" class="copy" data-copied="${agents.copied}" data-selected="${agents.selected}">${icon('copy', 18)}${icon('check', 18)}<span aria-live="polite">${label}</span></button>`
}

export function panels(lang, data, copy, icon, repo) {
  const screen = `<a class="text-link" data-screen href="${picturePath(lang, 'preferences')}">${icon('expand', 15)} ${copy.agents.screen}</a>`
  return {
    storage: storage(data, icon, lang, copy.pages),
    speed: speed(data, lang, icon, repo),
    connect: context('connect', copy.agents.docs, steps(data.connect) + screen, icon),
    guide: guide(data, copy, lang, icon),
  }
}
