import { tr } from './i18n.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { IconButton } from './ui'
import type { Page, Position } from './readingPosition'
GlobalWorkerOptions.workerSrc = worker

// Render a single page in a canvas. No PDF scripting, forms or external navigation.
export default function Pdf({
  file,
  initial,
  save,
  error,
}: {
  file: Blob
  initial?: Position
  save: (position: Page) => void
  error: (msg: string) => void
}) {
  const screen = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [doc, ready] = useState<PDFDocumentProxy>()
  const [page, go] = useState(1)
  const [size, zoom] = useState(1)
  const [working, setWorking] = useState(true)
  useEffect(() => {
    let active = true
    let task: ReturnType<typeof getDocument> | undefined
    void file
      .arrayBuffer()
      .then((buffer) => {
        if (!active) return
        task = getDocument({
          data: buffer,
          useWorkerFetch: false,
          useWasm: false,
          useSystemFonts: true,
          maxImageSize: 24000000,
          canvasMaxAreaInBytes: 48 * 1024 * 1024,
          verbosity: 0,
        })
        return task.promise
      })
      .then((pdf) => {
        if (!active || !pdf) return
        if (initial && 'page' in initial && initial.pages === pdf.numPages) {
          go(initial.page)
          zoom(initial.zoom)
        }
        ready(pdf)
      })
      .catch((e) => {
        if (active)
          error(
            e?.name === 'PasswordException'
              ? tr('Файл защищён паролем. Открой его в своей программе для PDF.')
              : tr('Этот PDF не удалось показать. Можно сохранить оригинал.')
          )
      })
    return () => {
      active = false
      void task?.destroy().catch(() => {})
    }
  }, [file, initial, error])
  useLayoutEffect(() => {
    if (doc) save({ page, pages: doc.numPages, zoom: size })
  }, [doc, page, size, save])
  useEffect(() => {
    if (!doc || !screen.current) return
    const canvas = screen.current
    let cancelled = false,
      render: RenderTask | undefined
    setWorking(true)
    void doc
      .getPage(page)
      .then((p) => {
        if (cancelled) return
        const natural = p.getViewport({ scale: 1 })
        const scale = Math.min(1450 / natural.width, 2100 / natural.height) * size
        const viewport = p.getViewport({ scale })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        render = p.render({ canvas, viewport, annotationMode: 0 })
        return render.promise
      })
      .then(() => {
        if (!cancelled) {
          setWorking(false)
          box.current?.scrollTo(0, 0)
        }
      })
      .catch(() => {
        if (!cancelled) error(tr('Не удалось показать страницу. Можно сохранить исходный файл.'))
      })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [doc, page, size, error])
  const move = (n: number) => {
    if (doc) go(Math.min(doc.numPages, Math.max(1, n)))
  }
  // The dialog initially focuses Back while PDF.js is still loading. Allow
  // paging there as well, without stealing focus when the first page arrives.
  useEffect(() => {
    const dialog = box.current?.closest<HTMLElement>('[role=dialog]')
    if (!doc || !dialog) return
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey
      )
        return
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      e.preventDefault()
      go((page) => Math.min(doc.numPages, Math.max(1, page + (e.key === 'ArrowRight' ? 1 : -1))))
    }
    dialog.addEventListener('keydown', key)
    return () => dialog.removeEventListener('keydown', key)
  }, [doc])
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-center flex-wrap gap-1 sm:gap-2 pb-3 max-sm:[&_button]:h-11 max-sm:[&_button]:w-10">
        <div className="flex items-center gap-1 sm:gap-2">
          <IconButton label={tr('Предыдущая страница')} onClick={() => move(page - 1)} disabled={page <= 1}>
            <ChevronLeft />
          </IconButton>
          <span className="text-sm tabular-nums" aria-live="polite">
            {page} / {doc?.numPages || '…'}
          </span>
          <IconButton
            label={tr('Следующая страница')}
            onClick={() => move(page + 1)}
            disabled={!doc || page >= doc.numPages}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <span className="hidden sm:block border-l h-5 mx-2" />
        <div className="flex items-center gap-1 sm:gap-2">
          <IconButton
            label={tr('Уменьшить')}
            onClick={() => zoom(size - 0.25)}
            disabled={!doc || size <= 0.75}
          >
            <Minus />
          </IconButton>
          <span className="muted tabular-nums">{Math.round(size * 100)}%</span>
          <IconButton
            label={tr('Увеличить')}
            onClick={() => zoom(size + 0.25)}
            disabled={!doc || size >= 1.75}
          >
            <Plus />
          </IconButton>
        </div>
      </div>
      <div ref={box} className="pdf-page" tabIndex={0} aria-label={tr('Страница PDF')} aria-busy={working}>
        <canvas ref={screen} style={{ width: size * 100 + '%' }} />
      </div>
    </div>
  )
}
