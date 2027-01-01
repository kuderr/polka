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
export const accessLevels = ['read', 'read_add', 'read_write', 'full'] as const
export type Launcher = {
  command: string
  windows: boolean
  readOnly: boolean
  access?: (typeof accessLevels)[number]
  profile?: string
}

// Only the desktop bootstrap supplies a launcher and an explicit profile override.
// Neither the local library root nor a sync folder is an override.
export function launcherFor(
  { launcher, profile }: { launcher?: string; profile?: string },
  browserWindows: boolean
): Launcher {
  if (!launcher) return { command: 'polka-server', windows: browserWindows, readOnly: false }
  return {
    command: launcher,
    windows: /^[a-z]:|^\\\\/i.test(launcher),
    readOnly: false,
    ...(profile && { profile }),
  }
}

export const checkPrompt = () =>
  tr('Для проверки вызови только library_overview и сообщи число активных материалов. Библиотеку не меняй.')

export function clientName(id: string | null): McpClient {
  return id && Object.hasOwn(clients, id) ? (id as McpClient) : 'codex'
}
export function connectionFor(client: McpClient, { command, windows, readOnly, access, profile }: Launcher) {
  const args = ['--mcp']
  if (readOnly) args.push('--read-only')
  else if (access !== undefined) {
    if (!accessLevels.includes(access)) throw new Error('Invalid MCP access')
    args.push('--access', access)
  }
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
    target: tr('Терминал'),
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
    // PowerShell 5 splits code.cmd JSON at spaces. Keep it a single argument,
    // escaping spaces in JSON and doubling trailing slashes before a quoted boundary.
    const raw = JSON.stringify({ name: 'polka', ...stdio })
    return terminal(
      'code --add-mcp ' + quote(windows ? raw.replaceAll(' ', '\\u0020').replace(/(\\*)"/g, '$1$1\\"') : raw),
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
  const instructions = [
    tr('Подключи Polka к {client} через MCP (stdio).', {
      client: id === 'json' ? tr('моему агенту') : clients[id],
    }),
    launcher.command === 'polka-server'
      ? tr(
          'На компьютере с библиотекой найди Polka и подставь её вместо polka-server. Если не уверен в выборе, ничего не меняй.'
        )
      : '',
    tr(
      'Остальные подключения не меняй. Если запись polka совпадает, используй её. Если отличается, спроси меня перед заменой.'
    ),
    item.kind === 'command' ? '' : item.target,
  ]
    .filter(Boolean)
    .join('\n')
  return [instructions, item.text, checkPrompt()].join('\n\n')
}
