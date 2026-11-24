# Birthday audit fix verification

Verified on 24 November 2026. The original audit and its media evidence are preserved separately. This records application changes and distinguishes controlled regression tests from real provider results.

| Finding | Result |
| --- | --- |
| B01: story directions fail | Added task/provider budgets, request IDs, elapsed time and categorized errors. The original browser failure's root cause remains unproven. A real Antigravity API request returned directions; a real Codex request timed out at the configured 180-second limit. |
| B02: wizard recovery | Persistent failure details, retry and custom-story continuation preserve the brief and selections. Desktop/mobile browser coverage passes. |
| B03: autosave/generation race | Drafts flush before generation; attachment checks relevant input identity and preserves unrelated edits. Conflict recovery retains generated results. |
| B04: marketing hooks | Prompts honor the narrative thesis and sincere tone. Real birthday hooks retained ten years of friendship and two years of marriage. |
| B05: obsolete revision | A browser test confirms the next Story creation sends the revision acknowledged by the generation response, without reload. |
| B06: unsolicited CTA | Removed the implicit “Follow for more” default. No CTA field was added. |
| B07: script fields | Spoken dialogue and visual action have separate canonical persistence and migration. Reopening and downstream consumers use the correct fields. |
| B08: invented format/data | Shot overrides, measured Take metadata and configured-versus-rendered Motion settings replace literals. Timeline cards and the Video HUD show actual placements, settings and missing/outdated source counts. Simulated Video transport was removed. |
| B09: nonexistent style reference | Only validated, contained project image references appear in copyable prompts. Missing references omit the flag. |
| B10: Motion timeout | Motion uses a configurable 600-second default, compact planning input, cancellation and completed-result reuse. A killed CLI process restarts; it cannot resume mid-process. Generated web source is checked before caching/attachment. |
| B11: prompt disclosure | Timeout/provider errors omit raw arguments and prompts; short diagnostics identify provider, request/job, category and timing. |
| B12: misleading export recovery | Preflight distinguishes missing Video, placements, selected Takes and media. Recovery opens or creates Video without adding duplicate Scenes. |
| B13: preview reflow | The iframe keeps native composition dimensions and scales as a whole. Browser checks at three dock widths preserve viewport, typography and position. |
| B14: Motion absent from Video | Current rendered Motion Takes and masters connect/place directly as video media. Real preparation, reload and export pass. Stale/missing output is rejected while existing placements remain. |
| R01: Previs canvas crash | Previs receives the shared node data contract; canvas creation, configuration and persistence are covered. |

An additional regression found during verification was fixed: the preview source catalog now survives timing-only edits, while source-file changes still invalidate it. Scene duration inputs also preserve zero as an invalid recoverable draft instead of silently converting it to one second.

## Automated checks

- `npm run check`: server and client TypeScript passed.
- `npm test`: 143 server and 26 client tests passed.
- `npm run build`: server/client production builds passed.
- `npm run build-storybook`: passed; affected shared components include both themes.
- Complete Playwright run: 78 of 80 passed before the final two corrections (restored HUD formatter and named Shot recovery). Both failures passed in a focused 12-of-12 rerun that also covered missing Motion output. After the final HUD theme adjustment, all 11 affected browser checks passed again. A second complete 80-test run was not performed.

Browser tests cover controlled responses and actual local media rendering; they are not evidence that every live provider call succeeds. Legacy tests were updated to current HUD controls and direct Motion-to-Video behavior. The canvas test now verifies the current Previs camera-plan persistence rather than a removed layout-generation UI.

## Real provider and media checks

A separate temporary project was used; the original birthday project and its recovered 30-second voiced film were preserved.

- Real Antigravity story directions, hooks and Script generation succeeded. Script output persisted spoken and visual fields separately and did not append a social CTA.
- Real Codex story generation returned a structured timeout after approximately 180 seconds. Increasing a budget is not a provider success guarantee.
- Real Antigravity Motion generation completed within its 600-second budget. Its generated source had a Canvas `lineTo` call missing the second argument, which failed at later render frames. This exposed the need for source validation; the added regression reproduces this failure and confirms preservation/cleanup.
- The temporary generated source was manually repaired by adding the missing `cy` argument. Only after this repair did real Motion render, direct Video placement, Video MP4 export and DaVinci bundle export succeed. This is a repaired-source delivery check, not an untouched model-generation pass.
- Both resulting MP4 files were probed as H.264, 720 × 1280, 30 FPS and 5.000 seconds, matching the Shot's configured five-second duration. This smoke test is not a replacement for the original 30-second film.

An additional live browser wizard submission was not executed: automatic approval review rejected sending the personal birthday brief to the configured external engine without specific authorization. Local wizard success, failure, retry, reload and manual-recovery paths are covered by browser regression tests. The original B01 failure remains unattributed.
