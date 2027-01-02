import { invoke } from '@tauri-apps/api/core'
import { language, tr, translatedError, type Message } from '../i18n'
import type { BoardInfo, Item } from '../model'
import type { Scene } from '../board/scene'

export type Part = Pick<BoardInfo, 'id' | 'version'> & { nodes?: string[]; edges?: string[] }
export type Pack = {
  ids?: number[]
  boards?: Part[]
  name?: string
  format: 'polka' | 'markdown'
  includeNotes: boolean
  includeProgress: boolean
}

export type SharedCard = Pick<
  Item,
  'id' | 'kind' | 'title' | 'url' | 'body' | 'filename' | 'size' | 'attachment' | 'cover'
>
export type SharedBoard = { id: number; name: string; scene: Scene }
export type Preview = {
  name: string
  bytes: number
  unpackedBytes: number
  digest: string
  includeNotes: boolean
  includeProgress: boolean
  cards: SharedCard[]
  boards: SharedBoard[]
  files: { hash: string; size: number }[]
  matches: { id: number; existing: number; title: string; copyBody: string | null }[]
  external: { board: number; node: string; target: number; name: string; version: number }[]
  markdown?: string
}
export type ImportResult = { folder: number; name: string; ids: number[]; boards: number[]; undo: string }

const errors: Record<string, Message> = {
  invalid: 'Не удалось прочитать подборку. Проверь файл и попробуй снова.',
  version: 'Неподдерживаемая версия архива',
  size: 'Подборка слишком большая. Выбери меньше материалов.',
  changed: 'Содержимое изменилось. Открой предпросмотр заново.',
  private: 'Удали ключи и закрытые ссылки перед отправкой.',
  undo: 'Библиотека изменилась. Отменить импорт уже нельзя.',
  storage: 'Проверь доступ к папке и свободное место на диске.',
  selection: 'Часть материалов недоступна. Проверь выделение.',
  match: 'Совпадения изменились. Открой подборку заново.',
  busy: 'Библиотека занята. Повтори попытку позже.',
}

export function shareError(value: unknown): string {
  if (value && typeof value === 'object') {
    if ('code' in value && typeof value.code === 'string' && Object.hasOwn(errors, value.code))
      return tr(errors[value.code])
    if ('error' in value && typeof value.error === 'string') return translatedError(value.error)
    if (value instanceof Error) return translatedError(value.message)
  }
  return typeof value === 'string' ? translatedError(value) : tr('Ошибка сервера')
}

type Request = (path: string, options: RequestInit) => Promise<Response>
export function shareApi(request: Request, generation: string | undefined, local: boolean) {
  const post = (path: string, data: object, signal?: AbortSignal) =>
    request('/api/share/' + path, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': data instanceof File ? 'application/octet-stream' : 'application/json' },
      body: data instanceof File ? data : JSON.stringify(data),
    })
  return {
    async preview(pack: Pack, signal: AbortSignal): Promise<Preview> {
      return (await post('preview', { ...pack, generation }, signal)).json()
    },
    async export(pack: Pack, digest: string, signal: AbortSignal) {
      return (await post('export', { ...pack, generation, digest }, signal)).blob()
    },
    async inspect(file: File, signal: AbortSignal): Promise<Preview> {
      return (await post('inspect', file, signal)).json()
    },
    async import(file: File, digest: string, reuse: number[]): Promise<ImportResult> {
      const query = new URLSearchParams({ digest, reuse: reuse.join(',') })
      return (await post('import?' + query, file)).json()
    },
    async undo(undo: string) {
      await post('undo', { undo })
    },
    folder: local
      ? {
          export: (pack: Pack, digest: string) =>
            invoke<string | null>('share_export_folder', {
              request: { ...pack, generation, digest },
              locale: language(),
            }),
          inspect: () => invoke<{ token: string; preview: Preview } | null>('share_inspect_folder'),
          import: (token: string, digest: string, reuse: number[]) =>
            invoke<ImportResult>('share_import_folder', { token, digest, reuse }),
        }
      : undefined,
  }
}
