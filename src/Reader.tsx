import { ScreenButton, useCardScreen } from './CardScreen'
import { tr } from './i18n.ts'
import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowLeft, Download, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from './ui'
import { explain, type Api } from './api'
import type { Item } from './model'
const Pdf = lazy(() => import('./Pdf'))
const media: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4v: 'video/mp4',
  ogv: 'video/ogg',
}
export function readerType(i: Item) {
  if (i.kind !== 'file' || !i.attachment) return ''
  const ext = i.filename.toLowerCase().split('.').pop() || ''
  if (ext === 'pdf') return 'pdf'
  if (
    ['txt', 'md', 'csv', 'log', 'json', 'cpp', 'h', 'rs', 'ts', 'srt', 'vtt'].includes(ext) &&
    i.size <= 4 * 1024 * 1024
  )
    return 'text'
  return Object.hasOwn(media, ext) ? media[ext] : ''
}
export function Reader({
  item,
  api,
  close,
  download,
}: {
  item: Item
  api: Api
  close: () => void
  download: () => void
}) {
  const [state, set] = useState<{ blob?: Blob; text?: string; url?: string }>({})
  const [problem, error] = useState('')
  const screen = useCardScreen()
  const type = readerType(item)
  useEffect(() => {
    const abort = new AbortController()
    let address = ''
    void api
      .media(item.attachment, abort.signal)
      .then(async (data) => {
        if (abort.signal.aborted) return
        if (type === 'text') {
          const text = await data.text()
          if (!abort.signal.aborted) set({ text })
        } else if (type === 'pdf') set({ blob: data })
        else {
          address = URL.createObjectURL(data.slice(0, data.size, type))
          set({ url: address })
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) error(explain(e))
      })
    return () => {
      abort.abort()
      if (address) URL.revokeObjectURL(address)
    }
  }, [api, item.attachment, type])
  const loading = (
    <div className="grid place-items-center min-h-28">
      <LoaderCircle aria-label={tr('Открываю файл')} className="animate-spin text-muted-foreground" />
    </div>
  )
  const failed = () =>
    error(tr('Формат не воспроизводится в этом окне. Можно сохранить файл и открыть в плеере.'))
  return (
    <Modal
      title={item.title}
      close={close}
      onKeyDownCapture={screen.onKeyDownCapture}
      width={
        'card-media ' +
        (screen.full ? 'card-full ' : '') +
        (type.startsWith('audio') ? 'sm:max-w-lg' : 'sm:max-w-[min(940px,94vw)]')
      }
      onEscapeKeyDown={screen.onEscapeKeyDown}
    >
      {problem ? (
        <p className="muted" role="alert">
          {problem}
        </p>
      ) : state.blob ? (
        <Suspense fallback={loading}>
          <Pdf file={state.blob} error={error} />
        </Suspense>
      ) : state.text !== undefined ? (
        <pre
          tabIndex={0}
          className="max-h-[63dvh] text-sm whitespace-pre-wrap overflow-auto wrap-anywhere select-text p-4 bg-muted rounded-lg"
        >
          {state.text}
        </pre>
      ) : state.url ? (
        type.startsWith('video') ? (
          <video
            className="max-h-[62dvh] w-full rounded-lg bg-black"
            src={state.url}
            controls
            playsInline
            onError={failed}
          />
        ) : (
          <audio className="w-full" src={state.url} controls onError={failed} />
        )
      ) : (
        loading
      )}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Button variant="ghost" onClick={close}>
          <ArrowLeft />
          {tr('К карточке')}
        </Button>
        <Button variant="outline" onClick={download}>
          <Download />
          {tr('Сохранить файл')}
        </Button>
      </div>
      {/* Keep initial focus in the reader. A focused tooltip would consume Escape. */}
      <ScreenButton />
    </Modal>
  )
}
