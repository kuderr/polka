---
name: polka-ui
description: Work on Polka’s React and shadcn/ui interface, including sidebar menus, Shelf, Gallery, List, boards, keyboard focus, shortcuts and study mode.
---

# Polka interface

Check the workflow against sections 1–3 of [SPEC.md](../../../SPEC.md). Use a single input for links and text. Make the folder and title optional. Prefer controls near the items they affect, short labels and one primary action per view. Make frequent actions available through the keyboard and an accessible menu. Restore focus when a panel closes.

**Shelf**, **Gallery** and **List** share selection in the development build. Entering or leaving Board clears the shelf selection. Check both direct navigation and keyboard switching. A study plan stores references to cards and maintains its own order. Completing a step leaves the original card unchanged. Remember the selected view on the device. Clear IDs from the previous library when switching servers.

For boards, keep the camera, Focus and dim/hide state separate from the saved scene. Check `F`, `Shift+F` and `Esc` with a selection, a connector and an open menu. Confirm Tab skips hidden or dimmed blocks and that exit restores the camera. Test a nested tree row using the ellipsis, right-click and `Shift+F10`. Verify the drawer stays visible, the whole menu is reachable and the action targets the correct row. Include a resized desktop drawer and the mobile overlay.

Register shortcuts and conflicts in `src/shortcuts.ts`. Respect remaps, disabled commands, text editing, IME composition and dialogs. Check the physical keys under two layouts and verify the corresponding menu command. Run the relevant `test:shortcuts`, `test:context`, `test:shelf` and `test:boards` scripts against a freshly built test server.

For interaction examples, follow the direct links to 21ar/open-ui in [SPEC.md](../../../SPEC.md). Adapt the interaction principles while preserving Polka’s hierarchy. Test the workflow with the keyboard, in light and dark themes and at widths of 360 and 1,280 pixels. Check keyboard focus and reduced motion.
