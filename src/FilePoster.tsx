import './posters.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FileText, Play } from 'lucide-react'
import type { Api } from './api'
import { cachedPoster, requestPoster, type Poster } from './posters'

type Props = {
  api: Api
  file: Poster
  children?: ReactNode
  open?: { label: string; onClick: () => void }
}

export function FilePoster({ api, file: { type, hash, size }, children, open }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [image, show] = useState<{ api: Api; type: string; hash: string; src: string }>()
  const src = image?.api === api && image.type === type && image.hash === hash ? image.src : ''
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
      void requestPoster(api, { type, hash, size }, signal, priority).then((blob) => {
        if (!blob || signal.aborted) return
        url = URL.createObjectURL(blob)
        show({ api, type, hash, src: url })
      })
    }
    // Keep a standalone poster mounted while scrolling through a long note.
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
      if (cachedPoster(api, { type, hash, size })) load()
      else timer = setTimeout(load, 100)
    })
    observer.observe(box.current!)
    return () => {
      observer.disconnect()
      stop()
    }
  }, [api, type, hash, size, priority])
  const pdf = type === 'application/pdf'
  const img = src && (
    <img
      className="remote"
      data-poster={pdf ? 'pdf' : 'video'}
      src={src}
      alt=""
      draggable={false}
      decoding="async"
    />
  )
  return (
    <div ref={box} className="file-poster">
      {open ? (
        <button
          type="button"
          aria-label={open.label}
          onClick={open.onClick}
          data-type={pdf ? 'pdf' : 'video'}
        >
          {img || (pdf ? <FileText /> : <Play />)}
        </button>
      ) : !src ? (
        children
      ) : (
        <>
          {img}
          {!pdf && (
            <span className="poster-mark" aria-hidden="true">
              <Play fill="currentColor" />
            </span>
          )}
        </>
      )}
    </div>
  )
}
