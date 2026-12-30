import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { picturePath } from './site-languages.mjs'

// The three plots use independent vertical scales. Within each one all three
// sizes share a zero baseline and the same maximum. Never re-scale on input.
const results = JSON.parse(await readFile(new URL('../site/measurements.json', import.meta.url), 'utf8'))
const sizes = [10000, 50000, 100000]
const metrics = ['openToFirstCardMs', 'searchEndToEndMs', 'newNoteEndToEndMs']
assert.equal(results.runs.length, sizes.length * 5)
const timings = metrics.map((metric) =>
  sizes.map((count) => {
    const values = results.runs.filter((run) => run.items === count).map((run) => run[metric])
    assert.equal(values.length, 5)
    assert(values.every((value) => typeof value === 'number' && Number.isFinite(value) && value > 0))
    return values.sort((a, b) => a - b)[2]
  })
)

const inline = (s) =>
  s.replace(
    /Polka(?:-Setup)?\.exe|Polka\.app|manifest\.json|(?:chrome|edge):\/\/extensions|sudo apt install \.\/Polka-linux-amd64\.deb/g,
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

function storage({ storage: s }, icon) {
  const device = (num, kind, shape) => `<div class="sync-point ${kind}">
      <div class="sync-art" aria-hidden="true">${shape}</div>
      <span>${s.paths[num]}</span>
    </div>`
  const screen = `<div class="display"><i></i><i></i><i></i></div>`
  const folder = `<div class="archive">${icon('shelf', 31)}</div>`
  return `<section class="storage wrap" id="storage" aria-labelledby="storage-title">
    <div class="storage-intro">
      <h2 id="storage-title">${s.title}</h2>
      <p>${s.lead}</p>
      ${context('sync', s.how, steps(s.steps) + `<p>${s.safety}</p>`, icon)}
      ${context('move', s.zip, `<p>${s.zipInfo}</p>`, icon)}
    </div>
    <div class="storage-demo">
      ${chooser('where', s.modes, s.nav, 1)}
      <div class="sync-flow">
        ${device(0, 'computer', screen)}
        <i class="wire" aria-hidden="true"></i>
        ${device(1, 'directory', folder)}
        <i class="wire remote" aria-hidden="true"></i>
        ${device(2, 'laptop remote', screen)}
      </div>
      <div class="route-description" aria-live="polite">
        <p>${s.local}</p><p>${s.cloud}</p>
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
  const seconds = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const time = (ms) => duration.format(ms)
  const stat = (label, i) => {
    const row = timings[i]
    const max = Math.max(...row)
    return `<article class="timing">
      <h3>${icon(['screen', 'find', 'note'][i], 21)}${label}</h3>
      <div class="reading">${row.map((ms, k) => `<span data-series="${k}">${i === 0 ? seconds.format(ms / 1000) : time(ms)} <small>${i === 0 ? s.second : s.ms}</small></span>`).join('')}</div>
      <div class="bars" aria-hidden="true">${row
        .map(
          (ms, k) =>
            `<label for="size-${k}" data-series="${k}" title="${groups[k]} · ${time(ms)} ${s.ms}"><i style="height:${((ms / max) * 100).toFixed(2)}%"></i><span>${groups[k]}</span></label>`
        )
        .join('')}</div>
    </article>`
  }
  const method = `<p>${s.notes[0]}</p>
    <p>${s.notes[1]} ${s.scale}</p>
    <p class="machine">Polka ${results.polka} · ${results.cpu} · ${results.memoryGiB} GiB · Chromium ${results.chromium} · ${results.viewport.join(' × ')}</p>
    <div class="test-links">
      <a class="text-link" href="${repo}/blob/main/tests/benchmark.mjs">${s.test} ${icon('arrow', 16)}</a>
      <a class="text-link" href="measurements.json" download="Polka-${results.polka}-measurements.json">JSON ${icon('download', 16)}</a>
    </div>`
  return `<section id="speed" class="speed wrap" aria-labelledby="speed-title">
    <div class="speed-heading">
      <div><h2 id="speed-title">${s.title}</h2><p>${s.lead}</p></div>
      ${chooser('size', groups, s.label, 2)}
    </div>
    <div class="bench-grid" aria-live="polite" aria-atomic="true">${s.metrics.map(stat).join('\n    ')}</div>
    ${context('method', s.method, method, icon)}
  </section>`
}

function guide({ guide: g }, download, icon) {
  const systems = ['Windows', 'macOS', 'Linux · Debian 12']
  const platforms = g.install.map((s, i) => `<dt>${systems[i]}</dt><dd>${inline(s)}</dd>`).join('\n')
  return `<section id="guide" class="guide wrap" aria-labelledby="guide-title">
    <h2 id="guide-title">${g.title}</h2>
    <div class="instructions">
       ${context('install', download.install, `<dl>${platforms}</dl>`, icon)}
       ${context('begin', g.start, `<p>${g.begin}</p>`, icon)}
       ${context('clipper', g.extension, steps(g.steps), icon)}
       ${context('web', g.server, `<p>${g.web}</p>`, icon)}
    </div>
  </section>`
}

export function copyButton(icon, agents, label = agents.copy) {
  return `<button type="button" class="copy" data-copied="${agents.copied}" data-selected="${agents.selected}">${icon('copy', 18)}${icon('check', 18)}<span aria-live="polite">${label}</span></button>`
}

function mcp(s, agents, icon, homepage) {
  const windows = (args) =>
    String.raw`& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing ${homepage}install.ps1 -OutFile $p -ErrorAction Stop; & $p${args} } finally { [IO.File]::Delete($p) } }`
  const unix = `curl -qfsSL --proto '=https' --proto-redir '=https' ${homepage}install.sh | sh`
  // Keep the flag and its hyphens on one line without changing the copied characters.
  const shell = (text) =>
    text.replaceAll('&', '&amp;').replace(/Invoke-WebRequest|-[A-Za-z-]+/g, '<span>$&</span>')
  const command = (system, script, plain, codex) => `<div class="install-command">
      <h3>${system}</h3>
      ${copyButton(icon, agents, s.copy + ' · ' + system)}
      <code>${shell(plain)}</code>
      <code hidden>${shell(codex)}</code>
      <a class="text-link" href="${script}">${script} ${icon('arrow', 15)}</a>
    </div>`
  const body = `<p>${s.lead}</p>
    <label hidden><input type="checkbox" autocomplete="off">${s.codex}</label>
    <div class="install-commands">
      ${command('Windows x64 · PowerShell', 'install.ps1', windows(''), windows(' -Client codex'))}
      ${command('macOS · Linux x64', 'install.sh', unix, unix + ' -s -- --client codex')}
    </div>
    <p>${s.first.replace(/(?:Ctrl|Strg)\+C/, '<code>$&</code>')}</p>
    <p>${s.manual.replace('--mcp', '<code>--mcp</code>')}</p>`
  return context('mcp', s.title, body, icon)
}

export function panels(lang, data, copy, icon, repo, homepage) {
  const screen = `<a class="text-link" data-screen href="${picturePath(lang, 'preferences')}">${icon('expand', 15)} ${copy.agents.screen}</a>`
  return {
    storage: storage(data, icon),
    speed: speed(data, lang, icon, repo),
    connect: context('connect', copy.agents.docs, steps(data.connect) + screen, icon),
    mcp: mcp(data.mcp, copy.agents, icon, homepage),
    guide: guide(data, copy.downloads, icon),
  }
}
