# Sci-fi audit fixes and verification

24 November 2026. Implements the confirmed findings from `audits/2026-11-24-scifi/AUDIT.md` under the user's approval to fix all.

## Implementation

| Finding | Change |
| --- | --- |
| S01: incompatible Story skill | Dedicated `skill-story-arc` validates selected premise, existing synopsis, structure, pacing and runtime, returning a typed synopsis. It no longer calls the Shot prompt synthesizer. |
| S02: destructive fallback | Story generation retains previous content on failure, shows a persistent error and supports retry. Successful attachment checks the original inputs and preserves the premise. Drafts flush before generation. |
| S03: Script timeout | Skill execution passes configurable task/provider budgets. Script defaults to 300 seconds; Story remains 180 seconds. Safe diagnostics include request ID, provider, budget, elapsed time and failure category. Shared feedback displays elapsed/budget and retry. Stop waiting detaches the client; shared cached provider work may continue, which the message explicitly explains. |
| S04: missing Shot subject | Copy/enrich resolves visual action and selected Story ancestry. Spoken Script dialogue is not substituted for visual action. Missing context is visible and blocks copying a generic production prompt. |
| S05: misleading coverage | Scene cards distinguish assigned graph Shots, timeline placements and ready media. Unplaced Shots remain visible. Memo comparisons include changed coverage and duration. |
| S06: Scene duration mismatch | Scene creation uses the inherited/project duration consistently. Scene edits update the canonical record. Existing conflicting graph copies normalize from the Scene record; absent legacy fields are not added merely on read. Explicit Shot plans remain unchanged. |
| S07: export duration | The dialog uses actual active Video frames/FPS, including zero for an empty Video, rather than the project target. |
| S08: obstructing inspector | Next-stage creation saves source drafts and dismisses the previous HUD. New-node placement reserves a full authoring card so its controls do not overlap existing cards. |
| S09: clipped generated source | New generation declares a full-frame root and avoids competing centering transforms. Validation samples start/middle/end and checks that root's geometry before caching/attachment. Intentionally offscreen children are allowed. Cache generation version advanced to avoid reusing older unchecked results. |
| S10: stale timeline | Production editing uses one controlled document for parent saves and child editing/playback, retaining undo/redo. Live Video sources are also sent to the preview, so adding a clip does not seek against an obsolete empty catalog. |
| R01: completion revision conflict | Motion actions remain gated until the completed job's project refresh is acknowledged. A delayed-refresh browser regression verifies this ordering. The original audit's second-tab conflict is not asserted to have a proven single-tab cause. |
| E01 / U01 | Empty workflow menus link to Settings and Take creation wording is truthful. Mood loading explicitly states that Continue skips the optional choice. No ComfyUI workflow or model installation was invented. |

Geometry validation establishes frame containment and catches the audited centering defect. It does not establish artistic quality or prove every animated frame is correct. Existing optimistic-concurrency protections remain.

## Automated verification

- TypeScript checks passed for server/client.
- Unit tests: **146 server + 26 client = 172 passed**.
- Complete browser run: **85/85 passed**.
- Subsequent visual inspection found a stale preview-catalog gap despite that passing run. After fixing it and strengthening the test to check actual decoded media and playback time, **10/10 affected browser tests passed**. These cover all five new regressions, assembly editing/delivery, audio, finishing and independent Videos. The full 85-test suite was not repeated after this final catalog follow-up.
- Final production build and Storybook build passed. Existing bundle-size warnings remain.
- Generation feedback has loading/failure stories in both themes; timeline screenshots were checked in both themes.
- `git diff --check` passed.

Controlled browser responses verify precise failure/retry and delayed-refresh behavior. Real local rendering verifies actual media; these tests do not substitute for a live model call.

## Real APIs and corrected artifact

The separate verification project `BxR5NnSW` used the supplied sci-fi idea and real Antigravity CLI calls through browser controls:

- Story arc: HTTP 200, approximately **29 seconds**, 180-second configured budget.
- Script: HTTP 200, approximately **115 seconds**, 300-second configured budget. Eight structured beats, dialogue and visual action persisted separately; no promotional CTA was added.

The original audited project's clipping was repaired through the application source editor. Original HTML was backed up in `audits/2026-11-24-scifi/fix-verification/original-generated-index.html`. Only the erroneous half-frame translation was removed from the flex-centered stage. The repaired native preview measures exactly `(0, 0, 720, 1280)`.

- Motion rerender and Video MP4 export succeeded.
- Corrected Video is H.264, **720×1280, 30 FPS, 5.000 seconds**, 724,871 bytes.
- Corrected file: `/Users/ankushjamdagani/Movies/VS_Projects/sci-fi_red_hat___browser_audit/assets/exports/98e34d7b-f98e-43e4-b767-8402f47e4baf.mp4`.
- Corrected DaVinci bundle succeeded with one five-second clip: `exports/davinci_1795536733396_qGrC` in that project. It includes FCPXML, EDL and managed media. Resolve itself was not launched.

This artifact is a repair and rerender of the previously generated source, not a claim that an untouched new Motion generation succeeded. Original audit images and prior output files remain available. A complete 30-second film was not generated.

## agy implementation review

**Pending explicit sharing approval.** Automatic approval review rejected the attempted transmission of the actual repository implementation patch to external `agy`, stating that a general request for review did not specifically authorize exporting that source-code payload. No workaround transmission was made.

The concrete local payload is prepared at `audits/2026-11-24-scifi/fix-verification/implementation.patch`. The earlier `agy` reports review the audit's diagnoses/proposed fixes; they are not reviews of this implementation. Tests and local verification above are complete independently of that blocked review.

Both app servers remain running on ports 3000 and 3030. Raw audit evidence remains untracked.
