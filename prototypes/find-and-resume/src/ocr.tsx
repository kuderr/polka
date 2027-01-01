import { useState } from 'react'
import {
  Check,
  ChevronRight,
  FileImage,
  ScanText,
  Search,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { byTitle } from './data'
import { Arrows, Button, Empty, Icon } from './ui'
const blocks = [
  { x: 38, y: 56, w: 158, name: 'Tint', stripe: '#576ba5', labels: ['Color'], swatch: true },
  { x: 38, y: 227, w: 158, name: 'Fresnel', stripe: '#467466', labels: ['Exponent', 'Base Reflect'] },
  { x: 38, y: 375, w: 158, name: 'Roughness', stripe: '#92694a', labels: ['Value   0.38'] },
  { x: 274, y: 124, w: 147, name: 'Multiply', stripe: '#546d66', labels: ['A', 'B'] },
  { x: 274, y: 321, w: 147, name: 'Multiply', stripe: '#546d66', labels: ['A', 'B   0.65'] },
  {
    x: 506,
    y: 105,
    w: 180,
    name: 'M_Satin',
    stripe: '#805960',
    labels: ['Base Color', 'Metallic', 'Specular', 'Roughness', 'Emissive Color', 'Normal', 'Opacity'],
  },
]
const entries = blocks.flatMap((b, i) =>
  [b.name, ...b.labels].map((s, j) => ({ s, i, j, owner: j ? b.name : 'Узел' }))
)
const lines = [
  [196, 71, 274, 175],
  [196, 242, 274, 206],
  [196, 390, 274, 372],
  [421, 139, 506, 156],
  [421, 336, 506, 249],
]
const h = (n: number) => (blocks[n].swatch ? 132 : blocks[n].labels.length * 31 + 50)
function Graph({ active, zoom }: { zoom: boolean; active: (typeof entries)[number] | undefined }) {
  const n = active && blocks[active.i]
  const factor = 2.18
  const cx = n ? n.x + n.w / 2 : 362,
    cy = n ? n.y + (active.j ? 51 + (active.j - 1) * 31 : 15) : 253
  const offset = (v: number, dim: number) => Math.max(dim * (1 - factor), Math.min(0, dim / 2 - v * factor))
  return (
    <svg
      className="nodesgraph"
      role="img"
      aria-label="Учебный снимок графа материала"
      viewBox="0 0 724 506"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <pattern id="grid1" width="17" height="17" patternUnits="userSpaceOnUse">
          <path d="M17 0H0V17" fill="none" stroke="#333842" strokeWidth="1.25" />
        </pattern>
        <pattern id="grid2" width="85" height="85" patternUnits="userSpaceOnUse">
          <rect width="85" height="85" fill="url(#grid1)" />
          <path d="M85 0H0V85" fill="none" stroke="#424754" strokeWidth="1.2" />
        </pattern>
        <linearGradient id="tint" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#e9b472" />
          <stop offset="1" stopColor="#b97850" />
        </linearGradient>
      </defs>
      <g
        transform={
          zoom && n
            ? 'translate(' + offset(cx, 724) + ' ' + offset(cy, 506) + ') scale(' + factor + ')'
            : undefined
        }
      >
        <rect width="724" height="506" fill="#22252c" />
        <rect width="724" height="506" fill="url(#grid2)" />
        {lines.map(([x, y, a, b], i) => (
          <path
            key={i}
            d={
              'M ' + x + ' ' + y + ' C ' + (x + 65) + ' ' + y + ', ' + (a - 65) + ' ' + b + ', ' + a + ' ' + b
            }
            fill="none"
            stroke={i === 2 || i === 4 ? '#a4d5c7' : '#ced7e3'}
            strokeWidth="2.4"
          />
        ))}
        {blocks.map((b, i) => (
          <g key={i} transform={'translate(' + b.x + ' ' + b.y + ')'}>
            <rect rx="7" x="-2" y="2" width={b.w + 4} height={h(i) + 2} fill="#090a0d" opacity=".48" />
            <rect rx="6" width={b.w} height={h(i)} stroke="#0f1218" fill="#333842" strokeWidth="1.5" />
            <rect rx="5" width={b.w} height="31" fill={b.stripe} />
            <rect y="25" width={b.w} height="6" fill={b.stripe} />
            {i < 5 && <circle cx={b.w} cy="15" r="5.5" stroke="#292f36" strokeWidth="1.5" fill="#e1e6e9" />}
            {b.swatch && <rect x="14" y="70" width={b.w - 28} height="46" rx="3" fill="url(#tint)" />}
            {entries
              .filter((e) => e.i === i)
              .map(({ s, j }) => {
                const yes = active?.i === i && active.j === j
                const y = j ? 51 + (j - 1) * 31 : 15
                return (
                  <g key={j}>
                    {yes && (
                      <rect
                        data-found={s}
                        x="7"
                        y={y - 12.5}
                        width={b.w - 14}
                        height="25"
                        rx="4"
                        fill="#ffc859"
                        stroke="#ffe2a0"
                        strokeWidth="1.5"
                      />
                    )}
                    {j > 0 && i !== 2 && i !== 0 && (
                      <circle
                        cx="0"
                        cy={y}
                        r="5"
                        fill={i !== 5 || [1, 4].includes(j) ? '#d5e0e6' : '#333842'}
                        stroke="#d4ddeb"
                        strokeWidth="1.5"
                      />
                    )}
                    <text
                      x="15"
                      y={y + 5.25}
                      fontSize="15.5"
                      fill={yes ? '#241f11' : j ? '#dce2e7' : 'white'}
                      fontWeight={j ? 470 : 610}
                    >
                      {s}
                    </text>
                  </g>
                )
              })}
          </g>
        ))}
      </g>
    </svg>
  )
}
export function Ocr() {
  const [zoom, magnify] = useState(false)
  const [enabled, enable] = useState(true)
  const [query, search] = useState('Roughness')
  const [index, focus] = useState(0)
  const found = enabled ? entries.filter((e) => byTitle(e.s).includes(byTitle(query))) : []
  const active = found[index]
  function change(s: string) {
    search(s)
    focus(0)
  }
  return (
    <div className="panel ocr">
      <div className="appbar">
        <div className="row eyebrow">
          <ScanText />
          <strong>Текст на снимках</strong>
        </div>
        <div className="barend">
          <button
            role="switch"
            aria-label="Искать текст на снимках"
            aria-checked={enabled}
            className="switch"
            onClick={() => {
              enable(!enabled)
              focus(0)
            }}
          >
            <span>{enabled ? 'Включено' : 'Выключено'}</span>
            <i />
          </button>
        </div>
      </div>
      <div className="ocrbody scroll">
        <div className="snapshot">
          <div className="spread">
            <div className="row">
              <FileImage />
              <b>Материал ткани.png</b>
            </div>
            <div className="row">
              <small>Снимок экрана</small>
              <Icon
                label={zoom ? 'Снимок целиком' : 'Увеличить фрагмент'}
                aria-pressed={zoom}
                disabled={!active}
                onClick={() => magnify(!zoom)}
              >
                {zoom ? <ZoomOut /> : <ZoomIn />}
              </Icon>
            </div>
          </div>
          <Graph active={active} zoom={zoom} />
          <div className="path">
            <ShieldCheck />
            На устройстве <ChevronRight /> Учебный пример
          </div>
        </div>
        <div className="recognition">
          {enabled ? (
            <>
              <label className="inputline">
                <Search />
                <input
                  aria-label="Найти текст на снимке"
                  value={query}
                  placeholder="Найти на снимке"
                  onChange={(e) => change(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && found.length && !e.nativeEvent.isComposing)
                      focus((index + (e.shiftKey ? -1 : 1) + found.length) % found.length)
                  }}
                />
                {query && (
                  <Icon label="Очистить запрос" onClick={() => change('')}>
                    <X />
                  </Icon>
                )}
              </label>
              <div className="examplequeries">
                {['Roughness', 'Multiply', 'Fresnel'].map((t) => (
                  <button key={t} aria-pressed={query === t} onClick={() => change(t)}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="spread resultnav">
                <h3>На снимке</h3>
                <Arrows
                  value={index}
                  count={found.length}
                  onMove={(n) => focus((index + n + found.length) % found.length)}
                />
              </div>
              <div className="foundrows scroll">
                {found.length ? (
                  found.map((entry, i) => (
                    <button
                      key={entry.i + '-' + entry.j}
                      aria-pressed={entry === active}
                      onClick={() => focus(i)}
                    >
                      <span className="rowindex">{i + 1}</span>
                      <div>
                        <strong>{entry.s}</strong>
                        <small>
                          {entry.j
                            ? 'Вход · ' + entry.owner
                            : entry.i < 3
                              ? 'Узел слева'
                              : entry.i === 3
                                ? 'Узел в центре сверху'
                                : entry.i === 4
                                  ? 'Узел в центре снизу'
                                  : 'Выходной узел'}
                        </small>
                      </div>
                      {entry === active && <Check />}
                    </button>
                  ))
                ) : (
                  <Empty caption="Совпадений нет">
                    <Button onClick={() => change('')}>Показать весь текст</Button>
                  </Empty>
                )}
              </div>
              <div className="ocrnote">
                <strong>Пример распознавания</strong>
                <p>Для демо текст и его положение уже заданы. Файлы с устройства не читаются.</p>
              </div>
            </>
          ) : (
            <div className="ocrintro">
              <ScanText />
              <h2>Искать внутри снимков</h2>
              <p>
                В проекте это будет локальная настройка. Включи демо, чтобы проверить поиск по учебной
                разметке.
              </p>
              <Button className="primary" onClick={() => enable(true)}>
                Включить пример
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
