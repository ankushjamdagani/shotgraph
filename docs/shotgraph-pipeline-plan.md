# Shotgraph pipeline implementation plan

The workflow acceptance project is *The Way Home*. Eli steps out of school, rescues his pinwheel, then reaches his mother's front door. The first production milestone is one rendered take showing actual action at the gate. An animatic is a separate rehearsal output.

| Order | Work | Acceptance |
| --- | --- | --- |
| 1 | Isolate new-project transport and reconcile screenplay, storyboard, and timeline projections by stable identities. | Create twice after correcting a destination conflict. Revise a spoken draft to a wordless film in one session. Unedited placeholders follow the saved plan. Trimmed, reordered, placed, or deleted editorial content keeps its intent. |
| 2 | Improve guided creation and handoffs. Show project target, scene budget, panel length, and cut length in context. Put the next action at the point of work. Offer manual screenplay drafting and clear wizard recovery. | A user can start fresh or resume, create a script without waiting on AI, and reach an approved Shot from a saved panel. |
| 3 | Assemble and review one saved Shot generation brief. Include story intent, scene action, dialogue delivery and pauses, asset versions, look and mood, storyboard references and approved rehearsal. | A director can see each value and its source, edit shot-local choices, and predict what the selected model will receive. Project and timeline timing remain distinct. |
| 4 | Move ComfyUI behind a provider-neutral contract and prove the contract with a Higgsfield integration. Capabilities govern settings and text, images, motion and audio inputs. Persist input and provider job identity at submission, support recovery, and attach normalized output as a take. | A supported input is mapped or clearly shown as prompt guidance. Unsupported inputs, uploads, output limits and known cost are visible before submission. Provider retry never overwrites the current cut or charges twice without an explicit new attempt. |
| 5 | Validate the workflow from brief to actual moving performance using a configured provider. | Generate and audition a school-gate take, explicitly place it, and verify preview and export. Repeat with dialogue delivery and pauses on a provider that accepts them. |

Use deterministic fixture and mock-provider tests before running any live generation. Confirm Higgsfield authentication, upload, job recovery, and media delivery independently before committing to that connector as the reference implementation.

## Handoff

The work is in the current working tree. No implementation commits were created in this turn. Preserve the unrelated README, audits, and other existing working changes.

### Agy review and implementation

Agy reviewed the plan from an isolated temporary directory with only the plan text. Its review moved the duration and editorial ownership model into the first phase and called out preserving explicit deletions, protecting pinned media, freezing provenance at submission, and verifying provider recovery. Agy also implemented a placement-edit detector against a synthetic TypeScript contract. The production integration adapts its comparison and order-detection approach in `server/src/services/filmPlacementEdits.ts`. No repository files were sent to agy.

### Code in place

- `client/src/services/api.ts` isolates global creation from per-project conflict state. `client/src/App.tsx` now synchronizes the revision observed over the project socket when the local editor is clean.
- `server/src/services/filmTimeline.ts`, `filmPlacementEdits.ts`, and `assembly.ts` reconcile untouched screenplay and panel projections. A server-owned edit list protects trims, source changes, reorders, and deletion tombstones. This does not require a migration.
- The wizard offers Start fresh and Resume draft, a named empty-project review, a manual story fallback, and persists tone, pace, format, and frame rate. Script offers Write first scene. The next Previs action is on the panel row. The timeline shows project target and actual cut length. Mood suggestions can run before Story generation.
- Shot has a primary Generate Shot action and an editable saved brief. The Shot owns its action and which screenplay beats are in scope. The screenplay still owns the dialogue, cues, and silences, and the Voice node owns delivery direction. The brief uses those values in screenplay order.
- The Shot video routes handle review, submission, latest-job recovery, status, cancellation, and attachment through the ComfyUI adapter. A changed request requires a fresh review. Jobs freeze the brief, asset snapshots, rehearsal, and reference hash at submission. Attachment is idempotent. Placing a take fills its existing Shot slot when present, with a duration no longer than the media.
- ComfyUI accepts text-to-video workflows and workflows with a mapped image input. The generation review shows applied parameters and unsupported bindings. Selected performance and most creative direction are prompt text, with no guarantee of precise motion or synchronized dialogue.

### Verification and next steps

- TypeScript passed. The full unit run passed 230 server and 25 client tests. All 13 targeted Chromium tests passed. The ComfyUI test verified saving brief edits, passing selected dialogue and pauses in screenplay order, stale review rejection, mock job recovery, idempotent attachment, and previewing the take in the existing timeline slot.
- The wizard browser checks cover the current seven-stage flow, draft restore, retry, manual fallback, and creation conflicts. Review protected blank spans and downstream absolute audio when picture durations ripple.
- Extend the workflow configuration to map multiple reference roles, motion conditioning, and audio when a provider accepts them. Show measured output timing and known expense where supported. Differentiate still placeholders, rehearsals, imported takes, and generated performance in review.
- Verify the Higgsfield MCP connection, authorized asset upload, job recovery, and media delivery before implementing a second adapter. The configured local ComfyUI endpoint was unreachable during verification. The managed runtime is installed but its model directory has no video weights. No live provider run was completed.
- Complete the school-gate benchmark with actual moving performance, audition, explicit timeline placement, and MP4 export. The existing Frontend Cut is a diagnostic project. The earlier completed export is an animatic with animated stills. See the frontend audit and the separate Shot generation requirements.
