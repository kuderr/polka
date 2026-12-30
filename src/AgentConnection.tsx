import { useState } from 'react'
import { Copy, MessageSquareText, Terminal, FileCode2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { copy } from './api'
import { checkPrompt, clientName, clients, connectionFor, type McpClient } from './mcp'
import type { Store } from './useLibrary'

const preference = 'polka.mcp.client'

export function AgentConnection({ s }: { s: Store }) {
  const { launcher, profile } = s.api.conn
  const [selected, choose] = useState(() => clientName(localStorage.getItem(preference)))
  const [limited, limit] = useState(() => localStorage.getItem(preference + '.read') === '1')
  const current = connectionFor(selected, {
    command: launcher || 'polka-server',
    windows: launcher ? /^[a-z]:|^\\\\/i.test(launcher) : /Win/.test(navigator.platform),
    profile: launcher ? profile : undefined,
    readOnly: limited,
  })
  const cli = current.kind === 'command'
  const label = cli ? 'Скопировать команду' : 'Скопировать ' + current.kind.toUpperCase()
  function pick(id: McpClient) {
    choose(id)
    localStorage.setItem(preference, id)
  }
  function toggle(value: boolean) {
    limit(value)
    localStorage.setItem(preference + '.read', value ? '1' : '0')
  }

  return (
    <section className="agent-connect">
      <h3 id="client-choices">Подключить агента</h3>
      <div className="client-choices" role="group" aria-labelledby="client-choices">
        {(Object.keys(clients) as McpClient[]).map((id) => (
          <button type="button" key={id} aria-pressed={selected === id} onClick={() => pick(id)}>
            {clients[id]}
          </button>
        ))}
      </div>
      <label className="pref">
        Подключить только для чтения
        <Switch checked={limited} onCheckedChange={toggle} />
      </label>
      {!launcher && (
        <p className="muted">
          На компьютере с библиотекой замени polka-server на путь к программе. Если задана POLKA_DATA, укажи
          её и в клиенте.
        </p>
      )}
      <div className="client-snippet" aria-live="polite">
        <div className="client-target">
          {cli ? <Terminal /> : <FileCode2 />}
          <span>{current.target}</span>
        </div>
        <code className="connection-code" tabIndex={0}>
          {current.text}
        </code>
      </div>
      <div className="client-actions">
        <Button
          size="sm"
          onClick={() =>
            void s.run(
              () => copy(current.text),
              () => toast.success(cli ? 'Команда скопирована' : 'Настройки скопированы')
            )
          }
        >
          <Copy />
          {label}
        </Button>
        <Button
          size="sm"
          variant="outline"
          title={checkPrompt}
          onClick={() =>
            void s.run(
              () => copy(checkPrompt),
              () => toast.success('Вставь скопированный запрос в чат агента')
            )
          }
        >
          <MessageSquareText />
          Запрос для проверки
        </Button>
      </div>
      <p className="muted">{current.hint}</p>
      <p className="muted">
        Переключатель меняет только новую {cli ? 'команду' : 'конфигурацию'}. Уже подключённые агенты
        сохраняют свои права.
      </p>
    </section>
  )
}
