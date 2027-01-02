import { lazy, Suspense, useEffect, useState } from 'react'
import {
  File,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  Presentation,
} from 'lucide-react'
import { tr } from '../i18n'
import { size } from '../model'
import type { Candidate } from './plan'

const Pdf = lazy(() => import('../Pdf'))
const ignorePosition = () => {}
const snippet = 64 * 1024
const plain = /\.(md|markdown|txt|csv|tsv|srt|vtt|log|json|jsonl|ndjson|yaml|yml|xml)$/i

export function FileIcon({ item }: { item: Candidate }) {
  const name = item.file.name
  if (item.image) return <FileImage />
  if (/\.(pptx?|odp|key)$/i.test(name)) return <Presentation />
  if (/\.(csv|tsv|xlsx?|ods)$/i.test(name)) return <FileSpreadsheet />
  if (/\.(json|jsonl|ndjson|xml)$/i.test(name)) return <FileJson />
  if (/\.(pdf|docx?|odt)$/i.test(name) || plain.test(name)) return <FileText />
  return <File />
}

export function Photo({ item, small = false }: { item: Candidate; small?: boolean }) {
  const [url, show] = useState('')
  const [failed, fail] = useState(false)
  const { file, image } = item
  useEffect(() => {
    if (!image) return
    const src = URL.createObjectURL(file.slice(0, file.size, image.mime))
    show(src)
    return () => URL.revokeObjectURL(src)
  }, [file, image])
  return url && !failed ? (
    <img alt={small ? '' : file.name} src={url} draggable={false} onError={() => fail(true)} />
  ) : (
    <FileIcon item={item} />
  )
}

export function Preview({ item }: { item: Candidate }) {
  const { file } = item
  const [navigation, setNavigation] = useState<HTMLDivElement | null>(null)
  const [text, show] = useState<string>()
  const [error, fail] = useState('')
  useEffect(() => {
    if (!plain.test(file.name)) return
    let current = true
    file
      .slice(0, snippet)
      .text()
      .then((chunk) => {
        if (current && !chunk.includes('\0')) show(chunk)
      })
      .catch(() => {
        if (current) fail(tr('Не удалось прочитать файл'))
      })
    return () => {
      current = false
    }
  }, [file])
  if (item.image)
    return (
      <div className="import-photo">
        <Photo item={item} />
      </div>
    )
  if (!error && /\.pdf$/i.test(file.name))
    return (
      <div className="import-pdf">
        <Suspense fallback={<LoaderCircle className="animate-spin" />}>
          <Pdf file={file} navigation={navigation} save={ignorePosition} error={fail} />
        </Suspense>
        <div ref={setNavigation} className="reader-navigation" />
      </div>
    )
  if (text !== undefined)
    return (
      <div className="import-text">
        <pre dir="auto">{text}</pre>
        {file.size > snippet && (
          <div className="pt-4 text-muted-foreground">{tr('Показано начало файла')}</div>
        )}
      </div>
    )
  return (
    <div className="import-document text-center">
      <FileIcon item={item} />
      <strong className="wrap-anywhere" dir="auto">
        {file.name}
      </strong>
      <span>{error || size(file.size)}</span>
    </div>
  )
}
