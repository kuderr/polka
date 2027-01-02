import { ScreenButton, useCardScreen } from './CardScreen'
import { tr } from './i18n.ts'
import { useEffect, useState } from 'react'
import { ArrowLeft, Download, LoaderCircle, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ContextActions } from './ContextActions'
import { Modal } from './ui'
import { explain, type Api, save } from './api'
import type { Item } from './model'
import { savedImage } from './imageText/regions'
import type { useImageText } from './imageText/useImageText'
import { ImageMatches, useImageFind, useMatchZoom } from './imageText/ImageFind'

// Only serve the supported bitmap formats, even for covers from an imported library.
export function bitmap(b: Uint8Array) {
  const ascii = (start: number, n: number) => String.fromCharCode(...b.subarray(start, start + n))
  if (b[0] === 137 && ascii(1, 3) === 'PNG') return 'png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg'
  if (ascii(0, 3) === 'GIF') return 'gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp'
  if (ascii(0, 2) === 'BM') return 'bmp'
  throw Error(tr('Нет изображения для просмотра'))
}

export function imageHash(item: Item) {
  return item.originalCover || (item.kind === 'image' ? item.attachment : item.cover)
}

type Bitmap = { blob: Blob; extension: string }
export async function loadImage(api: Api, hash: string, signal?: AbortSignal): Promise<Bitmap> {
  const data = await api.media(hash, signal)
  const extension = bitmap(new Uint8Array(await data.slice(0, 12).arrayBuffer()))
  return { blob: data.slice(0, data.size, 'image/' + extension), extension }
}

// The card and viewer both export the original, never the thumbnail.
export async function saveImage(api: Api, item: Item, cached?: Bitmap) {
  const hash = imageHash(item)
  const { blob, extension } = cached ?? (await loadImage(api, hash))
  const ext = extension === 'jpeg' ? 'jpg' : extension
  const file = item.title
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\.(?:png|bmp|gif|webp|jpe?g)$/i, '')
    .slice(0, 150)
  const name = (file || 'Polka') + '.' + ext
  return api.conn.root ? api.download(hash, name) : save(blob, name)
}

export function ImageViewer({
  api,
  item,
  close,
  imageQuery,
  imageText,
}: {
  api: Api
  item: Item
  close: () => void
  imageQuery?: string
  imageText?: ReturnType<typeof useImageText>
}) {
  const screen = useCardScreen()
  const hash = imageHash(item)
  const [src, set] = useState<Bitmap & { url: string }>()
  const [problem, error] = useState('')
  const [actual, zoom] = useState(false)
  const [width, measure] = useState(0)
  const [height, setHeight] = useState(0)
  const original = width && (src?.extension === 'png' || src?.extension === 'jpeg') ? savedImage(item) : ''
  const find = useImageFind(
    imageText?.recognize,
    item.id,
    original,
    imageQuery,
    imageText?.scans?.get(item.id)
  )
  const { viewer, zoomWidth } = useMatchZoom(actual, find.current, width, height)
  useEffect(() => {
    const abort = new AbortController()
    let address = ''
    set(undefined)
    error('')
    measure(0)
    zoom(false)
    void loadImage(api, hash, abort.signal)
      .then(({ blob, extension }) => {
        if (abort.signal.aborted) return
        address = URL.createObjectURL(blob)
        set({ url: address, blob, extension })
      })
      .catch((e) => {
        if (!abort.signal.aborted) error(explain(e))
      })
    return () => {
      abort.abort()
      if (address) URL.revokeObjectURL(address)
    }
  }, [api, hash])
  const download = () => {
    if (src) void saveImage(api, item, src).catch((e) => error(explain(e)))
  }
  const zoomLabel = actual
    ? tr('Вписать в окно')
    : find.current
      ? tr('Увеличить совпадение')
      : tr('Увеличить до 100%')
  const toggleZoom = () => zoom((value) => !value)
  return (
    <Modal
      title={item.title}
      close={close}
      width={'card-media grid-cols-1 sm:max-w-[min(1220px,96vw)]' + (screen.full ? ' card-full' : '')}
      onKeyDownCapture={(event) => {
        find.onKeyDownCapture(event)
        if (!event.defaultPrevented) screen.onKeyDownCapture(event)
      }}
      onEscapeKeyDown={(event) => {
        if (!find.active) return screen.onEscapeKeyDown(event)
        event.preventDefault()
        if (!event.isComposing && event.keyCode !== 229) find.close()
      }}
    >
      {problem && (
        <p role="alert" className="muted">
          {problem}
        </p>
      )}
      <ContextActions
        items={[
          { name: zoomLabel, icon: actual ? <ZoomOut /> : <ZoomIn />, disabled: !width, on: toggleZoom },
          { name: tr('Сохранить изображение'), icon: <Download />, disabled: !src, on: download },
          'line',
          { name: tr('К карточке'), icon: <ArrowLeft />, on: close },
        ]}
      >
        <div ref={viewer} className="image-viewer" tabIndex={0} role="region" aria-label={tr('Изображение')}>
          {src ? (
            <button aria-label={zoomLabel} className={actual ? 'actual' : ''} onClick={toggleZoom}>
              <img
                src={src.url}
                alt={item.title}
                onLoad={(e) => {
                  measure(e.currentTarget.naturalWidth)
                  setHeight(e.currentTarget.naturalHeight)
                }}
                style={actual ? { width: zoomWidth } : undefined}
                onError={() => error(tr('Не удалось показать изображение'))}
              />
              <ImageMatches width={width} height={height} hits={find.hits} current={find.current} />
            </button>
          ) : (
            !problem && <LoaderCircle className="animate-spin text-muted-foreground m-auto" />
          )}
        </div>
      </ContextActions>
      <div className="image-controls flex items-center justify-between gap-2 flex-wrap">
        <Button size="sm" variant="ghost" onClick={close}>
          <ArrowLeft />
          {tr('К карточке')}
        </Button>
        {find.bar}
        <div className="flex items-center gap-1">
          {find.trigger}
          <Button size="sm" variant="ghost" disabled={!width} onClick={toggleZoom}>
            {actual ? (
              <>
                <ZoomOut />
                <span className="sr-only min-[480px]:not-sr-only">{tr('Вписать')}</span>
              </>
            ) : (
              <>
                <ZoomIn />
                <span className={find.active ? 'sr-only min-[480px]:not-sr-only' : undefined}>
                  {find.current ? tr('Увеличить') : '100%'}
                </span>
              </>
            )}
          </Button>
          <Button
            size="sm"
            disabled={!src}
            variant="outline"
            aria-label={tr('Сохранить изображение')}
            onClick={download}
          >
            <Download />
            <span className="hidden sm:inline">{tr('Сохранить')}</span>
          </Button>
        </div>
      </div>
      {/* Keep initial focus in the reader. A focused tooltip would consume Escape. */}
      <ScreenButton />
    </Modal>
  )
}
