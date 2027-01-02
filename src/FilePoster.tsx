import './posters.css'
import { useEffect, useRef, useState, type MouseEventHandler, type ReactNode } from 'react'
import { FileText, Play } from 'lucide-react'
import type { Api } from './api'
import { cachedPoster, requestPoster, type Poster } from './posters'

export type OpenFile = { label: string; onClick: MouseEventHandler<HTMLButtonElement> }

type Props = {
  api: Api
  file: Poster
  children?: ReactNode
  open?: OpenFile
}

export function FilePoster({ api, file, children, open }: Props) {
  const { type, hash, size, id } = file
  const box = useRef<HTMLDivElement>(null)
  const [image, show] = useState<{ api: Api; type: string; hash: string; id?: number; src: string }>()
  const src =
    image?.api === api && image.type === type && image.hash === hash && image.id === id ? image.src : ''
  const priority = !children
  useEffect(() => {
    let url = ''
    let timer: ReturnType<typeof setTimeout>
    let request: AbortController | undefined
    function stop() {
      clearTimeout(timer)
      request?.abort()
      if (url) URL.revokeObjectURL(url)
      url = ''
    }
    function load() {
      request = new AbortController()
      const { signal } = request
      void requestPoster(api, file, signal, priority).then((blob) => {
        if (!blob || signal.aborted) return
        url = URL.createObjectURL(blob)
        show({ api, type, hash, id, src: url })
      })
    }
    // The active card stays loaded even when scrolling through a long note.
    if (priority) {
      load()
      return stop
    }
    // A quick scroll through a large shelf shouldn't start a series of
    // downloads. Release the decoded image when its tile leaves the viewport.
    const observer = new IntersectionObserver((entries) => {
      stop()
      show(undefined)
      if (!entries.at(-1)?.isIntersecting) return
      if (cachedPoster(api, file)) load()
      else timer = setTimeout(load, 100)
    })
    observer.observe(box.current!)
    return () => {
      observer.disconnect()
      stop()
    }
  }, [api, type, hash, size, id, priority])
  const kind = type === 'application/pdf' ? 'pdf' : type.split('/')[0]
  const playable = kind === 'video' || kind === 'audio'
  const img = src && (
    <img className="remote" data-poster={kind} src={src} alt="" draggable={false} decoding="async" />
  )
  return (
    <div ref={box} className="file-poster">
      {open ? (
        <button type="button" aria-label={open.label} onClick={open.onClick} data-type={kind}>
          {img || (playable ? <Play /> : <FileText />)}
        </button>
      ) : !src ? (
        children
      ) : (
        <>
          {img}
          {playable && (
            <span className="poster-mark" aria-hidden="true">
              <Play fill="currentColor" />
            </span>
          )}
        </>
      )}
    </div>
  )
}
