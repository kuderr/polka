# Motion implementation plans

Plans target commit `1eaa1eb` plus the current uncommitted development tree. They are local implementation references, not evidence that checks have passed.

| Order | Plan | Severity | Status |
| --- | --- | --- | --- |
| 1 | [Follow outside cards](001-focus-outside-cards.md) | HIGH | TODO |
| 2 | [Responsive board motion](002-board-motion.md) | MEDIUM | TODO |
| 3 | [Stable shelf motion](003-shelf-motion.md) | HIGH | TODO |
| 4 | [Radix exit lifecycle](004-radix-exits.md) | HIGH | TODO |

One executor owns plans 001–002 because they share Canvas and board styles. Plan 003 can run in parallel with 001–002. Plan 004 can also run independently but shares `shelf.css` with 003: use only the explicitly disjoint sections. A single integration pass builds and tests the combined result. Existing personal handoffs and local QA files must not be published. No merge or release is authorized; the user authorized pushing the verified work branch and updating draft PR #1 after completion.
