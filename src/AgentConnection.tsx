import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Select } from 'radix-ui'
import { Check, ChevronDown, Copy, FileCode2, MessageSquareText, Terminal } from 'lucide-react'
import { tr } from './i18n'
import { offerContext } from './ContextActions'
import { copyOrSelect } from './ManualCopy'
import {
  accessLevels,
  clientName,
  clients,
  connectionFor,
  launcherFor,
  setupPrompt,
  type McpClient,
} from './mcp'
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

function AccessPicker({
  label,
  value,
  levels,
  minimum,
  maximum,
  disabled,
  choose,
}: {
  label: string
  value: number
  levels: string[]
  minimum: number
  maximum: number
  disabled: boolean
  choose: (value: number) => void
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium">
      {label}
      <span className="relative min-w-0">
        <select
          className="min-h-[38px] w-full min-w-0 appearance-none rounded-[10px] border bg-background py-2 pr-7 pl-2.5 text-[13px] text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 max-[681px]:min-h-[42px]"
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={(event) => choose(Number(event.currentTarget.value))}
        >
          {levels.slice(minimum, maximum + 1).map((text, index) => (
            <option value={index + minimum} key={index}>
              {text}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-[15px] -translate-y-1/2 text-muted-foreground" />
      </span>
    </label>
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
  const [cap, setCap] = useState(2)
  const [saving, setSaving] = useState(false)
  const mode = s.lib.agentMode
  const maximum = s.lib.agentModeMax === 4 ? 4 : 2
  const levels = [
    tr('Выключено'),
    tr('Только чтение'),
    tr('Чтение и добавление'),
    tr('Чтение и правки'),
    tr('Полный доступ'),
  ]
  const limit = Math.max(1, Math.min(mode ?? 2, maximum))
  const clientLevel = Math.min(cap, limit)
  const options = launcherFor(s.api.conn, /Win/.test(navigator.platform))
  // Old installations understand --read-only. Keep --mcp additive by
  // default, including when the owner grants a higher library-wide ceiling.
  if (clientLevel === 1 && maximum < 4) options.readOnly = true
  else if (clientLevel !== 2) options.access = accessLevels[clientLevel - 1]
  const current = connectionFor(selected, options)
  const cli = current.kind === 'command'
  const commandTitle = s.api.conn.launcher ? tr('Команда подключения') : tr('Пример команды')
  const label = cli
    ? tr('Скопировать команду')
    : current.kind === 'json'
      ? tr('Скопировать JSON')
      : tr('Скопировать TOML')
  const prompt = setupPrompt(selected, options)
  async function changeAccess(id: number) {
    setSaving(true)
    try {
      await s.run(
        () => s.rpc('agentAccess', { id }),
        () => setCap((level) => Math.min(level, 2))
      )
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="agent-connect">
      <div className="agent-heading">
        {!compact && <h2>{tr('Агенты · MCP')}</h2>}
        <AgentPicker
          selected={selected}
          choose={(id) => {
            choose(id)
            setCap(2)
            localStorage.setItem(preference, id)
          }}
        />
      </div>
      {/* A previous installation may explicitly restrict access. Never silently
          change its library-wide permissions just by viewing or copying text. */}
      {mode === undefined ? (
        <p className="muted">{tr('Для подключения MCP обнови сервер Polka до версии 1.1.')}</p>
      ) : (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-3 min-[450px]:grid-cols-2">
            <AccessPicker
              label={tr('Доступ к библиотеке')}
              value={mode}
              levels={levels}
              minimum={0}
              maximum={maximum}
              disabled={saving}
              choose={(id) => void changeAccess(id)}
            />
            <AccessPicker
              label={tr('Права подключения')}
              value={clientLevel}
              levels={levels}
              minimum={1}
              maximum={limit}
              disabled={saving || !mode}
              choose={setCap}
            />
          </div>
          <p className="muted agent-hint" aria-live="polite">
            {mode === 0
              ? tr('Доступ к библиотеке отключён для всех подключений.')
              : tr(
                  'Доступ к библиотеке меняется сразу для всех агентов. Права подключения меняют только команду ниже.'
                )}
            {mode === 4 &&
              ' ' +
                tr(
                  'Полный доступ включает корзину, объединение тегов и восстановление версий. Очистка корзины недоступна.'
                )}
          </p>
        </>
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
