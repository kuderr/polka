import { readFile } from 'node:fs/promises'
import { locales } from './site-languages.mjs'
import { copyButton } from './site-panels.mjs'

// Use the headings shown in the localized application screenshots.
const titles = {}
await Promise.all(
  locales.map(async (lang) => {
    const text =
      lang === 'ru'
        ? {}
        : JSON.parse(await readFile(new URL(`../src/locales/${lang}.json`, import.meta.url), 'utf8'))
    titles[lang] = {
      login: text['Открыть библиотеку'] ?? 'Открыть библиотеку',
      connect: text['Подключиться к другой библиотеке'] ?? 'Подключиться к другой библиотеке',
    }
  })
)

const installer = 'curl -fsSL https://kuderr.github.io/polka/install.sh | sh -s --'
const commands = {
  server: [
    ['install', `${installer} --service`],
    ['key', '${XDG_DATA_HOME:-$HOME/.local/share}/Polka/Library/access.key'],
  ],
  service: [
    ['check', 'systemctl --user status polka-server.service'],
    ['stop', 'systemctl --user stop polka-server.service'],
    ['start', 'systemctl --user start polka-server.service'],
    ['linger', 'loginctl enable-linger "$(id -un)"'],
    ['remove', `${installer} --remove-service`],
  ],
  remote: [
    ['tunnel', 'ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:37842:127.0.0.1:37841 user@host'],
    ['address', 'http://127.0.0.1:37842/'],
  ],
}

const manuals = {
  linger: ['loginctl', 'https://manpages.debian.org/bookworm/systemd/loginctl.1.en.html'],
  tunnel: ['ssh', 'https://man.openbsd.org/ssh#L'],
}

export function serverVisual(id, lang, labels, icon, shot) {
  if (id === 'login') return shot(lang, 'login', titles[lang].login, icon)
  if (!Object.hasOwn(commands, id)) return ''

  const button = copyButton(icon, { copy: labels.copy, copied: labels.copied, selected: labels.retry })
  const rows = commands[id].map(([key, command]) => {
    const manual = manuals[key]
    const link = manual ? `<a href="${manual[1]}">${manual[0]}(1) ${icon('arrow', 13)}</a>` : ''
    return `<div class="server-command">
      <dt id="command-${key}">${labels[key]}${link}</dt>
      <dd><code dir="ltr">${command.replaceAll('/', '/<wbr>')}</code>${button}</dd>
    </div>`
  })
  const screen = id === 'remote' ? shot(lang, 'connect', titles[lang].connect, icon) : ''
  return `<dl class="server-commands">${rows.join('\n')}</dl>${screen}`
}
