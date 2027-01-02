import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Film,
  Minus,
  Play,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { clip, clipDuration, images, pref, savePref, type Picture } from './data'
import { Button, Crumb, Icon, editing, modified, useKey } from './ui'
const pages: [string, string, string, Picture, string][] = [
  [
    'Крупные формы',
    'Начни с больших пятен света и тени. Оставь настроение сцены, даже если на ней ещё нет ни одной детали.',
    'Уменьши эскиз до размера почтовой марки. Какой силуэт видишь первым?',
    'hall',
    'Композиция',
  ],
  [
    'Направление света',
    'Один источник даёт ясное направление. Тёплая стена, на которую попадает солнце, мягко подсвечивает соседнюю арку.',
    'Сделай два кадра с одинаковой экспозицией. Меняй только высоту солнца.',
    'hall',
    'Освещение',
  ],
  [
    'Воздушная перспектива',
    'Дальний лес растворяется в утренней дымке. Ближние ели остаются тёмными. Между ними виден ещё один, более мягкий слой.',
    'Раздели кадр на три плана. Оставь самый сильный контраст на первом.',
    'forest',
    'Глубина',
  ],
  [
    'Холодный рассвет',
    'Туман рассеивает свет и сближает оттенки. Чем дальше склон, тем ближе его цвет к цвету неба.',
    'Сравни две вершины и выбери три оттенка для холодной части палитры.',
    'morning',
    'Палитра',
  ],
  [
    'Поверхность и блик',
    'Матовая поверхность рассеивает отражение. На более гладком образце блик становится ярче и меньше.',
    'Оставь один источник и сравни три варианта шероховатости.',
    'spheres',
    'Материал',
  ],
  [
    'Контрольный кадр',
    'Сохрани исходный кадр. Пройдись по силуэтам, цвету и глубине по отдельности. Верни детали в самом конце.',
    'Закрепи референс рядом со сценой. Сравни, где проходит граница света и тени.',
    'forest',
    'Практика',
  ],
]
const stamp = (time: number) => Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0')
function previous() {
  let v = { page: 2, zoom: 100, time: 0 }
  try {
    const p = JSON.parse(pref('place'))
    if (
      Number.isInteger(p?.page) &&
      pages[p.page] &&
      [75, 100, 125, 150, 175, 200].includes(p.zoom) &&
      Number.isFinite(p.time) &&
      p.time >= 0 &&
      p.time < clipDuration
    )
      v = p
  } catch {}
  return v
}
export function Reader() {
  const [initial] = useState(previous)
  const [persisted, setPersisted] = useState(true)
  const [page, go] = useState(initial.page)
  const [zoom, rescale] = useState(initial.zoom)
  const [time, tick] = useState(initial.time)
  const [duration, setDuration] = useState(clipDuration)
  const [mode, choose] = useState<'pdf' | 'video' | 'shelf'>('pdf')
  const video = useRef<HTMLVideoElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const pageShown = useRef(page)
  const [title, body, task, pic, theme] = pages[page]
  const latest = useRef({ page, zoom, time })
  latest.current = { page, zoom, time }
  function remember() {
    return savePref('place', JSON.stringify(latest.current))
  }
  useEffect(() => {
    setPersisted(remember())
  }, [page, zoom, Math.floor(time)])
  useLayoutEffect(() => {
    const player = video.current
    if (player) return () => player.pause()
  }, [mode])
  useEffect(() => {
    window.addEventListener('pagehide', remember)
    return () => {
      window.removeEventListener('pagehide', remember)
      remember()
    }
  }, [])
  useLayoutEffect(() => {
    if (pageShown.current !== page) field.current?.scrollTo(0, 0)
    pageShown.current = page
  }, [page])
  useLayoutEffect(() => {
    if (mode === 'pdf')
      document.querySelector('.chapters [aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [page, mode])
  function switchFile(next: typeof mode) {
    if (video.current) {
      const el = video.current
      el.pause()
      const t = el.ended ? 0 : el.currentTime
      latest.current.time = t
      tick(t)
      remember()
    }
    choose(next)
  }
  function change(delta: number) {
    go((n) => Math.max(0, Math.min(pages.length - 1, n + delta)))
  }
  useKey((e) => {
    if (editing(e) || modified(e)) return
    if (e.key === 'Escape') switchFile('shelf')
    if (mode === 'pdf') {
      if (e.key === 'ArrowRight') change(1)
      if (e.key === 'ArrowLeft') change(-1)
    }
  })
  const pct = Math.min(100, (time / duration) * 100)
  if (mode === 'shelf')
    return (
      <div className="panel resume">
        <Crumb>Продолжить</Crumb>
        <div className="scroll resumewrap">
          <div className="resumebody">
            <div className="row eyebrow">
              <Clock3 />
              {persisted ? 'На этом устройстве' : 'Место сохранится до закрытия демо'}
            </div>
            <h1>Продолжить</h1>
            <div className="readingcards">
              <article>
                <img src={images[pic]} alt="" />
                <div>
                  <h3>Свет и глубина</h3>
                  <span>
                    PDF · Страница {page + 1} из {pages.length} · {zoom}%
                  </span>
                  <progress max={pages.length} value={page + 1} />
                  <Button className="primary" onClick={() => choose('pdf')}>
                    <BookOpen />
                    Продолжить чтение
                  </Button>
                </div>
              </article>
              <article>
                <img src={images.poster} alt="" />
                <div>
                  <h3>Как закрепить референс</h3>
                  <span>
                    Видео · {stamp(time)} из {stamp(duration)}
                  </span>
                  <progress max="100" value={pct} />
                  <Button className="primary" onClick={() => choose('video')}>
                    <Play />
                    {time ? 'Продолжить видео' : 'Открыть видео'}
                  </Button>
                </div>
              </article>
            </div>
            <Button
              className="ghost"
              onClick={() => {
                tick(0)
                go(0)
                rescale(100)
              }}
            >
              <RotateCcw />
              Начать оба материала заново
            </Button>
          </div>
        </div>
      </div>
    )
  const doc = mode === 'pdf'
  const indicator = (
    <div className="microcopy">
      {persisted ? <Check /> : <Clock3 />}
      {persisted ? 'Место сохранено' : 'До закрытия демо'}
    </div>
  )
  return (
    <div className="panel readscene">
      <Crumb
        end={
          <>
            <div className="seg">
              <button aria-pressed={doc} onClick={() => switchFile('pdf')}>
                <FileText />
                PDF
              </button>
              <button aria-pressed={!doc} onClick={() => switchFile('video')}>
                <Film />
                Видео
              </button>
            </div>
            <Icon label="Закрыть материал" onClick={() => switchFile('shelf')}>
              <X />
            </Icon>
          </>
        }
      >
        {doc ? 'Свет и глубина.pdf' : 'Как закрепить референс.mp4'}
      </Crumb>
      {doc ? (
        <>
          <div className="readerbody">
            <div className="chapters scroll">
              <h4>Страницы</h4>
              {pages.map(([name, , , picture], n) => (
                <button key={n} aria-current={page === n ? 'page' : undefined} onClick={() => go(n)}>
                  <span>{n + 1}</span>
                  <img src={images[picture]} alt="" />
                  <div>{name}</div>
                </button>
              ))}
            </div>
            <div className="docarea scroll" ref={field}>
              <div className="docwrap" style={{ width: zoom + '%' }}>
                <div className="docpage" aria-label={'Страница ' + (page + 1)}>
                  <div className="editorial">
                    <header>
                      <span>Свет и глубина</span>
                      <span>Этюд 0{page + 1}</span>
                    </header>
                    <div className="docbody">
                      <p className="issue">
                        0{page + 1} / {theme}
                      </p>
                      <h2>{title}</h2>
                      <p>{body}</p>
                      <div className="exercise">
                        <b>Попробуй</b>
                        <p>{task}</p>
                      </div>
                    </div>
                    <footer>
                      Мастерская света{' '}
                      <span>
                        {page + 1} / {pages.length}
                      </span>
                    </footer>
                  </div>
                  <img alt={title} src={images[pic]} />
                </div>
              </div>
            </div>
          </div>
          <div className="readtools">
            <div className="pager">
              <Icon label="Предыдущая страница" disabled={!page} onClick={() => change(-1)}>
                <ChevronLeft />
              </Icon>
              <span aria-live="polite">
                {page + 1} / {pages.length}
              </span>
              <Icon label="Следующая страница" disabled={page === pages.length - 1} onClick={() => change(1)}>
                <ChevronRight />
              </Icon>
            </div>
            {indicator}
            <div className="zoomset">
              <Icon label="Уменьшить" disabled={zoom === 75} onClick={() => rescale(zoom - 25)}>
                <Minus />
              </Icon>
              <button
                className="zoomlabel"
                onClick={() => rescale(100)}
                aria-label="Вернуть исходный масштаб"
              >
                {zoom}%
              </button>
              <Icon label="Увеличить" disabled={zoom === 200} onClick={() => rescale(zoom + 25)}>
                <Plus />
              </Icon>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="videoarea">
            <video
              aria-label="Как закрепить референс"
              ref={video}
              controls
              playsInline
              preload="auto"
              muted
              src={clip || undefined}
              poster={images.poster}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget
                if (Number.isFinite(el.duration) && el.duration > 0) {
                  setDuration(el.duration)
                  if (time > 0 && time < el.duration) el.currentTime = time
                }
              }}
              onPause={(e) => {
                const el = e.currentTarget
                latest.current.time = el.ended ? 0 : el.currentTime
                remember()
              }}
              onTimeUpdate={(e) => {
                const el = e.currentTarget
                const t = el.ended ? 0 : el.currentTime
                latest.current.time = t
                tick(t)
              }}
              onEnded={() => tick(0)}
            />
          </div>
          <div className="readtools videofoot">
            <span>
              Видео · {stamp(time)} / {stamp(duration)}
            </span>
            {indicator}
            <Button
              className="ghost"
              onClick={() => {
                if (video.current) {
                  video.current.currentTime = 0
                  tick(0)
                }
              }}
            >
              <RotateCcw />С начала
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
