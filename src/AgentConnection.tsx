import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Select } from 'radix-ui'
import { Check, ChevronDown, Copy, FileCode2, MessageSquareText, Terminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from './i18n'
import { offerContext } from './ContextActions'
import { copyOrSelect } from './ManualCopy'
import { clientName, clients, connectionFor, launcherFor, setupPrompt, type McpClient } from './mcp'
import { AgentIcon } from './AgentIcon'
import type { Store } from './useLibrary'

const preference = 'polka.mcp.client'

function AgentPicker({ selected, choose }: { selected: McpClient; choose: (v: McpClient) => void }) {
  return (
    <Select.Root value={selected} onValueChange={(id) => choose(clientName(id))}>
      <Select.Trigger
        className="agent-picker"
        aria-label={tr('Подключить агента') + ' · ' + clients[selected]}
      >
        <AgentIcon id={selected} />
        <Select.Value />
        <Select.Icon asChild>
          <ChevronDown />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="agent-options"
          position="popper"
          sideOffset={6}
          align="end"
          collisionPadding={10}
        >
          <Select.Viewport>
            {(Object.keys(clients) as McpClient[]).map((id) => (
              <Select.Item value={id} key={id} className="agent-option">
                <AgentIcon id={id} />
                <Select.ItemText>{clients[id]}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

function Snippet({
  title,
  icon,
  text,
  label,
  prompt = false,
}: {
  title: string
  icon: ReactNode
  text: string
  label: string
  prompt?: boolean
}) {
  const [copied, mark] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function give() {
    if (!(await copyOrSelect(text))) return
    clearTimeout(timer.current)
    mark(true)
    timer.current = setTimeout(() => mark(false), 1600)
  }
  return (
    <div
      className="client-snippet"
      onContextMenu={(e) => offerContext(e, [{ name: label, icon: <Copy />, on: () => void give() }])}
    >
      <div className="client-target">
        {icon}
        <span>{title}</span>
        <button
          type="button"
          className="snippet-copy"
          aria-label={label}
          title={copied ? tr('Скопировано') : label}
          onClick={give}
        >
          {copied ? <Check className="copy-done" /> : <Copy />}
        </button>
        <span className="sr-only" aria-live="polite">
          {copied && tr('Скопировано')}
        </span>
      </div>
      <code className={prompt ? 'prompt-code' : 'connection-code'} tabIndex={0} dir="ltr">
        {text}
      </code>
    </div>
  )
}

export function AgentConnection({ s, compact }: { s: Store; compact: boolean }) {
  const [selected, choose] = useState(() => clientName(localStorage.getItem(preference)))
  const options = launcherFor(s.api.conn, /Win/.test(navigator.platform))
  const current = connectionFor(selected, options)
  const cli = current.kind === 'command'
  const commandTitle = s.api.conn.launcher ? tr('Команда подключения') : tr('Пример команды')
  const label = cli
    ? tr('Скопировать команду')
    : current.kind === 'json'
      ? tr('Скопировать JSON')
      : tr('Скопировать TOML')
  const prompt = setupPrompt(selected, options)
  const mode = s.lib.agentMode
  return (
    <section className="agent-connect">
      <div className="agent-heading">
        {!compact && <h2>{tr('Агенты · MCP')}</h2>}
        <AgentPicker
          selected={selected}
          choose={(id) => {
            choose(id)
            localStorage.setItem(preference, id)
          }}
        />
      </div>
      {/* A previous installation may explicitly restrict access. Never silently
          change its library-wide permissions just by viewing or copying text. */}
      {mode === undefined ? (
        <p className="muted">{tr('Для подключения MCP обнови сервер Polka до версии 1.1.')}</p>
      ) : (
        mode !== 2 && (
          <div className="legacy-access">
            <span>{tr('Доступ агентов ограничен в этой библиотеке.')}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void s.run(() => s.rpc('agentAccess', { id: 2 }))}
            >
              {tr('Разрешить чтение и добавление')}
            </Button>
          </div>
        )
      )}
      <Snippet
        key={current.text}
        title={cli ? commandTitle : current.target}
        icon={cli ? <Terminal /> : <FileCode2 />}
        text={current.text}
        label={label}
      />
      <p className="muted agent-hint">
        {s.api.conn.launcher
          ? current.hint
          : tr(
              'Отправь промпт ниже агенту на компьютере с библиотекой. Там же можно скопировать готовые настройки из приложения Polka.'
            )}
      </p>
      <Snippet
        key={prompt}
        title={tr('Промпт для агента')}
        icon={<MessageSquareText />}
        text={prompt}
        label={tr('Скопировать промпт')}
        prompt
      />
    </section>
  )
}
