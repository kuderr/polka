import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { IconButton } from '../ui'
import { tr } from '../i18n'
import { size } from '../model'
import { treeFor, type Branch, type Candidate } from './plan'
import { FileIcon, Photo } from './Preview'

type Node = { x: number; y: number; name: string; key: string; file?: Candidate; thumbnail?: boolean }
const step = 208
const pageSize = 100

// This map is a transient view of the checked paths. There are no board writes.
function layout(tree: Branch) {
  const cardHeight = tree.all.length > 8 ? 44 : 56
  const gap = cardHeight === 44 ? 8 : 10
  const nodes: Node[] = []
  const lines: string[] = []
  let y = 0,
    width = 0,
    budget = 12_000_000
  function visit(branch: Branch, x: number): Node {
    const node: Node = { x, y, name: branch.name, key: branch.key }
    nodes.push(node)
    const children: Node[] = []
    for (const sub of branch.children.values()) {
      if (children.length) y += 14
      children.push(visit(sub, x + step))
    }
    for (const file of branch.files) {
      const thumbnail = !!file.image && file.image.pixels <= budget && file.file.size < 4 * 1024 * 1024
      if (thumbnail) budget -= file.image!.pixels
      const leaf = {
        x: x + step,
        y: y + cardHeight / 2,
        key: file.digest,
        name: file.file.name,
        file,
        thumbnail,
      }
      nodes.push(leaf)
      children.push(leaf)
      width = Math.max(width, leaf.x + 220)
      y += cardHeight + gap
    }
    node.y = Math.round((children[0].y + children.at(-1)!.y) / 2)
    for (const child of children) {
      const mid = child.x - 20
      lines.push(['M', child.x - 40, node.y, 'C', mid, node.y, mid, child.y, child.x, child.y].join(' '))
    }
    return node
  }
  visit(tree, 0)
  return { nodes, width, height: y - gap, lines, cardHeight }
}

export function Structure({
  name,
  items,
  focus,
  open,
}: {
  name: string
  items: Candidate[]
  focus?: Candidate
  open: (item: Candidate) => void
}) {
  const [page, change] = useState(0)
  const pages = Math.ceil(items.length / pageSize)
  const visible = Math.max(0, Math.min(page, pages - 1))
  const graph = useMemo(
    () =>
      items.length ? layout(treeFor(name, items.slice(visible * pageSize, (visible + 1) * pageSize))) : null,
    [name, items, visible]
  )
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!scroller.current) return
    const el = scroller.current
    el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2)
    el.scrollLeft = 0
  }, [visible, !!graph])
  if (!graph) return <p className="m-auto p-5 text-muted-foreground">{tr('Выбери файлы')}</p>
  const { width, height, lines, nodes, cardHeight } = graph
  return (
    <>
      <div
        className="import-map"
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label={tr('Карта структуры')}
      >
        <div className="relative m-auto shrink-0" style={{ width, height }}>
          <svg width={width} height={height} aria-hidden="true">
            <path d={lines.join(' ')} stroke="currentColor" fill="none" strokeWidth="1.25" />
          </svg>
          {nodes.map(({ x, y, name, key, file, thumbnail }) => {
            const style = { left: x, top: y - cardHeight / 2, height: cardHeight }
            return file ? (
              <button
                key={key}
                type="button"
                className="import-node import-leaf"
                data-active={focus === file || undefined}
                title={name}
                onClick={() => open(file)}
                style={style}
              >
                {thumbnail ? <Photo item={file} small /> : <FileIcon item={file} />}
                <span className="min-w-0">
                  <span className="block truncate" dir="auto">
                    {name}
                  </span>
                  <span className="text-xs text-muted-foreground">{size(file.file.size)}</span>
                </span>
              </button>
            ) : (
              <div key={key} className="import-node" data-root={!x || undefined} title={name} style={style}>
                {x ? <Folder /> : <FolderOpen />}
                <span className="truncate" dir="auto">
                  {name}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 p-1 border-t text-xs">
          <IconButton
            label={tr('Предыдущая страница')}
            onClick={() => change(visible - 1)}
            disabled={!visible}
          >
            <ChevronLeft />
          </IconButton>
          {visible + 1} / {pages}
          <IconButton
            label={tr('Следующая страница')}
            onClick={() => change(visible + 1)}
            disabled={visible === pages - 1}
          >
            <ChevronRight />
          </IconButton>
        </div>
      )}
    </>
  )
}
