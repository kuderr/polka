import { tr } from './i18n.ts'
import { parseInput, sensitive, type Entry, type TagAssignment } from './model.ts'

export type Draft = Entry | File
export type Session = { until: number; mode: 'links' | 'all'; drafts: Draft[]; status: string }
export const initialSession: Session = { until: 0, mode: 'links', drafts: [], status: '' }
export const isFile = (d: Draft): d is File => d instanceof File
export const draftName = (d: Draft) => (isFile(d) ? d.name : d.url || d.body || d.title || '')
async function fingerprint(input: string | File) {
  if (typeof input === 'string') return input.length > 1024 * 1024 ? '' : input.trim()
  if (input.size > 12 * 1024 * 1024) return ''
  const bytes = await crypto.subtle.digest('SHA-256', await input.arrayBuffer())
  return 'file:' + Array.from(new Uint8Array(bytes)).join('-')
}
// The only clock that calls the reader is owned by an explicit, time-limited session.
export class Collector {
  value: Session = initialSession
  // Closing the review panel can leave capture running. Keep its choices in
  // the same volatile session as the drafts, never in editor recovery.
  review?: { generation?: string; folder: number; excluded: number[]; tags: TagAssignment }
  private timer?: ReturnType<typeof setTimeout>
  private guard = 0
  private seen = new Set<string>()
  private bytes = 0
  private fileKeys = new WeakMap<File, string>()
  private callback: (next: Session) => void
  private reader: (images: boolean) => Promise<string | File>
  constructor(read: (images: boolean) => Promise<string | File>, notify: (s: Session) => void) {
    this.reader = read
    this.callback = notify
  }
  private put(update: Partial<Session>) {
    this.value = { ...this.value, ...update }
    this.callback(this.value)
  }
  stop(reason = tr('Сбор остановлен')) {
    this.guard++
    clearTimeout(this.timer)
    this.seen.clear()
    if (!this.value.drafts.length) this.review = undefined
    this.put({ until: 0, status: reason })
  }
  clear() {
    this.stop('')
    this.review = undefined
    this.bytes = 0
    this.put({ drafts: [] })
  }
  remove(i: number) {
    const d = this.value.drafts[i]
    if (!d) return
    if (isFile(d)) this.bytes -= d.size
    if (!this.value.until && this.value.drafts.length === 1) this.review = undefined
    else if (this.review)
      this.review.excluded = this.review.excluded.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k))
    this.put({ drafts: this.value.drafts.filter((_, k) => k !== i) })
  }
  start(mode: 'links' | 'all', duration = 5 * 60 * 1000) {
    this.stop('')
    if (this.value.drafts.length >= 100) {
      this.stop(tr('Собрано 100 материалов'))
      return
    }
    for (const draft of this.value.drafts)
      this.seen.add(isFile(draft) ? this.fileKeys.get(draft) || '' : draftName(draft))
    const id = ++this.guard
    this.put({ until: Date.now() + Math.min(300000, Math.max(1, duration)), mode, status: '' })
    let previous = '',
      baseline = true
    const poll = async () => {
      if (id !== this.guard) return
      if (Date.now() >= this.value.until) return this.stop(tr('Время сбора истекло'))
      try {
        const sample = await this.reader(mode === 'all')
        if (id !== this.guard) return
        const key = await fingerprint(sample)
        if (id !== this.guard) return
        if (Date.now() >= this.value.until) return this.stop(tr('Время сбора истекло'))
        if (!baseline && key && key !== previous) {
          const candidates: Draft[] = typeof sample === 'string' ? parseInput(sample) : [sample]
          const drafts = this.value.drafts.slice()
          for (const d of candidates) {
            if (isFile(d) && mode === 'links') continue
            if (!isFile(d) && ((!d.url && mode === 'links') || sensitive(d.url || d.body || ''))) continue
            const uid = isFile(d) ? key : d.url || d.body || ''
            if (this.seen.has(uid)) continue
            if (isFile(d)) {
              if (this.bytes + d.size > 48 * 1024 * 1024) {
                this.stop(tr('Достигнут лимит изображений'))
                return
              }
              this.fileKeys.set(d, key)
              this.bytes += d.size
            }
            this.seen.add(uid)
            drafts.push(d)
            if (drafts.length >= 100) break
          }
          this.put({ drafts })
          if (drafts.length >= 100) return this.stop(tr('Собрано 100 материалов'))
        }
        previous = key
        baseline = false
      } catch {
        if (id === this.guard) this.stop(tr('Чтение буфера недоступно'))
        return
      }
      if (id === this.guard) this.timer = setTimeout(poll, mode === 'all' ? 680 : 270)
    }
    void poll()
  }
}
