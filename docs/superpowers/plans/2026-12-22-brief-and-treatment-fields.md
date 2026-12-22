# Brief and Treatment Fields Implementation Plan (slice 1 of 6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. In this repo agy implements each task from its section, Claude verifies, and one reviewer (Codex) reads the whole slice at the end (see `AGENTS.md`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the brief one source of truth that Stories follow live, reduce the Treatment to its agreed fields, and make every image and video prompt use the whole Treatment while staying silent about fields that are not set.

**Architecture:** `effectiveBrief(project, node)` replaces `readBrief` and the project's own copies of runtime, format, genre and language. `treatmentPhrases(fields)` is the only code that turns a Treatment into prompt words; shot prompts, keyframes, bundles and treatment images all call it. The client imports both from `server/src/domain`, so the type checker finds every reader.

**Tech Stack:** TypeScript, zod, Fastify, React, Vitest, Playwright.

**Spec:** `docs/linear-direction-and-shot-room.md`, sections Fields and Prompt rules. New page layout (brief sentence, Treatment section) is slice 2; here the existing forms only switch to the new fields.

## Global Constraints

- Prefix shell commands with `rtk`. Run one simple command per call.
- No migration and no compatibility code. Old projects are refused by schema version.
- "Not set" adds nothing to any prompt.
- A Story stores only the brief fields it changes.
- At most 2 images guide the shots; at most 24 images per Treatment.
- Files under `server/src/domain` that the client imports must stay browser-safe (`client/src/serverImportsBrowserSafe.test.ts`).
- Do not touch the timeline or preview UI beyond replacing the field they read.
- Every task ends with `rtk npm run check` passing in both workspaces.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Decisions made while planning

1. **The project loses `targetDurationSec` and `projectIntent`.** Keeping copies would recreate the bug. The create request still accepts runtime, format, genre and language, and writes them to the Idea's brief.
2. **Project style no longer adds colour, grain, black and white or lighting to shot prompts.** The Treatment is the only home for these. Project style keeps the render style (live action, 3D, and so on), the negative list, the camera package, and its use in motion compositions and Asset images.
3. **A brief without a runtime uses 30 seconds** where a number is required, through `targetRuntimeSec`.
4. **Schema version goes from 10 to 11.** Projects made before this slice will not open.
5. **The Treatment's look presets are the film looks from the look picker** (Warm 35mm Film, Gritty 16mm, and so on). Today it stores ids of motion design presets (Kinetic Type, Pop Bold). Those stay in Project style only.
6. **A preset supplies its own grain, haze, light and colour, and an explicit field replaces it.** "Warm 35mm Film" with Grain set to None must not ask for both.

## File Structure

| File | Responsibility |
|---|---|
| `server/src/domain/creativeBrief.ts` | Brief schema, `effectiveBrief`, `targetRuntimeSec`, `briefContext` |
| `server/src/domain/treatment.ts` | Treatment schema, inheritance, guide images |
| `server/src/domain/lookPresets.ts` (new) | The 11 film looks, read by the picker and by prompts |
| `server/src/domain/monochrome.ts` (new) | `monochromeInProse`, moved from `creativePlan.ts` |
| `server/src/domain/treatmentPrompt.ts` (new) | `treatmentPhrases`, `describeTreatment` |
| `server/src/domain/creativePlan.ts` | Shot plan; uses `treatmentPhrases` for look words |
| `server/src/routes/treatmentRoutes.ts` | One image list: upload, generate, set guide, delete |

---

### Task 0: Baseline

- [ ] **Step 1:** Confirm the working tree is clean: `rtk git status`. The user's earlier uncommitted work must already be committed; stop and ask if it is not.
- [ ] **Step 2:** Run `rtk npm run check`, `rtk npm run lint` and `rtk npm test`. Write any failures to the scratchpad. Only new failures count later.

---

### Task 1: The effective brief

**Files:**
- Modify: `server/src/domain/creativeBrief.ts` (replace whole file)
- Test: `server/test/domain/creativeBrief.test.ts` (replace whole file)

**Interfaces:**
- Consumes: `resolveAncestorIdea` (`idea.ts`), `resolveHierarchyChain` (`treatment.ts`).
- Produces: `CreativeBrief`, `BRIEF_FIELDS`, `BRIEF_LABELS`, `DEFAULT_RUNTIME_SEC`, `effectiveBrief(project, node?)`, `targetRuntimeSec(project, node?)`, `briefContext(brief)`.

`readBrief` is deleted here, so this task and Task 2 are committed together.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import {
  briefContext, creativeBriefSchema, effectiveBrief, targetRuntimeSec, type CreativeBrief,
} from '../../src/domain/creativeBrief.js';

function film(idea: CreativeBrief, story: CreativeBrief = {}) {
  const node = (id: string, stage: string, parentId: string | null, extra = {}) =>
    ({ id, stage, parentId, artifacts: {}, ...extra });
  return {
    activeStoryId: 'story',
    scenes: [{ id: 's1', scriptId: 'script' }],
    edges: {},
    nodes: {
      idea: node('idea', 'ideation', null, { creativeBrief: idea }),
      story: node('story', 'story', 'idea', { creativeBrief: story }),
      script: node('script', 'script', 'story'),
      scene: node('scene', 'scene', null, { sceneId: 's1' }),
    },
  } as unknown as FilmProject;
}

describe('effective brief', () => {
  it('follows the Idea until the Story changes a field, and again after a reset', () => {
    const project = film({ genre: 'Mystery', durationSec: 30 }, { durationSec: 60 });
    expect(effectiveBrief(project, project.nodes.story)).toEqual({ genre: 'Mystery', durationSec: 60 });
    project.nodes.idea.creativeBrief = { genre: 'Comedy', durationSec: 45 };
    expect(effectiveBrief(project, project.nodes.story)).toEqual({ genre: 'Comedy', durationSec: 60 });
    project.nodes.story.creativeBrief = {};
    expect(effectiveBrief(project, project.nodes.story).durationSec).toBe(45);
  });

  it('gives Script and Scene the brief of their Story, and the Idea its own', () => {
    const project = film({ genre: 'Mystery' }, { genre: 'Comedy' });
    expect(effectiveBrief(project, project.nodes.script).genre).toBe('Comedy');
    expect(effectiveBrief(project, project.nodes.scene).genre).toBe('Comedy');
    expect(effectiveBrief(project, project.nodes.idea).genre).toBe('Mystery');
  });

  it('uses the active Story when no node is given', () => {
    expect(effectiveBrief(film({ genre: 'Mystery' }, { genre: 'Comedy' })).genre).toBe('Comedy');
  });

  it('ignores an undefined Story value', () => {
    const project = film({ genre: 'Mystery' }, { genre: undefined });
    expect(effectiveBrief(project, project.nodes.story).genre).toBe('Mystery');
  });

  it('falls back to 30 seconds only when nobody set a runtime', () => {
    expect(targetRuntimeSec(film({}))).toBe(30);
    expect(targetRuntimeSec(film({ durationSec: 90 }))).toBe(90);
  });

  it('writes only the fields that are set', () => {
    expect(briefContext({ genre: 'Mystery', durationSec: 30 })).toBe('Creative brief: Runtime: 30 seconds · Genre: Mystery');
    expect(briefContext({})).toBe('');
  });

  it('refuses retired and production fields', () => {
    for (const invalid of [{ mood: 'Quiet' }, { tone: 'Dry' }, { audience: 'All' }, { constraints: 'x' }, { fps: 24 }, { durationSec: 0 }, { language: 'x' }]) {
      expect(creativeBriefSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
```

- [ ] **Step 2:** Run `rtk npm --workspace=server test -- test/domain/creativeBrief.test.ts`. Expected: FAIL, `effectiveBrief` is not exported.

- [ ] **Step 3: Replace `creativeBrief.ts`**

```ts
import { z } from 'zod';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { resolveAncestorIdea } from './idea.js';
import { projectModeSchema } from './screenplay.js';
import { resolveHierarchyChain } from './treatment.js';

/** What film it is. The Idea holds the brief; a Story holds only the fields it changes. */
export const creativeBriefSchema = z
  .object({
    mode: projectModeSchema.optional(),
    durationSec: z.number().positive().max(86400).optional(),
    genre: z.string().trim().max(100).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    rules: z.string().trim().max(2000).optional(),
  })
  .strict();
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

export const BRIEF_FIELDS = ['mode', 'durationSec', 'genre', 'language', 'rules'] as const;
export const BRIEF_LABELS: Record<(typeof BRIEF_FIELDS)[number], string> = {
  mode: 'Format', durationSec: 'Runtime', genre: 'Genre', language: 'Language', rules: 'Rules',
};
export const DEFAULT_RUNTIME_SEC = 30;

const setFields = (brief: CreativeBrief | undefined): CreativeBrief =>
  Object.fromEntries(Object.entries(brief ?? {}).filter(([, value]) => value !== undefined && value !== ''));

/** The Idea's brief with this node's Story changes on top. Without a node, the active Story decides. */
export function effectiveBrief(project: FilmProject, node?: VersionNode): CreativeBrief {
  const start = node ?? (project.activeStoryId ? project.nodes[project.activeStoryId] : undefined);
  const story = start && resolveHierarchyChain(project, start).find((item) => item.stage === 'story');
  const idea = resolveAncestorIdea(project, story ?? start);
  return { ...setFields(idea?.creativeBrief), ...setFields(story?.creativeBrief) };
}

export function targetRuntimeSec(project: FilmProject, node?: VersionNode): number {
  return effectiveBrief(project, node).durationSec ?? DEFAULT_RUNTIME_SEC;
}

export function briefContext(brief: CreativeBrief): string {
  const words = BRIEF_FIELDS.flatMap((field) => {
    const value = brief[field];
    if (value === undefined || value === '') return [];
    const text = field === 'durationSec' ? `${value} seconds` : String(value).replaceAll('_', ' ');
    return [`${BRIEF_LABELS[field]}: ${text}`];
  });
  return words.length ? `Creative brief: ${words.join(' · ')}` : '';
}
```

`resolveHierarchyChain` returns Idea first. A node in one Story's chain has at most one `story` entry, so `find` is unambiguous.

- [ ] **Step 4:** Run the test again. Expected: PASS (7 tests).

---

### Task 2: One runtime, format, genre and language (server)

**Files:**
- Modify: `server/src/services/projectFormat.ts`, `projectValidation.ts`, `projectPatch.ts`, `projectService.ts`, `projectRegistry.ts`, `projectHistory.ts`, `projectHistoryActions.ts`, `scriptSceneSync.ts`, `filmTimeline.ts`, `skillAttachment.ts`, `styleRefresh.ts`, `comfyWorkflows.ts`, `server/src/index.ts`, `server/src/routes/writingPartnerRoutes.ts`
- Test: `server/test/services/briefPropagation.test.ts` (new)

**Interfaces:**
- Consumes: Task 1.
- Produces: `propagateBriefChange(project, ideaNodeId, before, after)` exported from `projectService.ts`. `FilmProject` has no `targetDurationSec` and no `projectIntent`. `ProjectInitOptions` keeps `targetDurationSec` and `projectIntent` as creation inputs only.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { propagateBriefChange, type FilmProject } from '../../src/services/projectService.js';

function film() {
  const story = (id: string, creativeBrief: object, synopsis: string) =>
    ({ id, stage: 'story', parentId: 'idea', creativeBrief, artifacts: { synopsis } });
  return {
    edges: {}, scenes: [],
    nodes: {
      idea: { id: 'idea', stage: 'ideation', parentId: null, artifacts: {} },
      follows: story('follows', {}, 'A kite escapes.'),
      overrides: story('overrides', { durationSec: 60 }, 'A kite escapes.'),
      empty: story('empty', {}, ''),
    },
  } as unknown as FilmProject;
}

describe('propagateBriefChange', () => {
  it('flags only written Stories that use the changed field', () => {
    const project = film();
    propagateBriefChange(project, 'idea', { durationSec: 30 }, { durationSec: 45 });
    expect(project.nodes.follows.staleReason).toBe('Idea changed: Runtime');
    expect(project.nodes.overrides.isStale).toBeUndefined();
    expect(project.nodes.empty.isStale).toBeUndefined();
  });

  it('adds to an existing flag and ignores an unchanged brief', () => {
    const project = film();
    propagateBriefChange(project, 'idea', { genre: 'Mystery' }, { genre: 'Mystery' });
    expect(project.nodes.follows.isStale).toBeUndefined();
    project.nodes.follows.isStale = true;
    project.nodes.follows.staleReason = 'Idea changed: Pitch';
    propagateBriefChange(project, 'idea', {}, { genre: 'Comedy' });
    expect(project.nodes.follows.staleReason).toBe('Idea changed: Pitch, Genre');
  });
});
```

- [ ] **Step 2:** Run `rtk npm --workspace=server test -- test/services/briefPropagation.test.ts`. Expected: FAIL, `propagateBriefChange` is not exported.

- [ ] **Step 3: Share the flagging code in `projectService.ts`.** Move the loop at the end of `propagateIdeaStaleness` (from `const storyIdsFromEdges` to the end) into this helper, and call it with `labels: () => changedLabels` and a `skip` for Stories that carry their own `writingIdea`:

```ts
function flagStoriesOfIdea(project: FilmProject, ideaNodeId: string, labelsFor: (story: VersionNode) => string[]) {
  const linked = new Set(Object.values(project.edges ?? {})
    .filter((edge) => edge.sourceNodeId === ideaNodeId).map((edge) => edge.targetNodeId));
  const prefix = 'Idea changed: ';
  for (const story of Object.values(project.nodes)) {
    if (story.stage !== 'story' || (story.parentId !== ideaNodeId && !linked.has(story.id))) continue;
    const labels = labelsFor(story);
    if (!labels.length) continue;
    const existing = story.isStale && story.staleReason?.startsWith(prefix)
      ? story.staleReason.slice(prefix.length).split(',').map((label) => label.trim()).filter(Boolean) : [];
    story.isStale = true;
    story.staleReason = prefix + [...new Set([...existing, ...labels])].join(', ');
  }
}

/** Stories follow the Idea's brief live, so written ones that use a changed field need another look. */
export function propagateBriefChange(
  project: FilmProject, ideaNodeId: string, before: CreativeBrief | undefined, after: CreativeBrief | undefined,
): void {
  const changed = BRIEF_FIELDS.filter((field) => (before?.[field] ?? '') !== (after?.[field] ?? ''));
  flagStoriesOfIdea(project, ideaNodeId, (story) => {
    const written = story.artifacts.synopsis?.trim()
      || Object.values(project.nodes).some((node) => node.stage === 'script' && node.parentId === story.id && node.artifacts.scenes?.length);
    return written ? changed.filter((field) => story.creativeBrief?.[field] === undefined).map((field) => BRIEF_LABELS[field]) : [];
  });
}
```

The last line of `propagateIdeaStaleness` becomes:

```ts
  flagStoriesOfIdea(project, ideaNodeId, (story) => (story.artifacts.writingIdea ? [] : changedLabels));
```

In `updateNode`, before the existing `propagateIdeaStaleness` call (near line 1286):

```ts
    if (current.stage === 'ideation' && patch.creativeBrief !== undefined) {
      propagateBriefChange(project, nodeId, current.creativeBrief, updatedNode.creativeBrief);
    }
```

- [ ] **Step 4:** Run the test. Expected: PASS (2 tests).

- [ ] **Step 5: Seed the Idea's brief at creation.** In `initProject`, delete `targetDurationSec` and `projectIntent` from `initialProject`. After `initialNodes` is complete, add:

```ts
    initialNodes.node_idea_01.creativeBrief = creativeBriefSchema.parse({
      mode: options?.projectIntent?.mode, durationSec: targetDurationSec,
      genre: options?.projectIntent?.genre, language: options?.projectIntent?.language,
    });
```

If a branch of `initProject` creates no `node_idea_01`, set the brief on the ideation node that branch does create. The idea-branch route (`index.ts` near line 492) seeds its new Idea node the same way from its body.

- [ ] **Step 6: Replace every remaining reader.**

| Where | Now | Becomes |
|---|---|---|
| `projectFormat.ts` | version `10` | `11` |
| `projectValidation.ts` | `targetDurationSec`, `projectIntent` keys | delete both; validate every node's `creativeBrief` with `creativeBriefSchema.optional()` |
| `projectPatch.ts` | both keys | delete both |
| `projectService.ts` `FilmProject` | both fields | delete both |
| `projectService.ts` `buildVariant` | `structuredClone(parent.creativeBrief)` | unchanged; a variant keeps its Story's changes |
| `projectRegistry.ts:608` | `project.targetDurationSec \|\| 30` | `targetRuntimeSec(project)` |
| `scriptSceneSync.ts:224` | `project.targetDurationSec` | `targetRuntimeSec(project, scriptNode)`, using that function's Script node |
| `filmTimeline.ts:274` | `project.targetDurationSec` | `targetRuntimeSec(project)` |
| `skillAttachment.ts:28` | `project.targetDurationSec` | `targetRuntimeSec(project, node)` |
| `styleRefresh.ts:9` | `project.projectIntent` | `effectiveBrief(project, target)` |
| `comfyWorkflows.ts:199` | `project.projectIntent` | `effectiveBrief(project, target)` |
| `index.ts:3013` | `project.targetDurationSec ?? 3.0` | `targetRuntimeSec(project, shotNode)` |
| `index.ts:3216` | `project.projectIntent` | `effectiveBrief(project, node)` |
| `index.ts:1147` | `nodeData.creativeBrief ?? readBrief(project, owner)` | `nodeData.creativeBrief ?? {}` |
| `writingPartnerRoutes.ts:182` | `body.creativeBrief ?? readBrief(...)` | `body.creativeBrief ?? original.creativeBrief ?? {}` |
| `projectHistory.ts:45`, `projectHistoryActions.ts:35,64` | project field | `targetRuntimeSec(before)` and so on, same wording |

Rename `CreativePlanInput.projectIntent` to `brief?: CreativeBrief`; in the plan and in `skillPromptSynthesizer.ts` keep only `mode`, `genre` and `language`. Delete `realismLevel`, which nothing else reads. Keep `projectIntentSchema` for the two create routes, reduced to `mode`, `genre` and `language`.

- [ ] **Step 7:** Run `rtk npm --workspace=server run check`, fix what it lists, then `rtk npm --workspace=server test`. Move fixtures that set a project runtime or intent to `creativeBrief` on their ideation node. Do not weaken assertions.

Do not commit yet: the client still imports `readBrief`.

---

### Task 3: The brief in the client

**Files:**
- Modify: `client/src/types.ts`, `client/src/components/writing/{CreativeBriefEditor,IdeaEditor,StoryEditor,VariantCards,StoryDirections,WritingWorkspace,CombinedTimelineSection}.tsx`, `client/src/components/writing/writingBranches.ts`, `client/src/components/canvas/hud/{IdeaFloatingHud,StoryFloatingHud,ScriptFloatingHud}.tsx`, `client/src/components/canvas/SpatialDirectorCanvas.tsx`, `client/src/components/project/ProjectSettingsModal.tsx`, `client/src/components/timeline/TimelineEditorWorkspace.tsx`
- Delete: `client/src/components/project/projectIntentForm.ts` and its test
- Test: `client/src/components/writing/briefChanges.test.ts` (new)

**Interfaces:**
- Consumes: Task 1.
- Produces: `briefChanges(idea: CreativeBrief, next: CreativeBrief): CreativeBrief` in `client/src/components/writing/briefChanges.ts`. Slice 2's brief sentence uses it.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { briefChanges } from './briefChanges';

describe('briefChanges', () => {
  it('keeps only what differs from the Idea', () => {
    expect(briefChanges({ genre: 'Mystery', durationSec: 30 }, { genre: 'Mystery', durationSec: 60 })).toEqual({ durationSec: 60 });
  });
  it('treats a cleared field as following the Idea', () => {
    expect(briefChanges({ genre: 'Mystery' }, { genre: '' })).toEqual({});
    expect(briefChanges({ genre: 'Mystery' }, {})).toEqual({});
  });
});
```

- [ ] **Step 2:** Run `rtk npx vitest run --config client/vitest.config.ts client/src/components/writing/briefChanges.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
import { BRIEF_FIELDS, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';

/** What a Story must store so that everything else keeps following the Idea. */
export function briefChanges(idea: CreativeBrief, next: CreativeBrief): CreativeBrief {
  return Object.fromEntries(
    BRIEF_FIELDS.filter((field) => next[field] !== undefined && next[field] !== '' && next[field] !== idea[field])
      .map((field) => [field, next[field]]),
  );
}
```

- [ ] **Step 4:** Run the test. Expected: PASS.

- [ ] **Step 5: Switch the form.** In `BriefFields`, remove Mood, Tone, "Explore moods" and Audience; narrow the `text` helper's key type to `'genre' | 'language'`; label them Format, Runtime (seconds), Genre, Language; and replace Creative constraints with:

```tsx
      <label className="sm:col-span-2">
        Rules
        <textarea
          className={field}
          maxLength={2000}
          placeholder="Optional. One location, no dialogue, suitable for children"
          value={value.rules ?? ''}
          onChange={(e) => change({ ...value, rules: e.target.value || undefined })}
        />
      </label>
```

In `CreativeBriefEditor`, build `summary` from `mode`, structure, `genre`, `durationSec`, `language` and `rules`. Compute the Idea's brief and save only changes for a Story:

```tsx
  const storyNode = project.activeStoryId ? project.nodes[project.activeStoryId] : undefined;
  const ideaBrief = effectiveBrief(project, resolveAncestorIdea(project, storyNode));
  // in save():
  creativeBrief: story ? briefChanges(ideaBrief, parsed.data) : parsed.data,
```

Replace the two help sentences with "Only the fields you change here differ from the idea." for a Story and "Stories follow this brief until they change a field." for the Idea.

- [ ] **Step 6: Replace the other readers.**

| Where | Becomes |
|---|---|
| Every `readBrief(project, node, treatment)` | `effectiveBrief(project, node)` |
| `WritingWorkspace.tsx:343,493`, `StoryDirections` and `VariantCards` creating a Story | send `briefChanges(effectiveBrief(project, idea), brief)`; omit when empty |
| `WritingWorkspace.tsx:670-674` | `describeTreatment(effectiveTreatment(latestProject, latestStory))` |
| `project.targetDurationSec` in the writing, HUD, canvas and timeline files | `targetRuntimeSec(project, node)`, or `targetRuntimeSec(project)` where there is no node |
| `project.projectIntent?.mode / genre / language` | `effectiveBrief(project, node).mode / genre / language` |
| Provenance paths `project.projectIntent.*`, `project.targetDurationSec` | `effectiveBrief(node).*` |
| `ProjectSettingsModal.tsx` | remove Language and the `projectIntent` patch; the Idea's brief owns it |
| `writingBranches.ts:97` | unchanged; a Story's stored fields are now exactly its changes |

`ProjectRecord.targetDurationSec` in the Project Hub is the registry's computed value and stays. `NewProjectWizard` keeps its request body.

- [ ] **Step 7:** Run `rtk npm run check`, `rtk npm run lint` and `rtk npm test`. Expected: no new failures against Task 0.

- [ ] **Step 8: Commit Tasks 1 to 3**

```bash
git add server client
git commit -m "Give the brief one source and let Stories follow the Idea live"
```

---

### Task 4: Treatment fields and their prompt words (server)

**Files:**
- Modify: `server/src/domain/treatment.ts`
- Create: `server/src/domain/treatmentPrompt.ts`, `lookPresets.ts`, `monochrome.ts`
- Modify: `client/src/components/ui/look-picker.tsx`, `mood-visuals.tsx`, `server/src/domain/styleTreatment.ts` (`presetForTreatment` is unchanged; it serves Project style)
- Test: `server/test/domain/treatmentPrompt.test.ts` (new), `server/test/services/treatmentInheritance.test.ts`

**Interfaces:**
- Produces: `GRAIN_LEVELS`, `HAZE_LEVELS`, `BLACK_AND_WHITE`, `TreatmentFields`, `TREATMENT_FIELDS`; and from `treatmentPrompt.ts`: `TreatmentPhrase { field: keyof TreatmentFields; text: string }`, `treatmentPhrases(fields)`, `describeTreatment(fields)`, `isBlackAndWhite(fields)`; and from `lookPresets.ts`: `LOOK_PRESETS`, `lookPreset(id)`, `withLookPreset(fields)`.

Tasks 4 to 7 change one schema end to end and are committed together after Task 7.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { treatmentFieldsSchema } from '../../src/domain/treatment.js';
import { describeTreatment, isBlackAndWhite, treatmentPhrases } from '../../src/domain/treatmentPrompt.js';

describe('treatment prompt words', () => {
  it('says nothing about fields that are not set', () => {
    expect(treatmentPhrases({})).toEqual([]);
    expect(describeTreatment({})).toBe('');
    expect(describeTreatment({ feel: 'Playful suspense' })).toBe('Feel: Playful suspense');
  });

  it('puts every set field into words', () => {
    const text = describeTreatment({
      feel: 'Playful suspense', lookPresetId: 'gritty-16mm', lookWords: 'Warm storybook realism', grain: 'moderate',
      haze: 'light_beams', lighting: 'Late sun', palette: ['#C8102E', '#F2E2C4'], pace: 'Quick cuts', avoid: ['neon'],
    });
    for (const words of ['Playful suspense', 'Warm storybook realism', 'moderate film grain', 'light beams through haze', 'Late sun', '#C8102E, #F2E2C4', 'Quick cuts', 'neon']) {
      expect(text).toContain(words);
    }
  });

  it('lets an explicit field replace what the preset brings', () => {
    expect(describeTreatment({ lookPresetId: 'warm-35mm-film' })).toContain('subtle film grain');
    const none = describeTreatment({ lookPresetId: 'warm-35mm-film', grain: 'none' });
    expect(none).toContain('clean image without film grain');
    expect(none).not.toContain('subtle film grain');
    expect(isBlackAndWhite({ lookPresetId: 'monochrome-silver' })).toBe(true);
    expect(isBlackAndWhite({ lookPresetId: 'monochrome-silver', palette: ['#C8102E'] })).toBe(false);
  });

  it('distinguishes None from not set', () => {
    expect(describeTreatment({ grain: 'none' })).toContain('clean image without film grain');
    expect(describeTreatment({ haze: 'none' })).toContain('clear air without haze');
  });

  it('writes black and white as one palette choice', () => {
    expect(describeTreatment({ palette: 'black_and_white' })).toContain('black-and-white');
    expect(isBlackAndWhite({ palette: 'black_and_white' })).toBe(true);
    expect(isBlackAndWhite({ lookWords: 'Grainy monochrome photography' })).toBe(true);
    expect(isBlackAndWhite({ lookWords: 'Monochrome photography', palette: ['#C8102E'] })).toBe(false);
    expect(isBlackAndWhite({})).toBe(false);
  });

  it('refuses retired fields and invalid palettes', () => {
    for (const invalid of [{ mood: 'x' }, { grainIntensity: 20 }, { monochrome: true }, { palette: [] }, { palette: ['red'] }, { palette: ['#111111', '#222222', '#333333', '#444444'] }]) {
      expect(treatmentFieldsSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
```

- [ ] **Step 2:** Run `rtk npm --workspace=server test -- test/domain/treatmentPrompt.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Replace the field schema in `treatment.ts`** (removing `hazeAtmosphereSchema` and `TREATMENT_STRING_FIELDS`):

```ts
export const GRAIN_LEVELS = ['none', 'subtle', 'moderate', 'heavy'] as const;
export const HAZE_LEVELS = ['none', 'subtle', 'light_beams', 'heavy'] as const;
export const BLACK_AND_WHITE = 'black_and_white' as const;

/** How the film looks, feels and moves. A missing field means "not set" and adds nothing to prompts. */
export const treatmentFieldsSchema = z
  .object({
    feel: z.string().max(500).optional(),
    lookPresetId: z.string().max(100).optional(),
    lookWords: z.string().max(500).optional(),
    grain: z.enum(GRAIN_LEVELS).optional(),
    haze: z.enum(HAZE_LEVELS).optional(),
    lighting: z.string().max(500).optional(),
    palette: z.union([z.literal(BLACK_AND_WHITE), z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).min(1).max(3)]).optional(),
    pace: z.string().max(500).optional(),
    avoid: z.array(z.string().max(300)).max(30).optional(),
  })
  .strict();
export type TreatmentFields = z.infer<typeof treatmentFieldsSchema>;
export const TREATMENT_FIELDS = Object.keys(treatmentFieldsSchema.shape) as (keyof TreatmentFields)[];

const hasValue = (value: unknown) =>
  typeof value === 'string' ? Boolean(value.trim()) : Array.isArray(value) ? value.length > 0 : value !== undefined;

function mergeTreatment(base: TreatmentFields, patch: TreatmentFields | undefined): TreatmentFields {
  const changes = Object.entries(patch ?? {}).filter(([, value]) => hasValue(value))
    .map(([field, value]) => [field, typeof value === 'string' ? value.trim() : value]);
  return { ...base, ...Object.fromEntries(changes) };
}

/** Feel, pace and avoid do not make the Story's guide images wrong; the visual fields do. */
export function hasVisualLookShift(lookShift: Partial<TreatmentFields> | undefined): boolean {
  return (['lookPresetId', 'lookWords', 'grain', 'haze', 'lighting', 'palette'] as const).some((field) => hasValue(lookShift?.[field]));
}
```

Delete `describeTreatment` from this file.

- [ ] **Step 4: Create the three domain files.** Move `MONOCHROME_WORDS` and `monochromeInProse` from `creativePlan.ts` to `monochrome.ts` unchanged, and import them back.

`lookPresets.ts` (ids are the existing thumbnail folder slugs; the words come from the picker, with grain, haze, light and colour moved into fields):

```ts
import { BLACK_AND_WHITE, type TreatmentFields } from './treatment.js';

export interface LookPreset {
  id: string;
  name: string;
  words: string;
  fields?: Pick<TreatmentFields, 'grain' | 'haze' | 'lighting' | 'palette'>;
}

export const LOOK_PRESETS: readonly LookPreset[] = [
  { id: 'naturalistic-daylight', name: 'Naturalistic Daylight', words: 'true-to-life colour and natural skin tones', fields: { lighting: 'available light' } },
  { id: 'warm-35mm-film', name: 'Warm 35mm Film', words: 'warm tones and soft highlight roll-off', fields: { grain: 'subtle' } },
  { id: 'gritty-16mm', name: 'Gritty 16mm', words: 'muted earthy colour and raw texture', fields: { grain: 'heavy' } },
  { id: 'moody-chiaroscuro', name: 'Moody Chiaroscuro', words: 'deep shadows and cool hard contrast', fields: { lighting: 'motivated key light' } },
  { id: 'atmospheric-neon-haze', name: 'Atmospheric Neon & Haze', words: 'saturated practicals and moody colour washes', fields: { haze: 'light_beams' } },
  { id: 'crisp-studio-digital', name: 'Crisp Studio Digital', words: 'clean, sharp, neutral controlled colour', fields: { grain: 'none' } },
  { id: 'graphic-illustrated', name: 'Graphic / Illustrated', words: 'painterly, comic halftone or stylized animation look' },
  { id: 'stylised-3d-animation', name: 'Stylised 3D Animation', words: 'clean CG animated proportions and stylized materials', fields: { lighting: 'sculpted studio light' } },
  { id: '2d-illustrated', name: '2D Illustrated', words: 'hand-drawn cel shading, expressive linework and bold graphic colour' },
  { id: 'stop-motion', name: 'Stop-Motion', words: 'tactile miniature craft, claymation texture and handmade frame-by-frame charm' },
  { id: 'monochrome-silver', name: 'Monochrome Silver', words: 'classic high-contrast silver halide photography', fields: { palette: BLACK_AND_WHITE } },
];

export const lookPreset = (id: string | undefined) => LOOK_PRESETS.find((preset) => preset.id === id);

/** What the preset brings, under whatever the director set. */
export function withLookPreset(fields: TreatmentFields): TreatmentFields {
  const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== ''));
  return { ...lookPreset(fields.lookPresetId)?.fields, ...set };
}
```

`treatmentPrompt.ts`:

```ts
import { lookPreset, withLookPreset } from './lookPresets.js';
import { monochromeInProse } from './monochrome.js';
import { BLACK_AND_WHITE, type TreatmentFields } from './treatment.js';

export interface TreatmentPhrase { field: keyof TreatmentFields; text: string }

const GRAIN_WORDS = { none: 'clean image without film grain', subtle: 'subtle film grain', moderate: 'moderate film grain', heavy: 'heavy film grain' };
const HAZE_WORDS = { none: 'clear air without haze', subtle: 'slight atmospheric haze', light_beams: 'light beams through haze', heavy: 'dense haze' };

/** A chosen palette decides; otherwise the director's words can ask for black and white. */
export function isBlackAndWhite(fields: TreatmentFields): boolean {
  const { palette, feel, lookWords } = withLookPreset(fields);
  return palette ? palette === BLACK_AND_WHITE : monochromeInProse([feel, lookWords].filter(Boolean).join('\n')) ?? false;
}

/** The only place a Treatment becomes prompt words. Fields without a value produce nothing. */
export function treatmentPhrases(input: TreatmentFields): TreatmentPhrase[] {
  const fields = withLookPreset(input);
  const preset = lookPreset(fields.lookPresetId);
  const phrases: TreatmentPhrase[] = [];
  const add = (field: keyof TreatmentFields, text: string | undefined) => { if (text) phrases.push({ field, text }); };
  const labelled = (label: string, value: string | undefined) => (value?.trim() ? `${label}: ${value.trim()}` : undefined);

  add('feel', labelled('Feel', fields.feel));
  add('lookPresetId', preset && `Look: ${preset.name}, ${preset.words}`);
  add('lookWords', labelled(preset ? 'Look details' : 'Look', fields.lookWords));
  add('grain', fields.grain && GRAIN_WORDS[fields.grain]);
  add('haze', fields.haze && HAZE_WORDS[fields.haze]);
  add('lighting', labelled('Lighting', fields.lighting));
  add('palette', fields.palette && (fields.palette === BLACK_AND_WHITE ? 'black-and-white image' : `Colour palette: ${fields.palette.join(', ')}`));
  add('pace', labelled('Pace', fields.pace));
  add('avoid', fields.avoid?.length ? `Avoid: ${fields.avoid.join(', ')}` : undefined);
  return phrases;
}

export function describeTreatment(fields: TreatmentFields): string {
  return treatmentPhrases(fields).map(({ text }) => text).join(' · ').slice(0, 4000);
}
```

In `look-picker.tsx`, derive `visualLooks` from the list (`{ value: name, description: words }`) and derive `LOOK_SLUGS` in `mood-visuals.tsx` as `Object.fromEntries(LOOK_PRESETS.map(({ name, id }) => [name, id]))`, so each look is defined once.

- [ ] **Step 5:** Run the new test. Expected: PASS (6 tests).

- [ ] **Step 6:** In `treatmentInheritance.test.ts`, change the inheritance, trace and visual-shift cases to the new fields (`mood` and `tone` to `feel`; `look` to `lookWords`; `shotLength`, `cutRhythm` and `holds` to `pace`; `paletteAccent` to `palette`). Add one case: a Scene shift of `{ pace: 'Slow' }` keeps the guide images and `{ grain: 'heavy' }` drops them.

---

### Task 5: Silent shot prompts

**Files:**
- Modify: `server/src/domain/creativePlan.ts`, `server/src/skills/prompt/skillPromptSynthesizer.ts`, `server/src/skills/external/creativeSuite.ts`, `server/src/services/comfyWorkflows.ts`, `server/src/index.ts` (prompt route near 3139)
- Test: `server/test/services/creativePlan.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces: `ResolvedCreativePlan.treatment: TreatmentFields` (the look after per-shot settings) and `lighting: ResolvedField<string | undefined>`. Removed from the plan: `palette`, `grainIntensity`, `hazeAtmosphere`, `mood`, `look`, `directorNotes`. `monochrome` stays.

- [ ] **Step 1: Write the failing test**

```ts
describe('treatment in shot prompts', () => {
  const words = (direction: TreatmentFields, extra: Partial<CreativePlanInput> = {}) => {
    const plan = resolveCreativePlan({ shotConcept: 'A kite over rooftops', direction, ...extra });
    return buildPlatformPromptsFromPlan(plan, plan.shotConcept).active.prompt;
  };

  it('adds no look words when the Treatment is empty, whatever the project style holds', () => {
    const prompt = words({}, { styleTokens: { palette: { background: '#0F172A', accent: '#38BDF8' }, imageTreatment: { grainIntensity: 40, monochrome: true }, cinematography: { lightingMood: 'Noir' } } });
    for (const banned of ['grain', 'haze', '#0F172A', '#38BDF8', 'palette', 'black-and-white', 'Noir', 'key light']) {
      expect(prompt).not.toContain(banned);
    }
  });

  it('carries every Treatment field except pace and avoid', () => {
    const prompt = words({ feel: 'Playful', lookWords: 'Storybook realism', grain: 'subtle', haze: 'none', lighting: 'Late sun', palette: ['#C8102E'], pace: 'Quick', avoid: ['neon'] });
    for (const wanted of ['Playful', 'Storybook realism', 'subtle film grain', 'clear air without haze', 'Late sun', '#C8102E']) expect(prompt).toContain(wanted);
    expect(prompt).not.toContain('Quick');
  });

  it('lets a shot setting win over the Treatment', () => {
    const prompt = words({ haze: 'heavy', lighting: 'Late sun' }, { haze: 'none', lightingStyle: 'Moonlight' });
    expect(prompt).toContain('clear air without haze');
    expect(prompt).not.toContain('dense haze');
    expect(prompt).toContain('Moonlight');
    expect(prompt).not.toContain('Late sun');
  });
});
```

- [ ] **Step 2:** Run `rtk npm --workspace=server test -- test/services/creativePlan.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.** In `CreativePlanInput` replace `hazeAtmosphere`, `grainIntensity` and `monochrome` with `haze?: TreatmentFields['haze']` and `grain?: TreatmentFields['grain']`. In `resolveCreativePlan`, delete the grain, haze, palette, token-lighting and default-lighting blocks and add:

```ts
  const treatment: TreatmentFields = {
    ...withLookPreset(direction),
    ...(input.haze ? { haze: input.haze } : {}),
    ...(input.grain ? { grain: input.grain } : {}),
    ...(input.lightingStyle?.trim() ? { lighting: input.lightingStyle.trim() } : {}),
  };
  const monochrome = treatment.palette
    ? treatment.palette === BLACK_AND_WHITE
    : isBlackAndWhite(treatment) || (monochromeInProse(input.shotConcept ?? '') ?? false);
```

`styleText` reads `treatment.feel`, the preset's name and `treatment.lookWords` instead of `mood` and `look`. `archetype` comes from the project style tokens only. In `buildPlatformPromptsFromPlan`, delete `grainText`, `hazeText`, `colorClause` and `directionParts`, and use:

```ts
  // Pace guides cutting and avoid goes to the negative prompt, so neither describes this one picture.
  const lookPhrases = treatmentPhrases(plan.treatment).filter(({ field }) => field !== 'pace' && field !== 'avoid');
  const directionClause = lookPhrases.map(({ text }) => `, ${text}`).join('');
```

Remove lighting, haze, grain and colour from `opticsAndLighting` (keep `no rim light` when it applies), and replace the `colour` and `direction.*` sections with one per phrase:

```ts
    ...lookPhrases.map(({ field, text }) => ({
      key: `treatment.${field}`, text, source: { stage: 'treatment' as const, path: `treatment.${field}` },
    })),
```

Add `treatment.avoid` where the plan used `direction.negativeGuards`. In `skillPromptSynthesizer.ts`, accept `direction: treatmentFieldsSchema.optional()` in place of `mood`, `look`, `directorNotes`, `grainIntensity` and `monochrome`, and pass it through; `index.ts` already sends `direction`. Its `injectedStyleTokens` lists `treatmentPhrases(plan.treatment)` instead of the grain, haze, mood and look lines. Rename the shot override `hazeAtmosphere` to `haze` in `projectService.ts:167`, `client/src/types.ts:176`, `comfyWorkflows.ts` and `creativeSuite.ts`, with `volumetric` becoming `light_beams`.

- [ ] **Step 4:** Run the test file. Rewrite the older cases that asserted "clean grain-free image", token grain, STYLE.md monochrome or the default palette: they describe the removed behaviour. Keep the camera, guard and continuity cases unchanged. Expected: PASS.

---

### Task 6: Keyframes, video bundles and treatment images use the whole Treatment

**Files:**
- Modify: `server/src/services/storyboardFramePrompt.ts:369-380,405-412`, `server/src/services/shotBundleBuilder.ts` (`style`, `negative`), `server/src/routes/treatmentRoutes.ts:85-98`, `server/src/services/styleRefresh.ts`, `server/src/routes/assetRoutes.ts:563-568`
- Test: `server/test/services/treatmentInheritance.test.ts`, `server/test/services/shotBundle.test.ts`

**Interfaces:**
- Consumes: `treatmentPhrases`, `isBlackAndWhite`.
- Produces: `buildTreatmentImagePrompt(project, node, momentIndex)`, exported from `treatmentRoutes.ts` for its test.

- [ ] **Step 1: Write the failing tests.** In `treatmentInheritance.test.ts`, extend the existing keyframe monochrome case, reusing its project fixture and prompt call. With the Treatment `{ lookWords: 'Storybook realism', grain: 'heavy', haze: 'light_beams', palette: ['#C8102E'] }`:

```ts
    for (const wanted of ['Storybook realism', 'heavy film grain', 'light beams through haze', '#C8102E']) {
      expect(keyframe.prompt).toContain(wanted);
      expect(buildTreatmentImagePrompt(project, treatmentNode, 0)).toContain(wanted);
    }
    expect(keyframe.prompt).not.toContain('full colour');
```

With `{ palette: 'black_and_white' }` and again with `{ lookWords: 'Monochrome photography' }`, expect `keyframe.prompt` to contain `black-and-white`. With `{}`, expect it to contain neither `full colour` nor `black-and-white`. In `shotBundle.test.ts`, expect `bundle.text.sections.style` to contain `heavy film grain` for the first Treatment.

- [ ] **Step 2:** Run both files. Expected: FAIL.

- [ ] **Step 3: Implement.** In `storyboardFramePrompt.ts` the keyframe lead becomes:

```ts
  const keyframeLead = keyframe
    ? [
      `Final-look keyframe, the ${composition?.which === 'end' ? 'last' : 'first'} frame of the shot's video`,
      treatment?.renderStyle ? `, ${treatment.renderStyle.replace(/_/g, ' ')} rendering` : '',
      isBlackAndWhite(direction) ? ', black-and-white' : '',
      ', finished materials and lighting, no text or captions.',
    ].join('')
    : '';
```

Replace the `look` and `mood_tone` sections with one section per phrase. A keyframe gets every visual field; a sketch keeps its drawn style and gets only Feel and Look:

```ts
    ...treatmentPhrases(direction)
      .filter(({ field }) => field !== 'pace' && field !== 'avoid')
      .filter(({ field }) => keyframe || ['feel', 'lookPresetId', 'lookWords'].includes(field))
      .map(({ field, text }) => ({ key: `treatment_${field}`, text: `${text}.`, source: fromDirection(field) })),
```

`direction.negativeGuards` becomes `direction.avoid` here and in `shotBundleBuilder.ts`. The bundle's style text becomes:

```ts
    style: stripCoordinates([
      ...treatmentPhrases(direction).filter(({ field }) => field !== 'pace' && field !== 'avoid').map(({ text }) => text),
      treatment && !normalized(direction.lookWords).includes(normalized(treatment)) && `${treatment.replace(/_/g, ' ')} rendering`,
    ].filter(Boolean).join('; ')),
```

In `treatmentRoutes.ts`, rename `buildStyleFramePrompt` to `buildTreatmentImagePrompt` and export it. It already uses `describeTreatment`, so it now receives every field. Join `node.treatment.avoid` into its negative prompt. `styleRefresh.ts` derives the render style from `[lookPreset(t.lookPresetId)?.name, t.lookWords].filter(Boolean).join(', ')` and `t.feel`, so "Stylised 3D Animation" still gives 3D rendering. `assetRoutes.ts` builds `sceneDelta` from `treatmentPhrases(sceneNode?.lookShift ?? {})`, joined with commas, without pace and avoid.

- [ ] **Step 4:** Run both files. Expected: PASS.

---

### Task 7: One list of treatment images

**Files:**
- Modify: `server/src/domain/treatment.ts`, `server/src/routes/treatmentRoutes.ts`, `server/src/services/projectValidation.ts:133-152`, `server/src/services/imageMediaPipeline.ts:299,322`, `server/src/services/projectService.ts:109-110,582-592,1453-1467`, `server/src/domain/aiActions.ts:16`, `server/src/services/shotBundleBuilder.ts`, `server/src/services/storyboardFramePrompt.ts`, `server/src/routes/assetRoutes.ts:821`
- Test: `server/test/routes/treatmentRoutes.test.ts`, `server/test/services/treatmentInheritance.test.ts`

**Interfaces:**
- Produces: `TreatmentImage`, `MAX_TREATMENT_IMAGES = 24`, `MAX_GUIDE_IMAGES = 2`, `guideImages(project, target)` returning `{ images: TreatmentImage[]; skippedReason?: 'scene-look-shift'; treatmentNodeId?: string }`. Node field `images`. AI action id `treatment.images`. Routes:
  - `POST /api/projects/:id/treatment/:nodeId/images` (upload)
  - `POST /api/projects/:id/treatment/:nodeId/images/generate`
  - `PATCH /api/projects/:id/treatment/:nodeId/images/:imageId` with `{ guide: boolean, replaceId?: string, revision: number }`
  - `DELETE /api/projects/:id/treatment/:nodeId/images/:imageId`

- [ ] **Step 1: Write the failing route test**, using the setup helpers of the existing approve test in `treatmentRoutes.test.ts` (`patchImage` wraps `app.inject` for the PATCH route and sends the current revision):

```ts
  it('guides shots with at most 2 images and swaps one out on request', async () => {
    expect((await patchImage('img_1', { guide: true })).statusCode).toBe(200);
    expect((await patchImage('img_2', { guide: true })).statusCode).toBe(200);
    const refused = await patchImage('img_3', { guide: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'GUIDE_LIMIT', guideIds: ['img_1', 'img_2'] });
    const swapped = await patchImage('img_3', { guide: true, replaceId: 'img_1' });
    expect(swapped.json().project.nodes.treatment.images.filter((image: TreatmentImage) => image.guideAt).map((image: TreatmentImage) => image.id)).toEqual(['img_2', 'img_3']);
  });
```

Seed `img_1` (uploaded) and `img_2`, `img_3` (generated), so the test also proves an uploaded image can guide shots.

- [ ] **Step 2:** Run `rtk npm --workspace=server test -- test/routes/treatmentRoutes.test.ts`. Expected: FAIL with 404.

- [ ] **Step 3: Replace both image schemas in `treatment.ts`**

```ts
export const MAX_TREATMENT_IMAGES = 24;
/** The shot bundle sends at most this many style references. */
export const MAX_GUIDE_IMAGES = 2;

export const treatmentImageSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    source: z.enum(['uploaded', 'generated']),
    name: z.string().max(200).optional(),
    prompt: z.string().min(1).optional(),
    modelId: z.string().max(200).optional(),
    createdAt: z.string().min(1),
    /** Set while this image guides the shots; the earliest comes first. */
    guideAt: z.string().min(1).optional(),
  })
  .strict();
export type TreatmentImage = z.infer<typeof treatmentImageSchema>;
```

Rename `effectiveStyleFrames` to `guideImages`; its last step becomes:

```ts
  const images = (treatmentNode.images ?? []).filter((image) => image.guideAt)
    .sort((a, b) => a.guideAt!.localeCompare(b.guideAt!));
  return { images, treatmentNodeId: treatmentNode.id };
```

- [ ] **Step 4: Merge the routes.** Move the four handlers to the paths above, keeping their revision checks, file cleanup and stale marking. Upload stores `source: 'uploaded'`; generation stores `source: 'generated'` with `prompt` and `modelId`. Both refuse to pass `MAX_TREATMENT_IMAGES`. Generation uses the guide images as references, then the newest uploads, up to the limit it uses today. The PATCH mutation body is:

```ts
      const image = (target.images ?? []).find((item) => item.id === imageId);
      if (!image) fail('Treatment image not found.', 404);
      const before = captureShotTreatment(fresh);
      if (body.guide && !image.guideAt) {
        const replaced = target.images!.find((item) => item.id === body.replaceId);
        if (replaced) delete replaced.guideAt;
        const guides = target.images!.filter((item) => item.guideAt);
        if (guides.length >= MAX_GUIDE_IMAGES) {
          throw Object.assign(new Error('Two images already guide the shots. Choose one to replace.'),
            { statusCode: 409, code: 'GUIDE_LIMIT', guideIds: guides.map((item) => item.id) });
        }
        image.guideAt = new Date().toISOString();
      } else if (!body.guide) {
        delete image.guideAt;
      }
      markTreatmentChanges(fresh, before);
```

Catch that error in the handler and reply with `{ success: false, error, code, guideIds }`, because the client needs `guideIds`.

- [ ] **Step 5: Update the readers.** `projectValidation.ts` checks one `images` list (schema, 24 maximum, 2 guides maximum, safe path, Treatment nodes only). `imageMediaPipeline.ts` checks `node.images` for references and uses the single kind `'treatment-image'`. The bundle drops `.slice(0, 2)`, since the limit now holds in the data; its reference `source` becomes `'treatmentImage'` and `frameId` becomes `imageId`. In the two places `projectService.ts` builds a Treatment from the wizard, use:

```ts
      const treatmentFields: TreatmentFields = treatmentFieldsSchema.parse({
        feel: [genConfig.customMood || genConfig.mood, genConfig.tone].filter(Boolean).join(', ').slice(0, 500) || undefined,
        ...lookFromWizard(branch.customLook || genConfig.look || branch.aesthetic),
        lighting: genConfig.lighting || undefined,
        palette: genConfig.monochrome ? BLACK_AND_WHITE
          : /^#[0-9a-f]{6}$/i.test(genConfig.paletteAccent ?? '') ? [genConfig.paletteAccent] : undefined,
        pace: genConfig.pacing?.trim() || undefined,
        avoid: genConfig.negativeGuards?.length ? genConfig.negativeGuards : undefined,
      });
```

with this helper beside it:

```ts
/** A picked look is stored as its preset; anything else is the director's own words. */
function lookFromWizard(look: string | undefined): Pick<TreatmentFields, 'lookPresetId' | 'lookWords'> {
  const preset = LOOK_PRESETS.find(({ name }) => name === look?.trim());
  return preset ? { lookPresetId: preset.id } : look?.trim() ? { lookWords: look.trim().slice(0, 500) } : {};
}
```

Use the same expression in both places. An empty project's Treatment starts as `{}` instead of copying `basePresetId`. Drop `grainIntensity` from the wizard's request and schema.

- [ ] **Step 6:** Run `rtk npm --workspace=server run check` and `rtk npm --workspace=server test`. Expected: no new failures.

---

### Task 8: Treatment fields in the client

**Files:**
- Modify: `client/src/types.ts`, `client/src/components/canvas/hud/{TreatmentFloatingHud,LookShiftSection}.tsx`, `client/src/components/canvas/graph/nodeStatus.ts`, `client/src/components/tree/CustomVersionNode.tsx`, `client/src/components/writing/TreatmentBar.tsx`, `client/src/components/project/{ProjectStyleEditor,NewProjectWizard}.tsx`
- Create: `client/src/components/treatment/TreatmentFieldInputs.tsx`
- Test: `client/src/components/canvas/hud/TreatmentFloatingHud.test.ts`, `client/src/components/canvas/graph/nodeStatus.test.ts`

**Interfaces:**
- Produces: `GrainSelect`, `HazeSelect` and `PaletteInput`, each `{ value, onChange(next: T | undefined): void, id: string }`. Slice 2's Treatment section reuses them.

- [ ] **Step 1: Create the shared inputs**

```tsx
import { BLACK_AND_WHITE, GRAIN_LEVELS, HAZE_LEVELS, type TreatmentFields } from '../../../../server/src/domain/treatment';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';

const NOT_SET = '__not_set__';
const label = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');

function LevelSelect<T extends string>({ id, value, levels, onChange }: {
  id: string; value: T | undefined; levels: readonly T[]; onChange: (next: T | undefined) => void;
}) {
  return (
    <Select value={value ?? NOT_SET} onValueChange={(next) => onChange(next === NOT_SET ? undefined : (next as T))}>
      <SelectTrigger id={id}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NOT_SET}>Not set</SelectItem>
        {levels.map((level) => <SelectItem key={level} value={level}>{label(level)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

type FieldProps<K extends keyof TreatmentFields> = {
  id: string; value: TreatmentFields[K]; onChange: (next: TreatmentFields[K]) => void;
};
export const GrainSelect = (props: FieldProps<'grain'>) => <LevelSelect {...props} levels={GRAIN_LEVELS} />;
export const HazeSelect = (props: FieldProps<'haze'>) => <LevelSelect {...props} levels={HAZE_LEVELS} />;

export function PaletteInput({ id, value, onChange }: FieldProps<'palette'>) {
  const colours = Array.isArray(value) ? value : [];
  const set = (next: string[]) => onChange(next.length ? next : undefined);
  return (
    <div id={id} role="group" aria-label="Palette" className="flex flex-wrap items-center gap-2">
      {colours.map((colour, index) => (
        <span key={index} className="flex items-center gap-1">
          <input type="color" aria-label={`Colour ${index + 1}`} value={colour}
            onChange={(e) => set(colours.map((old, i) => (i === index ? e.target.value : old)))} />
          <Button variant="ghost" size="sm" aria-label={`Remove colour ${index + 1}`} onClick={() => set(colours.filter((_, i) => i !== index))}>Remove</Button>
        </span>
      ))}
      {value !== BLACK_AND_WHITE && colours.length < 3 && (
        <Button variant="ghost" size="sm" onClick={() => set([...colours, '#888888'])}>Add colour</Button>
      )}
      <Button variant="ghost" size="sm" aria-pressed={value === BLACK_AND_WHITE}
        onClick={() => onChange(value === BLACK_AND_WHITE ? undefined : BLACK_AND_WHITE)}>Black and white</Button>
    </div>
  );
}
```

- [ ] **Step 2: Switch `TreatmentFloatingHud`.** The Look preset select lists `LOOK_PRESETS` by name plus "Not set". Fields in order: Feel, Look preset, Look in your words, Grain, Haze, Light, Palette, Pace, Avoid, Images. Replace the per-key clean-up at lines 85 to 116 with:

```ts
export function cleanTreatment(fields: TreatmentFields): TreatmentFields {
  return Object.fromEntries(Object.entries(fields)
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : Array.isArray(value) ? value.map((item) => item.trim()).filter(Boolean) : value])
    .filter(([, value]) => value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)));
}
```

The copied brief uses `describeTreatment(cleanedDraft)`. Moodboard and Style frames become one Images grid with Add, Generate and Delete, and a "Guides shots" toggle on every image. On `GUIDE_LIMIT`, open the existing `DropdownMenu` listing the two guides under "Replace which image?", and repeat the PATCH with the chosen `replaceId`.

- [ ] **Step 3: Switch `LookShiftSection`.** `TREATMENT_FIELD_META` becomes Feel, Look preset, Look in your words, Grain, Haze, Light, Palette, Pace, Avoid. Use the shared inputs for grain, haze and palette. `defaultPrefill` returns the inherited value, else `'subtle'` for grain and haze, `['#888888']` for palette, `[]` for avoid and `''` for text. `formatFieldValue` prints palette arrays joined with commas and `Black and white`.

- [ ] **Step 4: Switch the readers.** `nodeStatus.ts` treats any `images` as content and an image with `guideAt` as an approved look. `CustomVersionNode` and `TreatmentBar` show guide images. `ProjectStyleEditor.tsx:106` reads `lookWords`. The wizard stops sending `grainIntensity`. In `useShotListController.ts`, `ScriptFloatingHud.tsx`, `TreatmentBar.tsx` and `WritingWorkspace.tsx`, import `describeTreatment` from `domain/treatmentPrompt`.

- [ ] **Step 5: Update tests.** In `TreatmentFloatingHud.test.ts` add:

```ts
  it('drops empty fields so they stay "not set"', () => {
    expect(cleanTreatment({ feel: '  ', lookWords: ' Warm ', avoid: [' '], grain: 'none' })).toEqual({ lookWords: 'Warm', grain: 'none' });
  });
```

Move the `nodeStatus` fixtures to `images`.

- [ ] **Step 6:** Run `rtk npm run check`, `rtk npm run lint` and `rtk npm test`. Expected: no new failures. Then search for leftovers: `rtk grep -rnE "readBrief|styleFrames|moodboard|paletteAccent|cutRhythm|hazeAtmosphere|effectiveStyleFrames" server/src client/src`. Allowed hits: `paletteAccent` in the project style form and the wizard request.

- [ ] **Step 7: Commit Tasks 4 to 8**

```bash
git add server client
git commit -m "Reduce the Treatment to its agreed fields and send all of it to every prompt"
```

---

### Task 9: Verify the slice

**Files:**
- Create: `e2e/brief-and-treatment.spec.ts`
- Modify: specs that set the retired fields, `docs/flow-redesign.md` (Treatment's field list and image lists), `docs/linear-direction-and-shot-room.md` (mark slice 1 built)

- [ ] **Step 1: Write the e2e spec**, creating the project with the helpers in `e2e/fixtures.ts`:
  1. Set the Idea's Runtime to 45 and see the Story's brief show 45s.
  2. Change the Story to 60, then the Idea to 90; the Story still shows 60s.
  3. Clear the Story's Runtime; it shows 90s.
  4. Set Grain to Heavy and Palette to Black and white, reload, and see both kept. Set Grain to Not set, reload, and see "Not set".
- [ ] **Step 2:** Run it, then the specs this slice touches: `writing-workspace`, `canvas-graph`, `project-saving`, `integrity`, `film-draft`, `scifi-audit-fixes`.
- [ ] **Step 3:** Start `verify-server` and `verify-client`, create a project, and check the brief form, Treatment form and Scene look changes in the Linear and Nodes workspaces, in light and dark. Check the console for errors.
- [ ] **Step 4:** With the Treatment empty, open "What the model receives" on a shot and confirm it has no grain, haze, palette or lighting words. Set each field and confirm its words appear.
- [ ] **Step 5:** Run the full e2e suite once and compare: `node scripts/e2e-diff.mjs <scratch>/r.json`.
- [ ] **Step 6:** One Codex review of the slice, read-only. Fix confirmed findings.
- [ ] **Step 7: Commit**

```bash
git add e2e docs
git commit -m "Cover the brief and Treatment fields end to end"
```
