import { tr } from './i18n.ts'
// Produce text for the user to copy. Never run the commands or include an
// application connection object, URL or bearer key in another client's config.
export const clients = {
  codex: 'Codex',
  claude: 'Claude Code',
  vscode: 'VS Code',
  cursor: 'Cursor',
  desktop: 'Claude Desktop',
  gemini: 'Gemini CLI',
  copilot: 'Copilot CLI',
  opencode: 'OpenCode',
  json: 'JSON',
}
export type McpClient = keyof typeof clients
export type Launcher = {
  command: string
  windows: boolean
  readOnly: boolean
  profile?: string
}
export const checkPrompt = () =>
  tr(
    'Проверь подключение к Polka. Вызови только library_overview и сообщи число активных материалов и уровень доступа. Ничего не меняй.'
  )

export function clientName(id: string | null): McpClient {
  return id && Object.hasOwn(clients, id) ? (id as McpClient) : 'codex'
}
export function connectionFor(client: McpClient, { command, windows, readOnly, profile }: Launcher) {
  const args = ['--mcp', ...(readOnly ? ['--read-only'] : [])]
  const env = profile ? { POLKA_DATA: profile } : undefined
  const server = { command, args, ...(env && { env }) }
  const value = { mcpServers: { polka: server } }
  const snippet = (data: object, target: string) => ({
    kind: 'json' as const,
    text: JSON.stringify(data, null, 2),
    target,
    hint: tr('Добавь запись polka к существующим серверам и перезапусти клиент.'),
  })
  const terminal = (text: string, hint: string) => ({
    kind: 'command' as const,
    text,
    target: windows ? 'PowerShell' : tr('Терминал'),
    hint,
  })
  const quote = (s: string) => {
    if (windows && !/[$`"]/.test(s)) return '"' + s + '"'
    return "'" + s.replaceAll("'", windows ? "''" : "'\\''") + "'"
  }
  const envFlag = profile ? ' --env ' + quote('POLKA_DATA=' + profile) : ''
  // PowerShell consumes a bare -- when an npm client resolves to a .ps1
  // wrapper. Quoting it passes the separator to both scripts and native tools.
  const separator = windows ? " '--' " : ' -- '
  const flags = args.join(' ')
  const run = quote(command) + ' ' + flags

  // Keep config data out of batch-file expansion in npm and VS Code shims.
  const plain = [command, profile ?? ''].every(
    (path) => !/[\u0000-\u001f\u007f]/.test(path) && !(windows && /[%!^&|<>"]/.test(path))
  )
  if (client === 'desktop') return snippet(value, 'Claude Desktop · claude_desktop_config.json')
  if (client === 'cursor') return snippet(value, '~/.cursor/mcp.json')
  if (client === 'json') return snippet(value, 'JSON · mcpServers')
  if (client === 'vscode') {
    const stdio = { type: 'stdio', ...server }
    if (!plain) return snippet({ servers: { polka: stdio } }, 'VS Code · MCP: Open User Configuration')
    // code.cmd strips literal quotes in PowerShell, unlike the POSIX launcher.
    const raw = JSON.stringify({ name: 'polka', ...stdio })
    return terminal(
      'code --add-mcp ' + quote(windows ? raw.replaceAll('"', '\\"') : raw),
      tr('Открой «MCP: List Servers» в палитре команд и выбери polka.')
    )
  }
  if (!plain) {
    switch (client) {
      case 'claude':
        return snippet(value, 'Claude Code · .mcp.json')
      case 'gemini':
        return snippet(value, '~/.gemini/settings.json')
      case 'copilot':
        return snippet(
          { mcpServers: { polka: { type: 'local', ...server, tools: ['*'] } } },
          '~/.copilot/mcp-config.json'
        )
      case 'opencode':
        return snippet(
          {
            mcp: {
              servers: {
                polka: { type: 'local', command: [command, ...args], ...(env && { environment: env }) },
              },
            },
          },
          'OpenCode v2 · opencode.json'
        )
      case 'codex':
        return {
          kind: 'toml' as const,
          target: '~/.codex/config.toml',
          text:
            '[mcp_servers.polka]\ncommand = ' +
            JSON.stringify(command) +
            '\nargs = ' +
            JSON.stringify(args) +
            (profile ? '\n[mcp_servers.polka.env]\nPOLKA_DATA = ' + JSON.stringify(profile) : ''),
          hint: tr('Добавь секцию polka, сохрани файл и открой новый чат.'),
        }
    }
  }
  switch (client) {
    case 'codex':
      return terminal(
        'codex mcp add polka' + envFlag + separator + run,
        tr('Выполни команду один раз и открой новый чат Codex.')
      )
    case 'claude':
      return terminal(
        'claude mcp add --scope user --transport stdio polka' + envFlag + separator + run,
        tr('В новом сеансе Claude Code проверь /mcp. Попробуй /polka:today.')
      )
    case 'gemini':
      // Gemini consumes the executable before its "--" argument separator.
      return terminal(
        'gemini mcp add --scope user' + envFlag + ' polka ' + quote(command) + separator + flags,
        tr('В доверенной папке проверь подключение через gemini mcp list.')
      )
    case 'copilot':
      return terminal(
        'copilot mcp add' + envFlag + ' polka' + separator + run,
        tr('Проверь подключение через copilot mcp get polka.')
      )
    case 'opencode':
      return terminal(
        'opencode mcp add polka' + envFlag + separator + run,
        tr('Выполни в нужном проекте. Проверь через opencode mcp list.')
      )
  }
}

// Include only the stdio recipe. No network credentials, bearer tokens or library contents.
export function setupPrompt(id: McpClient, launcher: Launcher) {
  const item = connectionFor(id, launcher)
  const target = id === 'json' ? 'MCP' : clients[id]
  const instructions = [
    tr('Подключи локальный MCP-сервер Polka по stdio.') + ' ' + target + ' · ' + item.target,
    tr(
      'Сохрани остальные серверы. Если polka уже подключена иначе, сначала уточни, что заменить. Не меняй права библиотеки и не запрашивай ключи.'
    ),
    launcher.command === 'polka-server'
      ? tr(
          'Найди установленную Polka на компьютере с библиотекой. Если путь или профиль неизвестен, спроси меня.'
        )
      : '',
    item.kind === 'command'
      ? tr('Проверь путь и выполни команду один раз.')
      : tr('Объедини эту запись с текущей конфигурацией.'),
  ]
    .filter(Boolean)
    .join('\n')
  return [instructions, item.text, checkPrompt()].join('\n\n')
}
