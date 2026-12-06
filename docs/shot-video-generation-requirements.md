# Shot video generation requirements

The pipeline is a sequence of directing decisions. Each step refines a particular aspect of the film. The Shot node owns generation of the moving performance, using the approved decisions upstream. This applies equally to a boy walking home in silence and to a scene with spoken dialogue, pauses, and matched action.

| Stage | Contribution to the Shot |
| --- | --- |
| Idea and Story | Dramatic intent, what changes in the scene, mood, and the emotional payoff |
| Script and Scene | Ordered action beats, relevant lines, delivery, pauses, environmental sound cues, staging, and continuity |
| Assets and Visual Look | Identified cast, wardrobe, props, locations, asset versions, palette, texture, and lighting |
| Voice and Sound | Selected dialogue takes and timing guides when needed, including an explicit wordless direction. Editorial score, ambience, and effects live on their timeline tracks. |
| Storyboard | Framing, visual intent, composition, and role-labeled reference images |
| Approved Previs | Blocking, camera angle and movement, timing, and a rehearsal video when the selected model accepts motion references |
| Shot | Review the assembled direction, adjust shot-local decisions, generate moving footage, compare takes, and send a selected take to the edit |

## Generation workflow

1. Compile the saved upstream decisions into an editable shot brief with source links and a pinned approved Previs revision. Distinguish shot-local overrides from inherited values.
2. Select a provider, model, or workflow. Settings owns connections, defaults, and availability. The Shot owns creative inputs and the generation request.
3. Preview what will be sent. Show which inputs are applied directly, which are translated into prompt instructions, and which the selected workflow cannot use. Show requested and supported duration and format, media going to a cloud provider, and estimated cost when available.
4. Preserve the exact submitted inputs and asset versions with the take. Track progress, failures, retries, and recovery consistently across providers. Keep completed takes independently auditionable.
5. Apply a take to a chosen timeline placement explicitly. Keep previous media playing until replacement is ready. Preserve trim, audio, and edit decisions wherever the new take fits. Ask before changing an existing edit to fit a shorter take.

ComfyUI is the first adapter. Its current mappings cover a prompt, one image reference, and optional parameters. Expand capability mapping for multiple role-labeled references, start and end frames, motion or camera guides, and optional audio. Higgsfield MCP through the Claude API is a candidate second adapter. Validate account authorization, uploads, credit estimates, submission, recovery, download, and local attachment against that integration. Direct provider APIs can implement the same request and job contract. Imported video continues to be a first-class take.

Acceptance scenario: from a saved school-gate storyboard and approved Previs, generate a take in which Eli actually walks through the gate, the pinwheel reacts to the breeze, and he takes the directed pause. In a second scenario, pass a selected dialogue take and its delivery timing to a workflow that supports audio conditioning. A provider without that capability should show the limitation before submission.
