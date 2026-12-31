# 002 — Keep board motion responsive during repeated navigation

- **Status**: TODO
- **Commit**: 1eaa1eb (plus existing development changes)
- **Severity**: MEDIUM
- **Category**: Interruptibility, frequency and performance
- **Estimated scope**: Canvas, optional small camera helper, board CSS and focused tests

## Problem

`src/board/Canvas.tsx:486` starts every zoom step from the intermediate rendered zoom:

```ts
function zoomBy(n: number) {
  const z = flow.getZoom()
  void flow.zoomTo(n ? z * (n > 0 ? 1.24 : 1 / 1.24) : 1, { duration: motion() })
}
```

Rapid commands lose intended increments. `reveal()` at line 200 ignores the boolean completion result of `setViewport` before calling `focusCanvas`. The installed XYFlow implementation resolves false on interruption. Initial fit at line 733 animates from an arbitrary initial camera. Every `.board-block` also has `animation: mark-in 0.15s ease` (`src/board/board.css:190`), replaying when virtualized existing nodes remount.

Focus opacity in `src/board/boardView.css:40` changes abruptly. Moving the graph nodes would undermine pointer stability; a bounded opacity transition can explain the change without moving cards.

## Target

- Preserve the current 225 ms camera duration and reduced-motion duration zero. Explicit navigation remains interruptible. Do not add camera movement to following a root, search previews, keyboard viewport corrections or Back's instant restoration.
- Accumulate repeated zoom steps against the pending intended target, clamped to existing `minZoom = 0.001`, `maxZoom = 3.5`. Clear the target on real gestures and unrelated camera commands. A pending old completion must not clear a newer target.
- Only a successfully completed, still-current reveal may request DOM focus. A newer camera command or real gesture invalidates the reveal. Protect dialogs, editors and newer control focus.
- Make initial unsaved-camera fit instant.
- Remove unconditional block mount fades. Existing content revealed by hide or virtualization should already be legible.
- For small boards only (existing threshold 400), transition wrapper/node/edge-label opacity for 160 ms using the existing `var(--out)` curve, which is `cubic-bezier(0.2, 0.82, 0.22, 1)`. Do not transition transforms, positions, sizes or visibility. Hide must take effect immediately. Large boards do not gain per-node transition work.

## Repo conventions to follow

`src/Motion.tsx:5` implements `reduced()` as local `.reduce` OR OS preference. Existing global CSS disables CSS transitions in either reduced mode. Keep the established curve; do not add a motion dependency or broad token rewrite. React Flow already supports interruption; do not replace its camera engine without concrete need. Inspect installed code rather than assuming zero-duration setViewport interrupts an existing D3 transition.

## Steps

1. Add small ref-based request/target tracking around existing camera entry points. Keep successful completion distinguishable from interrupted or superseded work.
2. Use pending target for repeated zoom; reset on fit, restore, reveal and real movement. Preserve camera anchor and existing image-detail refresh.
3. Check reveal's resolved completion flag and request identity before calling `focusCanvas`.
4. Change only initial fit to `fit(undefined, true)` or equivalent existing signature.
5. Remove `.board-block` mount animation. Add a small-board class on the canvas and scoped 160 ms opacity transitions to focus mask wrappers and edge labels. No transition on React Flow transforms.
6. Add focused tests for rapid zoom increments, reverse zoom, stale reveal completion, manual pan cancellation, instant initial positioning, Focus opacity interruption and reduced settings. Keep tests near a minute each; separate functional matrix from quiet timing.

## Boundaries

Owned with plan 001 by one board executor because both edit Canvas and board CSS. No alternate camera library, dependencies, scene mutations, overview refactor, tooltip exit animation, performance claims without measurements, personal library or publishing.

## Verification

- Mechanical: frontend/type build and core tests; board Focus, search, directions, links, hotkeys, context and images in all three engines on fresh profiles and current embedded assets.
- Feel check: five quick plus presses must equal five deliberate increments, not one; plus then minus must retarget without snapping. Interrupt a distant-neighbor reveal with a pan or another control; no late focus steal. Focus A→D→F must keep the camera stationary.
- Slow motion: inspect opacity retargeting at 10%; no restarting from invisible and no node position tween during drag. Virtualized existing nodes must not fade in during pan.
- Reduced motion: check OS reduce/local off and OS normal/local on. No positional camera interpolation should be requested by commands in either case. Record any mid-flight settings limitation honestly.
- Done when camera/selection regressions pass and large-board paths add no unbounded per-node animation work.
