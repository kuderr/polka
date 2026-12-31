# 001 — Follow visible cards outside the current Focus branch

- **Status**: TODO
- **Commit**: 1eaa1eb (plus the existing uncommitted development tree)
- **Severity**: HIGH
- **Category**: Purpose, interaction and accessibility
- **Estimated scope**: Canvas, view projection, block rendering, board CSS, Focus tests and specification

## Problem

`src/board/useBoardView.ts:35` applies the same exclusion to dim and hide:

```ts
const excluded = { hidden: hide, selected: false, selectable: false, focusable: false }
```

Outside nodes additionally receive `domAttributes: { 'aria-hidden': true, inert: true }`. `src/board/boardView.css:40` sets `pointer-events: none !important` on them and descendants. `follow()` at line 157 rejects any ID outside `branch.nodes`. This implements the old specification but prevents the requested navigation to unrelated visible cards.

## Target

In active Focus with dim mode, an outside card within the active direction scope can become the sole root through a plain primary click/tap or deliberate keyboard activation. Recompute the same depth immediately without fitting the camera, writing the board, advancing its version or replacing the original exit snapshot. An isolated card is a valid root. Hide and direction exclusion remain noninteractive.

Give the new target a distinct class rather than weakening `.outside-focus` globally. Keep outside connectors noninteractive. Outside descendants (progress, links, badges, handles, editors) must not perform their normal actions or accidentally refocus. Expose the root-navigation target accessibly; do not put disabled descendants in Tab order. A wrapper that is focusable but not ordinarily selectable, with inert child content, is acceptable. Do not implement selection-on-Tab: only deliberate Space activation follows. Existing in-branch activation behavior stays intact.

Do not turn a drag or pan starting over an outside card into a follow action. Track pointer travel for the outside path, because its `draggable: false` means `onNodeDragStart` alone cannot detect it. Reject modifiers, non-primary buttons, double clicks, editors, overlays, non-select tools and active search. Preserve Space-as-pan and programmatic-fit guards.

## Repo conventions to follow

- View state belongs in `useBoardView`; selection uses `g.select` and never `doc.edit`.
- `Canvas.tsx:793` already guards in-branch clicks; extend the path narrowly.
- `focusArea` already supports arbitrary existing roots. Do not alter its undirected graph semantics.
- Russian source keys in `tr`, English repository documentation. No new dependency.

## Steps

1. Add a separate dim-Focus target projection for outside cards in the current scope. Do not expose nodes excluded by direction-only filtering.
2. Change `follow` to select and install a valid outside root atomically; preserve the original camera/selection snapshot and options.
3. Implement a shielded card body and wrapper keyboard behavior without enabling progress, handles, editing, board links or bulk outside selection.
4. Extend pointer travel cancellation and current guards; do not use capture to preempt descendants' own actions indiscriminately.
5. Update `tests/board-focus.mjs` helper to distinguish activatable outside cards from blocked outside connectors and hidden nodes. Cover A→D/E→isolated F, selection/root/count, stable camera, all depths, exit restoration, touch, modified click, right-click, pan/short drag and hidden-target exclusion. Preserve document equality and existing regressions.
6. Update the contradictory Focus clauses in `SPEC.md`, `.agents/skills/polka-ui/SKILL.md` and `docs/PREVIEW.md` to match the implemented keyboard policy precisely.

## Boundaries

No board schema, persistence, API, overview editing, direction switching, new translations without need, package changes, personal profiles, publication or attribution. Preserve all pre-existing tracked and untracked changes. Source is ahead of HEAD; work from the current development tree, not a clean checkout of HEAD.

## Verification

- Mechanical: `npm run build`, `npm run test:core`, then `node tests/board-focus.mjs` and relevant board/hotkey/direction/context cases against a rebuilt isolated server in Chromium, Firefox and WebKit.
- Feel check: normal motion, Focus A then click dim D then isolated F, keeping each card under the pointer; confirm no auto-fit. Repeat using touch and keyboard. Drag from D instead of clicking: pan may occur, root must stay A. Hide mode must not expose a target.
- Slow motion: inspect a switch at 10% playback; interaction changes immediately, no delayed selection or late camera jump.
- Reduced motion: test OS and local preference independently; all root and selected states remain visible.
- Done when saved board contents/version are unchanged and the complete regression matrix reports actual results, including failures.
