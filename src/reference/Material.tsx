import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { filePoster } from '../posters'
import { FilePoster } from '../FilePoster'
import { loadImage } from '../ImageViewer'
import { original } from '../board/detail'
import { imageBackground } from '../board/images'
import type { Block } from '../board/scene'
import { tr } from '../i18n'
import { source, type Item } from '../model'
import type { Api } from '../api'
import { useFullItem } from '../useFullItem'

type Props = { item: Item; api: Api; block?: Block }

function usePhoto(api: Api, hash?: string) {
  const [asset, show] = useState<{ hash: string; src: string }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    show(undefined)
    if (!hash) return
    const controller = new AbortController()
    const { signal } = controller
    let url = ''
    void loadImage(api, hash, signal)
      .then(async ({ blob }) => {
        if (signal.aborted) return
        url = URL.createObjectURL(blob)
        const image = new Image()
        image.src = url
        await image.decode()
        if (!signal.aborted) show({ hash, src: url })
      })
      .catch(() => {
        if (!signal.aborted) show({ hash, src: '' })
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [api, hash, attempt])
  return {
    src: asset && asset.hash === hash ? asset.src : undefined,
    fail: () => hash && show({ hash, src: '' }),
    retry: () => retry((n) => n + 1),
  }
}

export function Photo({ item, api, block }: Props) {
  const [actual, zoom] = useState(false)
  // Keep the fitted cover and its focused button until the original has
  // decoded. Returning to fit cancels the request without fetching again.
  const cover = usePhoto(api, item.cover)
  const hash = actual ? original(item) : undefined
  const detail = usePhoto(api, hash)
  const target = hash ? detail : cover
  const visible = target.src ? target : cover
  return (
    <div className="reference-photo">
      {target.src === '' ? (
        <div className="reference-empty" role="alert">
          {tr('Не удалось показать изображение')}
          <Button variant="outline" onClick={target.retry}>
            {tr('Повторить')}
          </Button>
          {hash && (
            <Button variant="ghost" onClick={() => zoom(false)}>
              {tr('Вписать в окно')}
            </Button>
          )}
        </div>
      ) : !visible.src ? (
        <LoaderCircle className="m-auto animate-spin text-muted-foreground" />
      ) : (
        <button
          type="button"
          className={actual && target.src ? 'actual' : undefined}
          aria-busy={!target.src || undefined}
          aria-label={actual ? tr('Вписать в окно') : tr('Увеличить до 100%')}
          onClick={() => zoom((v) => !v)}
        >
          <img
            key={visible.src}
            alt={item.title}
            src={visible.src}
            draggable={false}
            onError={visible.fail}
            style={{ background: block ? imageBackground(block) : undefined }}
          />
          {!target.src && (
            <LoaderCircle aria-hidden className="absolute animate-spin rounded-full bg-background/80 p-1" />
          )}
        </button>
      )}
    </div>
  )
}

export function Text({ item: row, api }: Props) {
  const { item, error, retry } = useFullItem(api, row)
  if (error)
    return (
      <div className="reference-empty" role="alert">
        {error}
        <Button variant="outline" onClick={retry}>
          {tr('Повторить')}
        </Button>
      </div>
    )
  if (!item) return <LoaderCircle className="m-auto animate-spin text-muted-foreground" />
  const poster = filePoster(item)
  return (
    <article className="reference-text" tabIndex={0} aria-label={item.title}>
      <small>{source(item)}</small>
      <h1>{item.title}</h1>
      {poster && <FilePoster file={poster} api={api} />}
      {item.body && <p>{item.body}</p>}
      {item.description && item.description !== item.body && <p>{item.description}</p>}
      {item.filename && item.filename !== item.title && <p>{item.filename}</p>}
      {item.url && <p className="reference-url">{item.url}</p>}
    </article>
  )
}
