import { pausePosters } from './posters'
import { ScreenButton, useCardScreen } from './CardScreen'
import { tr } from './i18n.ts'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Download, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from './ui'
import { explain, type Api } from './api'
import type { Item } from './model'
import { beginReading, type Playback, type Position } from './readingPosition'
import { decodeText, maxText, structuredFormat } from './structured/fileText'
const StructuredText = lazy(() => import('./structured/StructuredText'))
const Pdf = lazy(() => import('./Pdf'))
const Office = lazy(() => import('./office/Office'))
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
  if (['pptx', 'docx', 'xlsx'].includes(ext)) return 'office'
  if (
    i.size <= maxText &&
    (structuredFormat(i.filename) || ['txt', 'log', 'cpp', 'h', 'rs', 'ts', 'srt', 'vtt'].includes(ext))
  )
    return 'text'
  return Object.hasOwn(media, ext) ? media[ext] : ''
}

function elapsed(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const two = (n: number) => String(Math.floor(n % 60)).padStart(2, '0')
  return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + two(minutes) : minutes) + ':' + two(seconds)
}

export function positionLabel(position: Position) {
  if ('page' in position && position.slide)
    return (
      tr('Слайд {page} из {pages}', { page: position.page, pages: position.pages }) +
      (position.zoom === 1 ? '' : ' · ' + Math.round(position.zoom * 100) + '%')
    )
  return 'page' in position
    ? tr('Стр. {page} из {pages} · {zoom}%', {
        page: position.page,
        pages: position.pages,
        zoom: position.zoom * 100,
      })
    : elapsed(position.seconds) + ' / ' + elapsed(position.duration)
}

function followPlayback(
  player: HTMLMediaElement,
  initial: Position | undefined,
  save: (position: Playback) => void
) {
  let ready = false
  const remember = () => {
    const { currentTime, duration } = player
    if (!ready || player.error || !Number.isFinite(duration) || duration <= 0) return
    save({ seconds: player.ended || currentTime >= duration ? 0 : currentTime, duration })
  }
  const restore = () => {
    const { duration } = player
    if (ready || player.readyState < 1 || !Number.isFinite(duration) || duration <= 0) return
    ready = true
    if (initial && 'seconds' in initial && initial.seconds > 0 && initial.seconds < duration) {
      try {
        player.currentTime = initial.seconds
        return
      } catch {
        // A codec may provide metadata but not allow seeking.
      }
    }
    remember()
  }
  const stop = () => {
    remember()
    player.pause()
  }
  const hide = () => {
    if (document.hidden) remember()
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  player.addEventListener('loadedmetadata', restore, options)
  player.addEventListener('durationchange', restore, options)
  player.addEventListener('pause', remember, options)
  player.addEventListener('seeked', remember, options)
  player.addEventListener('ended', remember, options)
  window.addEventListener('pagehide', stop, options)
  document.addEventListener('visibilitychange', hide, options)
  restore()
  return () => {
    listeners.abort()
    stop()
  }
}

export function Reader({
  files,
  item,
  api,
  close,
  download,
}: {
  files: string
  item: Item
  api: Api
  close: () => void
  download: () => void
}) {
  const [state, set] = useState<{ blob?: Blob; text?: string; url?: string }>({})
  const [problem, error] = useState('')
  const screen = useCardScreen()
  const type = readerType(item)
  useEffect(() => pausePosters(api), [api])
  const format = structuredFormat(item.filename)
  const paged = type === 'pdf' || (type === 'office' && /\.pptx$/i.test(item.filename))
  const [navigation, setNavigation] = useState<HTMLDivElement | null>(null)
  const [session] = useState(() => beginReading(files, item))
  const [temporary, warn] = useState(session.temporary)
  const save = useCallback(
    (position: Position) => {
      session.save(position)
      warn(session.temporary())
    },
    [session]
  )
  const playback = useCallback(
    (player: HTMLMediaElement | null) => {
      if (player) return followPlayback(player, session.initial, save)
    },
    [session, save]
  )
  useEffect(() => {
    if (type === 'office') return
    const abort = new AbortController()
    let address = ''
    void api
      .media(item.attachment, abort.signal)
      .then(async (data) => {
        if (abort.signal.aborted) return
        if (type === 'text') {
          const text = format ? await decodeText(data) : await data.text()
          if (abort.signal.aborted) return
          if (text === undefined)
            error(tr('Не удалось прочитать текст. Сохраните файл, чтобы открыть его в другом приложении.'))
          else set({ text })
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
  }, [api, item.attachment, type, format])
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
        (type === 'pdf' || type === 'office' || format
          ? 'sm:max-w-[min(1120px,96vw)] max-sm:p-3 max-sm:gap-2'
          : type.startsWith('audio')
            ? 'sm:max-w-lg'
            : 'sm:max-w-[min(940px,94vw)]')
      }
      onEscapeKeyDown={(event) => {
        // Let Escape cancel a pending page number or clear a search before closing.
        if (
          event.target instanceof HTMLInputElement &&
          (event.target.classList.contains('pdf-number') ||
            (event.target.type === 'search' && event.target.value))
        )
          event.preventDefault()
        else screen.onEscapeKeyDown(event)
      }}
    >
      {problem ? (
        <p className="muted" role="alert">
          {problem}
        </p>
      ) : type === 'office' ? (
        <Suspense fallback={loading}>
          <Office
            navigation={navigation}
            api={api}
            item={item}
            initial={session.initial}
            save={save}
            error={error}
            loading={loading}
          />
        </Suspense>
      ) : state.blob ? (
        <Suspense fallback={loading}>
          <Pdf
            navigation={navigation}
            file={state.blob}
            initial={session.initial}
            save={save}
            error={error}
          />
        </Suspense>
      ) : state.text !== undefined && format ? (
        <Suspense fallback={loading}>
          <StructuredText text={state.text} format={format} />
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
            ref={playback}
            aria-label={item.title}
            className="max-h-[62dvh] w-full rounded-lg bg-black"
            src={state.url}
            controls
            playsInline
            onError={failed}
          />
        ) : (
          <audio
            ref={playback}
            aria-label={item.title}
            className="w-full"
            src={state.url}
            controls
            onError={failed}
          />
        )
      ) : (
        loading
      )}
      {!problem && temporary && type !== 'text' && (type !== 'office' || paged) && (
        <p className="muted" role="status">
          {tr('Позиция сохранится только до перезагрузки окна.')}
        </p>
      )}
      <div className="reader-actions flex items-center justify-between gap-2 flex-wrap max-sm:[&>button]:flex-auto max-sm:[&>button]:h-11 max-sm:[&>button]:px-2">
        <Button variant="ghost" onClick={close} title={tr('К карточке')} aria-label={tr('К карточке')}>
          <ArrowLeft />
          <span>{tr('К карточке')}</span>
        </Button>
        {paged && <div className="reader-navigation" ref={setNavigation} />}
        <Button
          variant="outline"
          onClick={download}
          title={tr('Сохранить файл')}
          aria-label={tr('Сохранить файл')}
        >
          <Download />
          <span>{tr('Сохранить файл')}</span>
        </Button>
      </div>
      {/* Keep initial focus in the reader. A focused tooltip would consume Escape. */}
      <ScreenButton />
    </Modal>
  )
}
