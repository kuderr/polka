import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { loadImage } from '../ImageViewer'
import { original } from '../board/detail'
import { imageBackground } from '../board/images'
import type { Block } from '../board/scene'
import { tr } from '../i18n'
import { source, type Item } from '../model'
import type { Api } from '../api'
import { useFullItem } from '../useFullItem'

type Props = { item: Item; api: Api; block?: Block }

export function Photo({ item, api, block }: Props) {
  const [actual, zoom] = useState(false)
  const [src, show] = useState('')
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const hash = (actual && original(item)) || item.cover
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let url = ''
    show('')
    fail(false)
    void loadImage(api, hash, signal)
      .then(({ blob }) => {
        if (signal.aborted) return
        url = URL.createObjectURL(blob)
        show(url)
      })
      .catch(() => {
        if (!signal.aborted) fail(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [api, hash, attempt])
  return (
    <div className="reference-photo">
      {failed ? (
        <div className="reference-empty" role="alert">
          {tr('Не удалось показать изображение')}
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            {tr('Повторить')}
          </Button>
          {actual && (
            <Button
              variant="ghost"
              onClick={() => {
                zoom(false)
                retry((n) => n + 1)
              }}
            >
              {tr('Вписать в окно')}
            </Button>
          )}
        </div>
      ) : !src ? (
        <LoaderCircle className="m-auto animate-spin text-muted-foreground" />
      ) : (
        <button
          type="button"
          className={actual ? 'actual' : undefined}
          aria-label={actual ? tr('Вписать в окно') : tr('Увеличить до 100%')}
          onClick={() => zoom((v) => !v)}
        >
          <img
            alt={item.title}
            src={src}
            draggable={false}
            onError={() => fail(true)}
            style={{ background: block ? imageBackground(block) : undefined }}
          />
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
  return (
    <article className="reference-text" tabIndex={0} aria-label={item.title}>
      <small>{source(item)}</small>
      <h1>{item.title}</h1>
      {item.body && <p>{item.body}</p>}
      {item.description && item.description !== item.body && <p>{item.description}</p>}
      {item.filename && item.filename !== item.title && <p>{item.filename}</p>}
      {item.url && <p className="reference-url">{item.url}</p>}
    </article>
  )
}
