import { tr } from './i18n.ts'
import { useEffect, useState } from 'react'
import { ArrowLeft, Download, LoaderCircle, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from './ui'
import { explain, type Api, save } from './api'
import type { Item } from './model'

// Only serve the supported bitmap formats, even for covers from an imported library.
function bitmap(b: Uint8Array) {
  const ascii = (start: number, n: number) => String.fromCharCode(...b.subarray(start, start + n))
  if (b[0] === 137 && ascii(1, 3) === 'PNG') return 'png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg'
  if (ascii(0, 3) === 'GIF') return 'gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp'
  if (ascii(0, 2) === 'BM') return 'bmp'
  throw Error(tr('Нет изображения для просмотра'))
}

export function ImageViewer({ api, item, close }: { api: Api; item: Item; close: () => void }) {
  const hash = item.originalCover || (item.kind === 'image' ? item.attachment : item.cover)
  const [src, set] = useState<{ blob: Blob; url: string; extension: string }>()
  const [problem, error] = useState('')
  const [actual, zoom] = useState(false)
  const [width, measure] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    let address = ''
    set(undefined)
    error('')
    measure(0)
    zoom(false)
    void api
      .media(hash, abort.signal)
      .then(async (data) => {
        const extension = bitmap(new Uint8Array(await data.slice(0, 12).arrayBuffer()))
        if (abort.signal.aborted) return
        const blob = data.slice(0, data.size, 'image/' + extension)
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
  async function download() {
    if (!src) return
    const ext = src.extension === 'jpeg' ? 'jpg' : src.extension
    const file = item.title
      .replace(/[<>:"/\\|?*]/g, '-')
      .replace(/\.(?:png|bmp|gif|webp|jpe?g)$/i, '')
      .slice(0, 150)
    const name = (file || 'Polka') + '.' + ext
    try {
      if (api.conn.root) await api.download(hash, name)
      else await save(src.blob, name)
    } catch (e) {
      error(explain(e))
    }
  }
  return (
    <Modal title={item.title} close={close} width="sm:max-w-[min(1220px,96vw)]">
      {problem && (
        <p role="alert" className="muted">
          {problem}
        </p>
      )}
      <div className="image-viewer" tabIndex={0} role="region" aria-label={tr('Изображение')}>
        {src ? (
          <button
            aria-label={actual ? tr('Вписать в окно') : tr('Увеличить до 100%')}
            className={actual ? 'actual' : ''}
            onClick={() => zoom(!actual)}
          >
            <img
              src={src.url}
              alt={item.title}
              onLoad={(e) => measure(e.currentTarget.naturalWidth)}
              style={actual ? { width } : undefined}
              onError={() => error(tr('Не удалось показать изображение'))}
            />
          </button>
        ) : (
          !problem && <LoaderCircle className="animate-spin text-muted-foreground m-auto" />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Button size="sm" variant="ghost" onClick={close}>
          <ArrowLeft />
          {tr('К карточке')}
        </Button>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" disabled={!width} onClick={() => zoom(!actual)}>
            {actual ? (
              <>
                <ZoomOut />
                {tr('Вписать')}
              </>
            ) : (
              <>
                <ZoomIn />
                100%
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
    </Modal>
  )
}
