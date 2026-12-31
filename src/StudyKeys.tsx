import { useEffect } from 'react'
import { isEditable, type Step } from './model'
import { resolveShortcut, shortcutLabel, type Shortcut } from './shortcuts'
import type { Show } from './ui'

export function StudyKey({ action }: { action: Shortcut }) {
  const label = shortcutLabel(action)
  if (!label) return null
  return (
    <kbd
      aria-hidden="true"
      className="hidden max-w-24 truncate rounded border border-current/20 px-1.5 py-0.5 font-sans text-xs leading-tight opacity-75 sm:inline-block"
      title={label}
    >
      {label}
    </kbd>
  )
}

export function useStudyKeys(
  steps: Step[],
  current: Step | undefined,
  choose: (id: number) => void,
  done: (step: Step) => void,
  show: Show,
  canTag: boolean
) {
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!current || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (isEditable(event.target) || isEditable(document.activeElement)) return
      const row = event.target instanceof Element && event.target.closest<HTMLElement>('[data-study-item]')
      // Arrow keys belong to the queue only. Keep native scrolling in the lesson.
      const arrow =
        row &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      const action = arrow ? (event.key === 'ArrowUp' ? 'previousItem' : 'nextItem') : resolveShortcut(event)
      if (
        action !== 'nextItem' &&
        action !== 'previousItem' &&
        action !== 'markDone' &&
        (action !== 'tags' || !canTag) &&
        action !== 'openItem'
      )
        return
      if (
        document.querySelector(
          '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-slot=popover-content]'
        )
      )
        return
      event.preventDefault()
      if (action === 'tags') return show({ type: 'tags', ids: [current.item] })
      if (action === 'markDone') return done(current)
      if (action === 'openItem') return show({ type: 'detail', id: current.item })
      const index =
        arrow && row
          ? steps.findIndex((step) => step.item === Number(row.dataset.studyItem))
          : steps.indexOf(current)
      const target = steps[index + (action === 'nextItem' ? 1 : -1)]
      if (!target) return
      choose(target.item)
      if (row) document.querySelector<HTMLElement>('[data-study-item="' + target.item + '"]')?.focus()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
}
