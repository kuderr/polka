import { useEffect, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AccessDenied, explain, type Api } from '../api'
import { tr } from '../i18n'
import type { Item } from '../model'
import type { Position } from '../readingPosition'
import { DataTable } from '../structured/DataTable'
import { Hint } from '../ui'
import { Presentation, type Deck } from './Presentation'
import './office.css'

type Block =
  | { kind: 'text'; text: string; level: number }
  | { kind: 'image'; image: number; alt: string }
  | { kind: 'table'; rows: string[][] }
type Document = { kind: 'document'; blocks: Block[] }
type Workbook = { kind: 'workbook'; sheets: { name: string; rows: string[][] }[] }
type Content = (Deck | Document | Workbook) & { images: string[] }

// A photo can appear many times on a slide, in its thumbnail and in a
// document. Give the DOM one short, shared URL for each decoded raster.
function raster(data: string) {
  const prefix = /^data:(image\/(?:png|jpeg));base64,/.exec(data)
  if (!prefix) throw Error()
  const binary = atob(data.slice(prefix[0].length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: prefix[1] }))
}

function Article({ blocks, images }: Document & { images: string[] }) {
  return (
    <div className="office-document" tabIndex={0}>
      <article>
        {blocks.map((block, i) => {
          if (block.kind === 'image')
            return <img key={i} src={images[block.image]} alt={block.alt} loading="lazy" />
          if (block.kind === 'table')
            return (
              <div className="office-document-table" key={i} tabIndex={0}>
                <table>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : block.level ? 'h4' : 'p'
          return <Tag key={i}>{block.text}</Tag>
        })}
      </article>
    </div>
  )
}

function Book({ sheets }: Workbook) {
  const [index, set] = useState(0)
  return (
    <>
      <div className="office-sheets">
        {sheets.length === 1 ? (
          <span className="truncate">{sheets[0].name}</span>
        ) : (
          <Select value={String(index)} onValueChange={(v) => set(Number(v))}>
            <SelectTrigger aria-label={tr('Лист')} className="max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sheets.map((sheet, i) => (
                <SelectItem key={i} value={String(i)}>
                  {sheet.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {sheets[index].rows.length ? (
        <DataTable key={index} rows={sheets[index].rows} heading={false} />
      ) : (
        <p className="muted grid flex-1 place-content-center">{tr('На листе нет видимых значений')}</p>
      )}
    </>
  )
}

type Props = {
  navigation: HTMLDivElement | null
  api: Api
  item: Item
  initial?: Position
  save: (position: Position) => void
  error: (message: string) => void
  loading: ReactNode
}

export default function Office({ navigation, api, item, initial, save, error, loading }: Props) {
  const [file, setFile] = useState<Content>()
  const { attachment, id } = item
  useEffect(() => {
    const abort = new AbortController()
    const urls: string[] = []
    void api
      .office(attachment, id, abort.signal)
      .then(async (blob) => {
        if (abort.signal.aborted) return
        const content: Content = JSON.parse(await blob.text())
        if (abort.signal.aborted) return
        if (!['slides', 'workbook', 'document'].includes(content.kind)) throw Error()
        for (const image of content.images) urls.push(raster(image))
        setFile({ ...content, images: urls })
      })
      .catch((e) => {
        if (!abort.signal.aborted)
          error(
            e instanceof AccessDenied
              ? explain(e)
              : tr('Не удалось показать содержимое. Сохрани файл и открой его в исходном приложении.')
          )
      })
    return () => {
      abort.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [api, id, attachment, error])
  if (!file) return loading
  const hint =
    file.kind === 'workbook'
      ? tr('Показаны сохранённые значения без форматирования и пересчёта формул.')
      : tr('Оформление упрощено. Для точного вида сохрани файл и открой его в исходном приложении.')
  return (
    <section className="office-reader">
      {file.kind === 'slides' ? (
        <Presentation navigation={navigation} deck={file} initial={initial} save={save} />
      ) : file.kind === 'document' ? (
        <Article {...file} />
      ) : (
        <Book {...file} />
      )}
      <Hint label={hint}>
        <span role="note" tabIndex={0} className="office-notice" aria-label={hint}>
          <Info aria-hidden />
          {file.kind === 'workbook' ? tr('Значения ячеек') : tr('Упрощённый вид')}
        </span>
      </Hint>
    </section>
  )
}
