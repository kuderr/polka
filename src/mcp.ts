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
  json: 'Другой · JSON',
}
export type McpClient = keyof typeof clients
export type Launcher = {
  command: string
  windows: boolean
  readOnly: boolean
  profile?: string
}
export const checkPrompt =
  'Проверь подключение к Polka. Вызови только library_overview и сообщи число активных материалов и уровень доступа. Ничего не меняй.'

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
    hint: 'Добавь запись polka к существующим серверам и перезапусти клиент.',
  })
  const terminal = (text: string, hint: string) => ({
    kind: 'command' as const,
    text,
    target: windows ? 'PowerShell' : 'Терминал',
    hint,
  })
  const quote = (s: string) => {
    if (windows && !/[$`"]/.test(s)) return '"' + s + '"'
    return "'" + s.replaceAll("'", windows ? "''" : "'\\''") + "'"
  }
  const envFlag = profile ? ' --env ' + quote('POLKA_DATA=' + profile) : ''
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
      'Открой «MCP: List Servers» в палитре команд и выбери polka.'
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
          hint: 'Добавь секцию polka, сохрани файл и открой новый чат.',
        }
    }
  }
  switch (client) {
    case 'codex':
      return terminal(
        'codex mcp add polka' + envFlag + ' -- ' + run,
        'Выполни команду один раз и открой новый чат Codex.'
      )
    case 'claude':
      return terminal(
        'claude mcp add --scope user --transport stdio polka' + envFlag + ' -- ' + run,
        'В новом сеансе Claude Code проверь /mcp. Попробуй /polka:today.'
      )
    case 'gemini':
      // Gemini consumes the executable before its "--" argument separator.
      return terminal(
        'gemini mcp add --scope user' + envFlag + ' polka ' + quote(command) + ' -- ' + flags,
        'В доверенной папке проверь подключение через gemini mcp list.'
      )
    case 'copilot':
      return terminal(
        'copilot mcp add' + envFlag + ' polka -- ' + run,
        'Проверь подключение через copilot mcp get polka.'
      )
    case 'opencode':
      return terminal(
        'opencode mcp add polka' + envFlag + ' -- ' + run,
        'Выполни в нужном проекте. Проверь через opencode mcp list.'
      )
  }
}
