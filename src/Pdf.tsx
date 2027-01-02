import { tr } from './i18n.ts'
import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { PdfPage } from './PdfPage'
import { PageReader } from './PageReader'
import type { Page, Position } from './readingPosition'

GlobalWorkerOptions.workerSrc = worker
type OpenFile = { doc: PDFDocumentProxy; start: Page; ratio: number }
type Save = (position: Page) => void

export default function Pdf({
  navigation,
  file,
  initial,
  save,
  error,
}: {
  navigation: HTMLDivElement | null
  file: Blob
  initial?: Position
  save: Save
  error: (msg: string) => void
}) {
  const [book, ready] = useState<OpenFile>()
  useEffect(() => {
    let active = true
    let task: ReturnType<typeof getDocument> | undefined
    async function open() {
      const data = await file.arrayBuffer()
      if (!active) return
      task = getDocument({
        data,
        useWorkerFetch: false,
        useWasm: false,
        useSystemFonts: true,
        maxImageSize: 24000000,
        canvasMaxAreaInBytes: 48 * 1024 * 1024,
        verbosity: 0,
      })
      const doc = await task.promise
      if (!active) return
      const start =
        initial && 'page' in initial && initial.pages === doc.numPages
          ? initial
          : { page: 1, pages: doc.numPages, zoom: 1 }
      const first = (await doc.getPage(start.page)).getViewport({ scale: 1 })
      const ratio = first.height / first.width
      if (!Number.isFinite(ratio) || ratio <= 0) throw new Error('Invalid PDF page size')
      if (active) ready({ doc, start, ratio })
    }
    void open().catch((e) => {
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
  return book ? (
    <PageReader
      navigation={navigation}
      start={book.start}
      ratio={book.ratio}
      save={save}
      render={(props) => <PdfPage doc={book.doc} {...props} />}
    />
  ) : (
    <div className="grid place-items-center min-h-28">
      <LoaderCircle aria-label={tr('Открываю файл')} className="animate-spin text-muted-foreground" />
    </div>
  )
}
