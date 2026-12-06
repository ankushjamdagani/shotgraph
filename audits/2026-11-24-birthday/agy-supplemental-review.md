### Executive Assessment: Evidence, Hypotheses & Revision Safety

The audit accurately separates source-verified defects from unverified hypotheses. Proposed fixes for **B03**, **B05**, and **B07** are essential for revision and data safety: they resolve silent server-client de-synchronization, lockouts, and text field corruption. Downstream pipeline stages must remain unverified until real provider execution and integration gates pass.

---

### Item-by-Item Verdicts

* **B01 — Story Directions Timeout / Failure**
  * **Status:** *Hypothesis.* A 55.2-second API response against a 60-second budget suggests latency risk, but browser-side network termination, CORS, or payload rejection remain unproven.
  * **Verdict & Revisions:** Accept proposed diagnostics. Do not alter timeouts or substitute mock stories until client-side error telemetry and status codes are captured.

* **B02 — Missing Manual Recovery in Empty State**
  * **Status:** *Proven.* Source confirms `NewProjectWizard.tsx` gates manual inputs behind non-empty variations and drops error details into ephemeral toasts.
  * **Verdict & Revisions:** Accept fix. Unconditionally exposing the custom-story editor and persistent inline error details restores user control with zero data risk.

* **B03 — Autosave / Generation Race Condition**
  * **Status:** *Proven.* Long model execution snapshots stale project state; an intervening HUD autosave advances the revision, causing the skill completion write to be rejected.
  * **Verdict & Revisions:** Accept fix with revision. Flushing HUD drafts prior to execution prevents the race. However, post-execution reconciliation must strictly target generated field keys and must reject, rather than silently merge, if the target fields were concurrently modified by the user.

* **B04 — Inverted Tone & Missing Narrative Thesis**
  * **Status:** *Proven.* `IdeaFloatingHud.tsx` explicitly maps `conversational` to `contrarian`, omits `thesisText` from the payload, and defaults to marketing personas.
  * **Verdict & Revisions:** Accept fix. Wiring `thesisText`, remapping conversational tone, and introducing personal/family audience presets corrects prompt intent safely.

* **B05 — Obsolete Client Revision After Skill Execution**
  * **Status:** *Proven.* `/api/skills/execute` commits a new revision to storage but returns `{ success, result, cached }` without the updated project entity, leaving the client's revision map stale and blocking subsequent writes.
  * **Verdict & Revisions:** Accept fix. This is critical for revision safety. `/api/skills/execute` must return the updated `revision` and project snapshot, feeding directly into the client’s acknowledged-save handler.

* **B06 — Injected Social CTA in Personal Scripts**
  * **Status:** *Proven.* `ScriptwriterInputSchema` defaults missing `callToAction` to `Follow for more`, which the prompt unconditionally enforces.
  * **Verdict & Revisions:** Accept fix. Make CTA optional/empty by default and infer personal/narrative intent from project format to ensure prompt adherence.

* **B07 — Dialogue / Visual Action Persistence Mismatch**
  * **Status:** *Proven.* Critical data-path defect. Server attachment writes spoken dialogue to `node.artifacts.textContent`, while `ScriptFloatingHud` initializes dialogue from `node.prompt` and visual action from `node.artifacts.textContent`.
  * **Verdict & Revisions:** Accept fix. Establish explicit canonical keys for spoken dialogue vs. visual action. *Revision:* Existing project migration must inspect `textContent` to detect misplaced dialogue before remapping, preventing accidental overwrites of existing visual directions.

* **B08 — Hard-Coded Ratio & Premature Take Telemetry**
  * **Status:** *Proven.* `CustomVersionNode.tsx` hard-codes literal strings (`2.39:1`, `4K PRORES`, `60 FPS`), while `ShotFloatingHud` pollutes stored values with display labels (`9:16 Vertical`).
  * **Verdict & Revisions:** Accept fix. Decouple display labels from canonical enum values; display "No source" until probed media metadata exists.

* **B09 — Hard-Coded Default Style Reference**
  * **Status:** *Proven.* `ShotFloatingHud.tsx` and `TakeFloatingHud.tsx` unconditionally inject `--sref assets/library/anya/three_quarter.png`.
  * **Verdict & Revisions:** Accept fix. Guard reference flags to emit only when verified assets are explicitly linked to the scene.

* **R01 — Previs Node Canvas Crash**
  * **Status:** *Proven.* `SpatialDirectorCanvas.tsx` maps Previs to `customVersion` without satisfying the required `data.node` contract.
  * **Verdict & Revisions:** Accept audit correction. Reject superficial optional chaining (`node?.storyboardPanels`); supply the full typed `CustomVersionNode` data contract. Verify by running the entire E2E suite (`review-fixes.spec.ts`), not an isolated grep filter.
