import { useEffect, useState } from 'react'
import { native, quickMode, referenceMode, registeredKey, registerKeys, RegistrationError } from './api'
import { tr } from './i18n'
import {
  bindingIssue,
  displayKeys,
  fromGlobal,
  standard,
  standardQuick,
  standardReference,
  storeBindings,
  toGlobal,
  unsupportedMacFunctionKey,
  type BindingId,
  type Bindings,
  type GlobalId,
} from './shortcuts'

const storage = { quick: 'polka.shortcut', reference: 'polka.referenceKey' }
const defaults = { quick: standardQuick, reference: standardReference }
const ids = ['quick', 'reference'] as const
type Changes = Partial<Record<GlobalId, string>>
type Failure = {
  key: string
  reason: RegistrationError['reason'] | 'conflict' | 'invalid'
  other?: BindingId
}
type Binding = { key: string; error?: Failure }
type GlobalBindings = Record<GlobalId, Binding>

export function globalWarning({ key, reason }: Failure) {
  const shortcut = displayKeys(key)
  switch (reason) {
    case 'conflict':
      return tr('{shortcut} уже используется в Polka.', { shortcut })
    case 'invalid':
      if (unsupportedMacFunctionKey(key))
        return tr('На Mac нельзя назначить F21–F24 для вызова Polka из других приложений.')
      return tr('Выбери другую клавишу')
    case 'system':
      return tr('Сочетание {shortcut} занято в настройках macOS.', { shortcut })
    case 'occupied':
      return tr('Сочетание {shortcut} уже занято другой программой.', { shortcut })
    case 'unchecked':
      return tr('Не удалось проверить доступность {shortcut} в macOS.', { shortcut })
    case 'unavailable':
      return tr('Система не разрешила назначить {shortcut}.', { shortcut })
  }
}

function requested(id: GlobalId) {
  const value = localStorage.getItem(storage[id])
  // Only an absent preference opts in to a new default. An empty string
  // explicitly disables the shortcut, including after a failed startup.
  return value === null ? defaults[id] : fromGlobal(value)
}

function save(changes: Changes, reset: boolean) {
  const previous = new Map<string, string | null>()
  try {
    for (const id of ids) {
      if (changes[id] === undefined) continue
      const name = storage[id]
      const old = localStorage.getItem(name)
      localStorage.setItem(name, toGlobal(changes[id]))
      previous.set(name, old)
    }
    if (reset) storeBindings(standard)
  } catch (error) {
    // A partial reset must not leave the two commands swapped.
    for (const [name, old] of previous) {
      if (old === null) localStorage.removeItem(name)
      else localStorage.setItem(name, old)
    }
    throw error
  }
}

// Keep requested bindings separate from the keys the OS actually granted.
// Menus, the recorder and the settings drawer all read the same active keys.
export function useGlobalKeys(keys: Bindings) {
  const [bindings, setBindings] = useState<GlobalBindings>()
  const desktop = native && !quickMode && !referenceMode
  useEffect(() => {
    if (!desktop) return
    const quick = requested('quick')
    async function start(id: GlobalId, key: string): Promise<Binding> {
      const problem = bindingIssue(id, key, keys, quick)
      if (problem)
        return {
          key: '',
          error: { key, reason: problem.other ? 'conflict' : 'invalid', other: problem.other },
        }
      try {
        await registerKeys({ [id]: toGlobal(key) })
        return { key }
      } catch (error) {
        if (!key) return { key }
        return {
          key: '',
          error: { key, reason: error instanceof RegistrationError ? error.reason : 'unavailable' },
        }
      }
    }
    // The global plugin serializes the calls. A rejected reference must
    // leave Quick capture working and vice versa.
    void Promise.all([start('quick', quick), start('reference', requested('reference'))]).then(
      ([quick, reference]) => setBindings({ quick, reference })
    )
  }, [])
  async function bind(id: GlobalId, key: string, reset: boolean) {
    if (!bindings) return
    const changes: Changes = reset ? defaults : { [id]: key }
    const next: Changes = {}
    for (const action of ids) if (changes[action] !== undefined) next[action] = toGlobal(changes[action])
    const updated = { ...bindings }
    let writing = false
    let saved = false
    try {
      await registerKeys(next, () => {
        writing = true
        save(changes, reset)
        saved = true
      })
    } catch (error) {
      if (error instanceof RegistrationError) {
        const action = error.action
        const failure = { key: changes[action] ?? key, reason: error.reason }
        // A retry can find a different owner. Keep its explanation after
        // closing settings, without replacing an active shortcut on failure.
        if (bindings[action].error?.key === failure.key) updated[action] = { key: '', error: failure }
        return { id: action, text: globalWarning(failure) }
      }
      return {
        id,
        text: writing ? tr('Не удалось сохранить сочетание') : tr('Сочетание занято или недоступно'),
      }
    } finally {
      for (const action of ids) {
        const active = fromGlobal(registeredKey(action))
        const old = bindings[action].key
        if (active || (saved && changes[action] === '')) updated[action] = { key: active }
        else if (old) updated[action] = { key: '', error: { key: old, reason: 'unavailable' } }
      }
      setBindings(updated)
    }
  }
  return { ...bindings, bind, pending: desktop && !bindings }
}
