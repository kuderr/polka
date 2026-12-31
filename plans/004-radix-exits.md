# 004 — Give Radix surfaces a real exit lifecycle

- **Status**: TODO
- **Commit**: 1eaa1eb (plus existing development changes)
- **Severity**: HIGH
- **Category**: Interruptibility, physicality and accessibility
- **Estimated scope**: Shelf/dialog CSS, sidebar CSS, settings CSS and motion regression tests

## Problem

`src/shelf.css:325–335` uses the same animation name on both states:

```css
[data-slot='dialog-overlay'][data-state='open'] { animation: mark-in 155ms ease; }
[data-slot='dialog-overlay'][data-state='closed'] { animation: mark-in 115ms ease reverse; }
[data-slot='dialog-content']:not(.mobile-drawer)[data-state='open'] { animation: dialog-in 200ms var(--out); }
[data-slot='dialog-content']:not(.mobile-drawer)[data-state='closed'] { animation: dialog-in 125ms ease-in reverse; }
```

`src/sidebar.css:112–116` repeats `slide-drawer`, and `src/settings.css:18–22` repeats `prefs-in`. Installed Radix Presence compares open/closed animation names (`node_modules/@radix-ui/react-presence/dist/index.mjs:83–95`); unchanged names cause immediate unmount. Changing duration or direction alone is not sufficient. `ease-in reverse` already reverses the timing curve and is not itself a slow-start bug.

## Target

Use distinct entrance and exit names, explicit exit endpoints and no reverse shorthand. Preserve the existing `--out` token and established entrance durations. Suggested exact endpoints/durations:

- Overlay `overlay-out`: opacity 1→0, 115 ms `var(--out)`.
- Centered dialog `dialog-out`: opacity 1→0; transform `translateY(0) scale(1)`→`translateY(3px) scale(.985)`, 125 ms `var(--out)`.
- Mobile drawer `drawer-out`: transform `translateX(0)`→`translateX(-100%)`, 170 ms `cubic-bezier(0.32, 0.72, 0, 1)` (drawer curve).
- Settings `prefs-out`: opacity 1→0; transform `translateX(0)`→`translateX(12px)`, 140 ms `var(--out)`.

Exclude `.preferences` as well as `.mobile-drawer` from generic centered dialog entrance/exit rules so side-panel-specific geometry wins independently of CSS import order. Do not change page-tab entrances here.

Closed surfaces should not remain pointer targets while their visual exit runs. Preserve Radix focus restoration, Escape, nested menus and scroll locks. Both reduced-motion sources must still remove movement; zero-duration close must unmount promptly. Do not reintroduce tooltip exit: its immediate dismissal is deliberate.

## Repo conventions to follow

Polka uses CSS/Radix, no motion library. Centered dialog origin is intentionally centered. Existing `Panels.tsx` delays release of prior panel for 160 ms; inspect but do not casually extend it or add another sleep. Preserve all accessibility and overlay management.

## Steps

1. Add distinct exit keyframes and wire state-specific names with the exact targets above.
2. Narrow the generic centered-dialog selectors to exclude preferences and mobile drawer. Verify computed animation names on all three kinds after a fresh build.
3. Apply closed-state non-interaction narrowly to outgoing dialog content/overlay/drawer; ensure rapid reopening restores it through state matching.
4. Add normal-motion browser regressions for actual outgoing presence, animation-name change, correct side-panel axis, pointer non-interaction, eventual unmount, closing during entry, rapid reopening and returning keyboard focus. Also test each reduced-motion source independently.
5. If the lifecycle correction exposes a pre-existing focus race, reproduce it and make the smallest supported correction; do not hide with unconditional timeouts or loosen focus/layout assertions.

## Boundaries

Do not change tooltip animation, established hover timings, installed packages, modal business logic or unrelated layouts. Coordinate `shelf.css` with plan 003: this plan owns only dialog/overlay lifecycle rules and exit keyframes. No private profile, publication or attribution.

## Verification

- Mechanical: frontend/core/docs checks, dedicated motion tests, UI/sidebar/context/sharing/shortcuts/card tests in Chromium, Firefox and WebKit using current embedded frontend.
- Feel check: close a centered modal, mobile drawer and settings; exits are shorter/softer than entrances, settings leave horizontally, no invisible blocking layer remains. Reopen during exit and confirm the last user action wins.
- Slow motion: verify actual exit frames remain mounted at 10% playback, not just a CSS declaration whose node immediately disappears. Keep buttons responsive during entry.
- Reduced motion: OS reduce/local off and OS normal/local on must close without positional animation or delayed focus traps.
- Done when browser evidence proves exit lifecycle and final overlay/focus correctness. Physical touch/assistive technology/native Windows remain separate checks.
