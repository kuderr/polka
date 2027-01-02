import type { RefObject } from 'react'
import type { Viewport } from '@xyflow/react'
import type { BoardFile } from './document'
import type { FocusDepth } from './focus'
import type { Block, BoardLink, Point, Scene } from './scene'

export type { BoardLink } from './scene'

export type BoardPosition = {
  viewport: Viewport
  selection: Set<string>
  roots?: Set<string>
  original?: Viewport
  originalSelection?: Set<string>
  direction?: number
  directionOriginal?: Viewport
  directionSelection?: Set<string>
  directionCameras?: Map<number, Viewport>
  options: { progress: boolean; plan: number; depth: FocusDepth; hide: boolean }
}

export type BoardStep = { board: number; position: BoardPosition }
export type BoardArrivalFocus = { closed: Promise<void>; current: () => boolean }
export type BoardUndo = { board: number; version: number; past: Scene[]; future: Scene[] }
export type BoardArrival = {
  position?: BoardPosition
  node?: string
  focus?: BoardArrivalFocus
  tab?: boolean
  undo?: BoardUndo
}

// Kept in memory only. The prefetched scene is released as soon as the
// destination editor mounts. Older steps never retain scenes or card data.
export type BoardTrail = {
  generation: string
  target: number
  steps: BoardStep[]
  arrival?: BoardArrival
  file?: BoardFile
}

export type LinkCanvas = {
  capture: () => BoardPosition
  undo: () => BoardUndo | undefined
  visible: () => Scene
  insert: (block: Block, at?: Point) => void
  finish: () => Promise<void>
}

export type BoardLinks = {
  canvas: RefObject<LinkCanvas | null>
  enabled: boolean
  arrival?: BoardArrival
  open: (target: BoardLink) => void
  back?: () => void
  pick: (at?: Point) => void
  detach?: (node: string, origin?: Element | null) => void
}
