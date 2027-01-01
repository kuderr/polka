import { Button } from '@/components/ui/button'
import { tr } from './i18n'
import { keepActiveFocus } from './MenuItems'
import { Modal } from './ui'

export function CardLoading({
  title,
  error,
  retry,
  close,
  onCloseAutoFocus = keepActiveFocus,
  focusOrigin,
}: {
  title: string
  error?: string
  retry: () => void
  close: () => void
  onCloseAutoFocus?: (event: Event) => void
  focusOrigin?: Element | null
}) {
  return (
    <Modal
      title={title}
      close={close}
      showCloseButton={false}
      focusOrigin={focusOrigin}
      onCloseAutoFocus={onCloseAutoFocus}
      width="sm:max-w-md"
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {error}
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {tr('Загружаю заметку…')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {tr('Отмена')}
        </Button>
        {error && <Button onClick={retry}>{tr('Повторить')}</Button>}
      </div>
    </Modal>
  )
}
