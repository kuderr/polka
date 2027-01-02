import { useMemo, useState } from 'react'
import { CodeXml, Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CardMarkdown } from '../CardMarkdown'
import { tr } from '../i18n'
import { Hint } from '../ui'
import { DataTable } from './DataTable'
import { JsonTree } from './JsonTree'
import { readTable } from './delimited'
import { readJson } from './json'
import type { Format } from './fileText'
import './structured.css'

function parse(text: string, format: Format) {
  if (format === 'markdown') return text.length <= 120000 ? 'markdown' : 'limit'
  if (format === 'csv' || format === 'tsv') return readTable(text, format === 'tsv')
  return readJson(text, format === 'jsonl')
}

export default function StructuredText({ text, format }: { text: string; format: Format }) {
  const result = useMemo(() => parse(text, format), [text, format])
  const [source, showSource] = useState<boolean>()
  const fallback = result === 'limit' || result === 'invalid'
  const raw = fallback || !!source
  const label = raw ? tr('Просмотр') : tr('Исходник')
  return (
    <div className="structured-file">
      {fallback ? (
        <p className="muted" role="status">
          {result === 'limit'
            ? tr('Файл слишком большой для разбора. Показан исходный текст.')
            : tr('Не удалось разобрать файл. Показан исходный текст.')}
        </p>
      ) : (
        <>
          <div className="structured-view" hidden={raw}>
            {result === 'markdown' ? (
              <div className="file-markdown" tabIndex={0}>
                <CardMarkdown text={text} />
              </div>
            ) : Array.isArray(result) ? (
              <DataTable rows={result} />
            ) : (
              <JsonTree value={result.root} />
            )}
          </div>
          <Hint label={label}>
            <Button
              className="file-source-toggle"
              variant="ghost"
              size="icon"
              aria-label={label}
              onClick={() => showSource(!raw)}
            >
              {raw ? <Eye /> : <CodeXml />}
            </Button>
          </Hint>
        </>
      )}
      {(raw || source !== undefined) && (
        <pre hidden={!raw} tabIndex={0}>
          {text}
        </pre>
      )}
    </div>
  )
}
