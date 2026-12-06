Here is the review of each error reason and proposed fix:

**1. Story Generate Arc 500 (Contract Mismatch)**
* **Supported.**
* **Correction:** The caller erroneously targets the shot synthesizer with an incompatible payload (`userIntent`, `stage`) and mismatched schema expectations (`prompt` vs `finalPrompt`). Creating a dedicated, typed story-arc endpoint/skill using selected story context directly resolves the contract mismatch instead of patching field names.

**2. Destructive Fallback on Catch**
* **Supported.**
* **Correction:** Silently overwriting custom synopsis with generic three-act structure under a success toast corrupts user state. Preserve existing synopsis text on failure, display clear error/retry UI, and require explicit user confirmation before applying local fallback templates.

**3. Script Draft 500 (120s Timeout)**
* **Supported.**
* **Correction:** The generic AGY 120s default cuts off long script drafts. Explicitly pass task-specific timeout budgets via skill context alongside structured error handling (elapsed duration, cancel, retry). Keep underlying provider performance unconfirmed, as Motion status remains pending.

**4. Generic Shot Prompts Lacking Subject Details**
* **Supported.**
* **Correction:** The prompt generator defaults to generic optics rather than propagating narrative premise (sci-fi street, kid with red hat, dog). Shots must inherit visual context from parent scenes/selected story. Downstream execution cannot be assumed to drop premise, as Motion processes ancestors independently.

**5. Scene Card Counts (0/0) & Duration Inconsistency**
* **Supported.**
* **Correction:** Coupling shot counts solely to `activeVideoPlacement.shots` hides valid child shots. Decouple assigned shots from placed/rendered takes in the view model. Enforce canonical duration inheritance from script/node configuration, removing the hardcoded 5-second creation override.

**6. Wizard Progression During Mood Fetch**
* **Supported.**
* **Correction:** Accurately classified as optional lifecycle UX rather than a critical defect. Add explicit visual pending/skip indicators and attach an `AbortController` to cancel in-flight mood requests on unmount.

**7. Missing ComfyUI Workflow & Empty Node Generation**
* **Supported.**
* **Correction:** Accurately identified as a missing environment prerequisite. Update misleading CTA copy ("Generate Video Take" should reflect node creation when unconfigured) and provide direct setup guidance/links to Settings.

**8. Script HUD Click Interception**
* **Partially Supported.**
* **Correction:** While closing the HUD unblocks the user, persistent click interception over active scene controls is a UX layering/hit-testing bug rather than purely optional polish. The HUD should automatically collapse, minimize, or disable pointer events when switching focus to canvas actions like "Add Shot".
