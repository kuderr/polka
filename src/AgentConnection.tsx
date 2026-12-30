import { tr } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, MessageSquareText, Terminal, FileCode2, ClipboardCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { copyOrSelect } from './ManualCopy'
import { checkPrompt, clientName, clients, connectionFor, setupPrompt, type McpClient } from './mcp'
import type { Store } from './useLibrary'

const preference = 'polka.mcp.client'

export function AgentConnection({ s }: { s: Store }) {
  const { launcher, profile } = s.api.conn
  const [selected, choose] = useState(() => clientName(localStorage.getItem(preference)))
  const [limited, limit] = useState(() => localStorage.getItem(preference + '.read') === '1')
  const [copied, mark] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const options = {
    command: launcher || 'polka-server',
    windows: launcher ? /^[a-z]:|^\\\\/i.test(launcher) : /Win/.test(navigator.platform),
    profile: launcher ? profile : undefined,
    readOnly: limited,
  }
  const current = connectionFor(selected, options)
  const cli = current.kind === 'command'
  const codeLabel = cli
    ? tr('Скопировать команду')
    : current.kind === 'json'
      ? tr('Скопировать JSON')
      : tr('Скопировать TOML')
  const prompt = setupPrompt(selected, options)
  const test = checkPrompt()
  const give = async (value: string) => {
    if (!(await copyOrSelect(value))) return
    clearTimeout(timer.current)
    mark(value)
    timer.current = setTimeout(() => mark(''), 1700)
  }
  const success = tr('Скопировано')
  return (
    <section className="agent-connect">
      <div className="client-choices" role="group" aria-label={tr('Подключить агента')}>
        {(Object.keys(clients) as McpClient[]).map((id) => (
          <button
            type="button"
            key={id}
            aria-pressed={selected === id}
            onClick={() => {
              choose(id)
              mark('')
              localStorage.setItem(preference, id)
            }}
          >
            {clients[id]}
          </button>
        ))}
      </div>
      <div className="client-snippet">
        <div className="client-target">
          {cli ? <Terminal /> : <FileCode2 />}
          <span>{current.target}</span>
        </div>
        <code key={selected} className="connection-code" tabIndex={0} dir="ltr">
          {current.text}
        </code>
      </div>
      <div className="client-actions">
        <Button size="sm" aria-label={codeLabel} onClick={() => give(current.text)}>
          {copied === current.text ? <Check /> : <Copy />}
          {copied === current.text ? success : codeLabel}
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label={tr('Скопировать промпт')}
          onClick={() => give(prompt)}
        >
          {copied === prompt ? <Check /> : <MessageSquareText />}
          {copied === prompt ? success : tr('Скопировать промпт')}
        </Button>
      </div>
      <span className="sr-only" aria-live="polite">
        {copied && success}
      </span>
      <p className="muted">
        {current.hint}{' '}
        {!launcher && tr('Вместо polka-server укажи путь к Polka на компьютере с библиотекой.')}
      </p>
      <label className="pref">
        {tr('Подключить только для чтения')}
        <Switch
          checked={limited}
          onCheckedChange={(v) => {
            limit(v)
            mark('')
            localStorage.setItem(preference + '.read', v ? '1' : '0')
          }}
        />
      </label>
      <button
        type="button"
        className="client-test"
        title={test}
        aria-label={tr('Запрос для проверки')}
        onClick={() => give(test)}
      >
        <ClipboardCheck />
        {copied === test ? success : tr('Запрос для проверки')}
      </button>
    </section>
  )
}
