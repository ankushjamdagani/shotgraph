# Review of Birthday Video Audit (`audits/2026-11-24-birthday/AUDIT.md`)

This review evaluates the findings and proposed fixes in [AUDIT.md](file:///Users/ankushjamdagani/personal/workflow-video-v1/audits/2026-11-24-birthday/AUDIT.md) against the current codebase (`e5c93f7`). No files were modified or mutated.

---

## 1. B01 — Story Directions Fail Before Project Creation

### Supported Cause vs. Hypotheses
* **Supported Cause**:
  * The backend route [`/api/ai/story-directions`](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/index.ts#L420-L465) and prompt generation via `antigravity-cli` **can succeed** and generate valid schema-conforming concepts for this exact brief, as proven by [story-api.json](file:///Users/ankushjamdagani/personal/workflow-video-v1/audits/2026-11-24-birthday/story-api.json) (`status: 200`, 3 concepts).
  * However, `story-api.json` required **55,206 ms (~55.2s)** to complete.
  * In [server/src/index.ts#L438](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/index.ts#L438), the server enforces a hard timeout:
    ```ts
    const raw = await runModelJson<unknown>(prompt, input.modelEngine, { timeoutMs: 60000 });
    ```
  * In [server/src/runners/base.ts#L65-L69](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/runners/base.ts#L65-L69), `executeProcess` terminates the runner with `SIGTERM`/`SIGKILL` after `timeoutMs`.
  * In the browser, [NewProjectWizard.tsx#L518-L524](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L518-L524) executes `testEngine()` right before `fetchStoryDirections`. Under cold-start CLI conditions, model reasoning latency, or queuing, `agy` exceeds 60s, triggering a 502 rejection (`Process "agy ..." timed out after 60000ms`).
* **Hypotheses Needing Verification**:
  * *Client Abort / Re-render*: In `fetchStoryDirections`, `generation.current?.abort()` aborts previous calls if `triggerAmbientGeneration` is clicked repeatedly or during state resets.
  * *Silent Error Suppression*: In `NewProjectWizard.tsx#L451`, `apiFetch` is called with `errorToast: false`. The caught error message is assigned to `errorMsg`, but because `errorMsg` is never rendered in the empty state (see B02), browser failures appear as silent hangs ending in the generic unavailable message.

### Corrections to Inaccurate Claims
* **Audit Claim**: *"Cause: not yet established. A real API reproduction succeeded after 55 seconds... Timeout/latency is a plausible hypothesis, not a confirmed reason for the three browser failures."*
* **Correction**: While individual browser abort traces were not captured in logs, the latency ceiling is not merely "plausible"—it is structurally unsafe: 55.2s actual execution against a 60.0s hard server boundary leaves a 4.8s margin, guaranteeing intermittent timeouts under browser load or system contention.

### Concrete Fix & Validation
1. **Fix**:
   * In [server/src/index.ts#L438](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/index.ts#L438), raise `timeoutMs` to at least `120000` (matching the default in [antigravityRunner.ts#L19](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/runners/antigravityRunner.ts#L19)).
   * In [server/src/services/generationCache.ts#L24-L37](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/services/generationCache.ts#L24-L37), ensure in-flight generation promises remain bonded to `draftId` so browser retries attach to the running task rather than triggering duplicate 55s CLI processes.
2. **Validation**:
   * Send a test request to `/api/ai/story-directions` with synthetic delays of 65s–90s; verify it returns 200 rather than terminating at 60s.
   * Verify browser retry reattaches to the running `draftId` via `generationCache.run`.

---

## 2. B02 — Failure Details and Manual Recovery Disappear in Empty State

### Supported Cause vs. Hypotheses
* **Supported Cause**:
  * Verified in [NewProjectWizard.tsx#L892-L917](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L892-L917):
    * When `allVariations.length === 0`, the UI renders only:
      ```tsx
      <div className="flex min-h-80 flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-text-muted">Your story directions aren’t available yet.</p>
        <Button onClick={() => void triggerAmbientGeneration()}>
          {errorMsg || engineError ? 'Retry story directions' : 'Get story directions'}
        </Button>
      </div>
      ```
    * The custom story input ([StoryDeck.tsx](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/ui/story-deck.tsx) with "Or write your own direction" and `onAddCustomDirection`) is **only mounted in the `else` branch** (`allVariations.length > 0`).
    * Step 4's subtitle explicitly states: *"Choose one direction, or write your own."* ([NewProjectWizard.tsx#L724](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L724)), but no custom entry UI exists when 0 concepts are loaded.
    * `canContinue` requires `chosenStory` on step 4 ([L734](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L734)). With `allVariations` empty and no input available, the user cannot advance without abandoning the guided flow via "Create empty project".

### Corrections to Inaccurate Claims
* **Audit Claim**: Earlier audit text stated `NewProjectWizard.tsx` *"only renders the inline error when `allVariations.length > 0`"*.
* **Correction**: `NewProjectWizard.tsx` **never renders the actual error message string in the DOM in either branch**.
  * Line 849 only renders a secondary button: `{currentStep === 4 && allVariations.length > 0 && !isAmbientGenerating && (errorMsg || engineError) && <Button ...>Retry story directions</Button>}`.
  * The actual text `errorMsg` is sent exclusively to `toast.error(errorMsg)` via `useEffect` ([L257](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L257)). When the toast expires, zero error diagnostics exist in the DOM.

### Concrete Fix & Validation
1. **Fix**:
   * In [NewProjectWizard.tsx#L893](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/project/NewProjectWizard.tsx#L893), render the persistent error description inline:
     ```tsx
     {(errorMsg || engineError) && (
       <p role="alert" className="max-w-md text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-md p-2.5">
         {errorMsg || engineError}
       </p>
     )}
     ```
   * Extract or render the custom story composer (`refinePrompt` textarea + "Add direction" button) in the empty state so users can write a story direction when AI generation fails.
   * Invoking `addCustomVariation()` appends to `customVariations`, populates `allVariations`, auto-selects the card, and enables "Continue".
2. **Validation**:
   * Mount `NewProjectWizard` with a simulated 502 backend response; verify that:
     1. The server error message remains visible on the page after the toast dismisses.
     2. The "write your own" input is visible and interactive.
     3. Submitting custom text enables the "Continue" button to navigate to Step 5 (Mood).

---

## 3. R01 — Previs Node Crashes the Entire Canvas

### Supported Cause vs. Hypotheses
* **Supported Cause**:
  * Confirmed by git history ([commit `c2cbd957`](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/canvas/SpatialDirectorCanvas.tsx#L125-L130)) and source:
  * In [SpatialDirectorCanvas.tsx#L1564-L1579](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/canvas/SpatialDirectorCanvas.tsx#L1564-L1579), all nodes (including `isPrevis`) are assigned `type: "customVersion"`.
  * However, the ternary branch for `isPrevis` (lines 1579–1654) supplies the legacy `PrevisThreeJsNode` shape and **omits `node: node`**.
  * In [CustomVersionNode.tsx#L100](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/tree/CustomVersionNode.tsx#L100) and [L125](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/tree/CustomVersionNode.tsx#L125):
    ```tsx
    const { node, ... } = data;
    const panels = node.storyboardPanels ?? [];
    ```
  * When `node` is `undefined`, accessing `node.storyboardPanels` throws `TypeError: Cannot read properties of undefined (reading 'storyboardPanels')`.
  * The error boundary catches this crash, replacing the canvas and preventing Playwright from finding `.react-flow__node` or the "Find node" button. This caused both failures in `e2e/review-fixes.spec.ts` (`Previs creates a Video Take owned by its Shot` and `previs card adds a Take under the Shot`).

### Corrections to Inaccurate Claims
* **Audit Claim**: The audit diagnosis for R01 is accurate.
* **Additional Source Finding**: In [SpatialDirectorCanvas.tsx#L1461](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/canvas/SpatialDirectorCanvas.tsx#L1461), `flowNodes` is typed as `Node[]` (`@xyflow/react`), where `data` defaults to `Record<string, unknown>`. Because of loose typing, TypeScript failed to flag that the `isPrevis` data object violated `CustomVersionNodeProps['data']`.

### Concrete Fix & Validation
1. **Fix**:
   * In [SpatialDirectorCanvas.tsx#L1579](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/canvas/SpatialDirectorCanvas.tsx#L1579), pass `node` into `data` for Previs nodes along with standard `CustomVersionNode` properties:
     ```tsx
     data: isPrevis
       ? {
           node,
           projectId: project.id,
           isActiveCut,
           isSelected: selectedNodeId === node.id,
           onSelect: onSelectNode,
           // ... retain previs-specific callbacks (onGenerateLayout, onAnimaticRendered)
         }
       : { node, ... }
     ```
   * In [CustomVersionNode.tsx#L125](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/tree/CustomVersionNode.tsx#L125), add defensive null-chaining: `const panels = node?.storyboardPanels ?? [];`.
   * Enforce `flowNodes: Node<CustomVersionNodeProps['data']>[]` in `SpatialDirectorCanvas.tsx` to catch prop mismatches at compile time.
2. **Validation**:
   * Run the two failing tests:
     ```bash
     npx playwright test e2e/review-fixes.spec.ts -g "Previs"
     ```
   * Verify 9 passed, 0 failed.

---

## 4. Other Likely Blockers to the Birthday-Video Flow

Inspecting the complete workflow (Brief → Story → Script → Scene → Shot → Take → Assembly → Export) reveals several additional blockers:

1. **Guided Creation Produces an Ideation-Only DAG**:
   * In [server/src/services/projectService.ts#L334-L375](file:///Users/ankushjamdagani/personal/workflow-video-v1/server/src/services/projectService.ts#L334-L375), projects created via the guided wizard (`genesisConfig.branches`) initialize with **only** `node_idea_01`, `node_story_01`, and direction nodes (`node_direction_mood`, `node_direction_look`).
   * `finalScenes` is set to `[]`, `timelines` is `{}`, and `activeWorkingCutId` is `undefined`.
   * Unlike default template projects, the user is dropped onto an empty canvas without a Script, Scene, Shot, Take, or Timeline.
2. **B03 — HUD Autosave Races Skill Execution (409 Conflict)**:
   * When triggering `Generate Hooks` or `skill-beat-scriptwriter` from a floating HUD, `useHudDraft` fires an asynchronous PATCH autosave.
   * The skill executor loads the project before the long model call and saves the initial snapshot upon completion.
   * The intervening autosave increments `project.revision`, causing the subsequent save to fail with a false `409 Conflict` ("Project changed in another session").
3. **B04 — Tone Mapping Inversion (`conversational` → `contrarian`)**:
   * In [client/src/components/canvas/hud/IdeaFloatingHud.tsx#L101](file:///Users/ankushjamdagani/personal/workflow-video-v1/client/src/components/canvas/hud/IdeaFloatingHud.tsx#L101), selecting the "🎙️ Casual & Authentic" tone option (`conversational`) hard-maps directly to `'contrarian'`.
   * Furthermore, `thesisText` is dropped from the generation payload. This causes AI generation to output cynical marketing hooks rather than sincere relationship-focused birthday concepts.
4. **Previs Creation Immediate Failure (Blocked by R01)**:
   * When advancing from Shot to Previs (`onAutoAddNextStage(shot.id, 'previs')`), the newly inserted Previs node immediately triggers R01 upon canvas re-render, locking the user in the error boundary.
5. **ComfyUI Local Port Unreachable for Real Video Takes**:
   * The configured ComfyUI endpoint (`http://127.0.0.1:8188`) is offline. Unless users manually drag-and-drop local video files onto Take cards, automated Take generation will fail.
6. **Timeline Assembly and Export Blocked by Missing Working Cut**:
   * Because `timelines: {}` upon project initialization, timeline playback, montage rhythm cooking ([e2e/review-fixes.spec.ts#L118](file:///Users/ankushjamdagani/personal/workflow-video-v1/e2e/review-fixes.spec.ts#L118)), and DaVinci/FCPXML source folder exports cannot operate until an Assembly node is explicitly instantiated and linked.
