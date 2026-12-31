# 003 — Stop replaying shelf entrances while typing

- **Status**: TODO
- **Commit**: 1eaa1eb (plus existing development changes)
- **Severity**: HIGH
- **Category**: Frequency, interruptibility and accessibility
- **Estimated scope**: MotionGrid, shelf CSS and a dedicated browser regression

## Problem

`src/views.tsx:661–674` includes the query in MotionGrid's location. `src/Motion.tsx:156` then keys its DOM root by location:

```tsx
key={this.props.location + mode}
```

`src/shelf.css:5–11` applies a 185 ms `surface-in` to `.mat-grid`, `.mat-list`, `.study`, `.quick-search`, `.empty` and `.folder-bar`. Each search edit therefore remounts retained results and replays their surface entrance and image entrance. These are frequent actions, not occasional arrivals.

`src/Motion.tsx:73` also cancels active card animations before calculating the next frames. Snapshot stores geometry but not current opacity, so successive updates can snap an entering card to opacity one. Ghost exits are detached into `document.body` without component-level unmount cleanup.

## Target

Keep the existing visible-card-only FLIP architecture, no new library. Frequent query edits, keyboard navigation, view changes and virtual-window changes must not animate the whole result surface. Preserve the same retained material DOM across query edits where possible; keep Gallery/list/grid identity appropriately separate. Do not change the `location` passed to `useCardWindow`, whose scroll/focus reset semantics must stay intact.

Remove the shared `surface-in` entrance from `.mat-grid`, `.mat-list`, `.study`, `.quick-search` and `.empty`; retain any justified occasional `.folder-bar` entrance. MotionGrid still skips geometry animation across a location/window/mode change. Cancel stale component-owned animations and ghosts when these boundaries change or on unmount.

For an ongoing card animation, capture its current opacity before cancellation and continue toward opacity one from that value; FLIP geometry already snapshots rendered bounds. Keep existing durations (210 ms addition, 245 ms layout, 200 ms content update, 145 ms exit) and exact established WAAPI curve `cubic-bezier(.2,.82,.22,1)`. Do not add stagger. Stop running component-owned WAAPI transforms/ghosts if either reduced-motion source becomes active, without triggering React re-renders every frame.

## Repo conventions to follow

`Motion.tsx` skips offscreen cards, Gallery, virtual-window changes and reduced motion. Ghosts are inert and aria-hidden and strip controls/IDs. `useCardWindow` intentionally measures untransformed rows. Preserve those rules and mocked clipboard/isolate-only testing.

## Steps

1. Separate DOM-root identity from the search/location invalidation key. Keep mode-dependent remount if required; retain keyed child identity. Do not edit view/location computation unless a regression demonstrates necessity.
2. Narrow the CSS surface entrance selector as above.
3. Track component-owned active animations/ghost cleanup; cancel them on unmount and invalidation. Snapshot opacity for continuation of active fades. Do not add layout reads on drag or selection-only renders.
4. Observe OS and app reduced-motion changes, with teardown. When enabled, cancel this component's running animations and remove exit ghosts. No global cancellation of unrelated elements.
5. Add a deterministic dedicated browser regression using synthetic cards with normal motion: retained result identity while typing, no root entrance, rapid successive additions/edits, no leaked ghosts after navigation, reduced-motion source matrix and normal final selection/focus.

## Boundaries

Only `src/Motion.tsx`, the surface-entrance block of `src/shelf.css` and a new dedicated test file belong to this plan. Do not edit `useCardWindow`, card layout, APIs, package scripts, global timing tokens, Radix lifecycle blocks or personal profiles. Coordinate shelf.css with plan 004 by editing disjoint sections only. No publishing or attribution.

## Verification

- Mechanical: frontend build/core; shelf, context, scroll, inbox keyboard, gallery, shortcuts and relevant card tests in the final browser matrix.
- Feel check: type and erase a query rapidly; retained images/text stay readable rather than dipping to zero opacity. Add two items in quick succession; existing motion continues without a jump. Navigate away during an exit: no inert ghost remains on the new page.
- Slow motion: observe repeated updates at 10%; only affected visible cards move, from their current rendered state.
- Reduced motion: independently enable OS preference and `.reduce` while an animation runs; transforms stop and controls remain usable.
- Done when regressions protect actual DOM/motion behavior, not just a fixed timeout, and virtualized list/gallery tests retain their semantics.
