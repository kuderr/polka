---
name: polka-ui
description: Work on Polka’s React and shadcn/ui interface, including project navigation, cards, grid and list views, and study mode.
---

# Polka interface

Check the workflow against sections 1 and 2 of [SPEC.md](../../../SPEC.md). Use a single input for links and text. Make the folder and title optional. Prefer controls near the items they affect, short labels and one primary action per view. Make frequent actions available through the keyboard and an accessible menu. Restore focus when a panel closes.

**Shelf** and **List** share the same selection, search and current folder. A study plan stores references to cards and maintains its own order. Completing a step leaves the original card unchanged. Remember the selected view on the device. Clear IDs from the previous library when switching servers.

For interaction examples, follow the direct links to 21ar/open-ui in [SPEC.md](../../../SPEC.md). Adapt the interaction principles while preserving Polka’s hierarchy. Test the workflow with the keyboard, in light and dark themes and at widths of 360 and 1,280 pixels. Typing in an input field must never trigger global UI commands. Run the build and the relevant UI test scenario.
