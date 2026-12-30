import { useSyncExternalStore } from 'react'
import { Check, Palette } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from './i18n.ts'
import { themePreference, watchTheme, chooseTheme } from './theme'

// Tiny shelf previews stay legible in either theme, including the split sample.
function ShelfSample({ night }: { night: boolean }) {
  const panel = night ? '#282b2e' : '#eff1f1'
  const ink = night ? '#747a7c' : '#c7cece'
  return (
    <svg aria-hidden className="size-full" viewBox="0 0 120 58" fill="none" preserveAspectRatio="none">
      <path fill={night ? '#181a1c' : '#fff'} d="M0 0h120v58H0z" />
      <path fill={panel} d="M0 0h120v11H0zM0 11h29v47H0z" />
      <path stroke={night ? '#b7c0bf' : '#6e7877'} strokeWidth="2" d="M6 3v5m4-5v5m4-5 2 5" />
      <rect x="101" y="3" width="13" height="5" rx="2" fill={night ? '#cdd5d2' : '#4d5754'} />
      <path
        stroke={ink}
        strokeWidth="2.5"
        strokeLinecap="round"
        d="M7 20h15M7 27h10M7 34h13M37 50h22M78 50h18"
      />
      <rect x="36" y="18" width="35" height="25" rx="3.5" fill={night ? '#467967' : '#a9d8bd'} />
      <rect x="77" y="18" width="36" height="25" rx="3.5" fill={night ? '#756448' : '#ebd6b7'} />
    </svg>
  )
}

export function ThemePicker() {
  const current = useSyncExternalStore(watchTheme, themePreference)
  return (
    <fieldset className="theme-pref">
      <legend>
        <Palette aria-hidden />
        {tr('Тема')}
      </legend>
      <div className="theme-picker">
        {(
          [
            ['system', tr('Системная')],
            ['light', tr('Светлая')],
            ['dark', tr('Тёмная')],
          ] as const
        ).map(([value, label]) => (
          <Button
            type="button"
            variant="ghost"
            key={value}
            aria-pressed={value === current}
            onClick={() => chooseTheme(value)}
          >
            <span className="theme-sample" aria-hidden>
              <ShelfSample night={value === 'dark'} />
              {value === 'system' && <ShelfSample night />}
              {value === current && (
                <span className="theme-check">
                  <Check aria-hidden strokeWidth={3} />
                </span>
              )}
            </span>
            {label}
          </Button>
        ))}
      </div>
    </fieldset>
  )
}
