# Script Sound and Side Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Every spoken line and sound cue in Linear's script can be made and heard where it is written, and Play joins the side tools without ever generating anything.

**Architecture:** The logic the node workspace already has (take state, make/poll, the read loop, sound item writes) moves into `client/src/services/*` and both workspaces call it. Linear adds one hook (`useScriptSound`) and small controls in the script's rows. The script draft stops carrying voices, so a finished voice no longer looks like a foreign edit. Play builds its playlist in the browser from what is stored. The tools bar gets one optional `play` prop, fed by the script reader or by the Edit step's own player.

**Tech Stack:** React, TypeScript, Tailwind container queries, Fastify, zod, Vitest, Playwright.

Spec: `docs/superpowers/specs/2026-12-24-living-script-design.md`, sections 4 and 5. Line numbers are from commit `523ac14`.

## Global Constraints

- Prefix shell commands with `rtk`. End commit messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Pre-release: remove old paths, add no compatibility code.
- Play never calls `POST /scripts/:id/read`, `/voice` or `/sound/generate`.
- Tests use mock providers only. No paid run. One e2e command at a time; no edits in `client/` during a run.
- Everything works by keyboard, with reduced motion, in both themes, and nothing new needs hover.
- Undo and Redo (`history?: ToolHistory`) belong to another plan. Leave no placeholder for them.
- "Watch the film" and the film strip stay removed.
- `verify-server` must be restarted after a `server/src` change.

## Decisions

| Question | Answer |
| --- | --- |
| Shared logic | Moved to `services/voiceTakes.ts`, `lineVoice.ts`, `sceneSound.ts`, `readAloud.ts`. The node workspace is switched to them in the same task that creates each. |
| Playlist without generating | `sceneReadSteps` (pure, client) reads the draft, the stored voices and the Scene's sound items. No new route. `/read` stays as it is for Nodes. |
| Line to take | `voice.preferredTakeId` of the line with the same id in the active script, else its newest take. |
| Stale | Compared with the **draft's** words, so it shows while typing. Voice settings are compared only when the character has a cast voice; the client cannot know the server's default voice. |
| Cue to sound | `resolveSceneNodeForScriptScene` (the active variant), then the item whose `cue` has the same script, scene and element, as the server matches it. Its selected take plays. |
| Unsaved draft | Blocked draft: say why, send nothing. Otherwise flush the page's save, then start. A 409 from background work is answered by reading the project and retrying, up to 3 times. |
| Cost (decided) | Every button that generates says its cost beside it, always visible, and is described by that note (`aria-describedby`): "Hosted, may cost · engine" with a warning sign, or a quiet "Local, free · engine". One press still makes it, with no dialog. Play, library, file and "Use the take that fits" say nothing. There is no note above the scene, because no press makes several lines. |
| Which engine | `voiceCost` settles it in the client with the server's own `resolveDialogueLineVoiceSettings`: the line's override, then the character's voice, then the chosen model. The catalog the page already loads (`useAiAction`) says local or hosted. An engine the catalog does not list says "May cost". |
| Words changed after a take (decided) | Play still uses the old take, and its warning stays. |
| Players | Script: the new reader. Edit: its own `usePlayback`. Previs and Takes: no Play for now (decided), because the stage draws stills and the real players are inside the shot room, where the bar is hidden. |
| Layout | The 76 px gutter cannot hold a cost note, so it holds only what is free: Play, or a cue's Add sound menu. From 860 px of page width that sits under the type label; below that, both are a row above the line. Make voice and Make again sit in a row under the line's text, with the note right after the button. The row wraps, so on a narrow page the note drops under its button and never covers the text. This moves Make voice from beside the label, where the spec put it. |
| Bar under 1024 px | Still a row. Play takes the place of All generations, so there are never more than three tools and `TOOLS_SPACE` stays 164. |
| Shot room | The bar is hidden there, as today, so opening a room stops the sound. |

## File map

| File | Role |
| --- | --- |
| `client/src/services/voiceTakes.ts` (new) | State of a line's voice |
| `client/src/services/readAloud.ts` (new) | Read steps and the loop that plays them |
| `client/src/services/rebasedWrite.ts` (new) | A short write that survives a 409 |
| `client/src/services/lineVoice.ts` (new) | Make or prefer a line's take |
| `client/src/services/sceneSound.ts` (new) | Add a sound item or a take to it |
| `client/src/services/soleSound.ts` (new) | One thing sounds at a time |
| `client/src/components/writing/scriptVoices.ts` (new) | Scenes without voices, and voices by line |
| `client/src/components/writing/sceneRead.ts` (new) | Playlist of one scene, and cue lookup |
| `client/src/components/writing/useScriptSound.ts` (new) | Linear's state for making and playing |
| `client/src/components/writing/soundCost.ts` (new) | What one press costs, and on which engine |
| `client/src/components/writing/ScriptSoundControls.tsx` (new) | The controls in the rows |
| `e2e/script-sound.spec.ts` (new) | The whole flow |

---

### Task 1: One home for take state and the read loop

**Files:**
- Create: `client/src/services/voiceTakes.ts`, `client/src/services/readAloud.ts`, `client/src/services/readAloud.test.ts`
- Modify: `client/src/components/canvas/hud/VoiceTakeStatus.tsx:2-82`, `DialogueVoiceRow.tsx:12`, `TableReadControls.tsx:3-37,110-133`, `phase4bVoiceAndCast.test.ts:2-6` (all in `canvas/hud`)

**Interfaces:**
- Produces: `isDialogueTakeStaleClient(beat, take, settings?)`, `dialogueVoiceRowState(beat, settings?)`, `DialogueVoiceRowState` (unchanged signatures, new home); `lineVoice(beat, assets?): LineVoice`; `ReadStep`, `SoundMix`, `buildTableReadSteps(playlist): ReadStep[]`, `playReadSteps(steps, urlOf, signal, onStep): Promise<void>`

- [x] **Step 1: Write the failing test** `client/src/services/readAloud.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoiceSettings, VoiceTakeRecord } from '../../../server/src/domain/voiceContracts';

const played: string[] = [];
vi.mock('./audioAudition', () => ({
  playClip: vi.fn(async (url: string) => { played.push(`clip ${url}`); }),
  playMixedClip: vi.fn(async (url: string) => { played.push(`mix ${url}`); }),
  waitForPause: vi.fn(async (seconds: number) => { played.push(`wait ${seconds}`); }),
}));
import { playReadSteps, type ReadStep } from './readAloud';
import { lineVoice } from './voiceTakes';

const mix = { fadeInSec: 0, fadeOutSec: 0, gainDb: 0, loop: false };
const steps: ReadStep[] = [
  { kind: 'pause', elementId: 'a', pauseSec: 0.6 },
  { kind: 'dialogue', elementId: 'b', audioUrl: 'v.wav', gapAfterSec: 0.4 },
  { kind: 'sound', elementId: 'c', audioUrl: 's.wav', mix },
];
beforeEach(() => { played.length = 0; });

describe('reading aloud', () => {
  it('plays in order and names each step', async () => {
    const seen: string[] = [];
    await playReadSteps(steps, (file) => `/m/${file}`, new AbortController().signal, (step) => seen.push(step.elementId));
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(played).toEqual(['wait 0.6', 'clip /m/v.wav', 'wait 0.4', 'mix /m/s.wav']);
  });
  it('stops at once when aborted', async () => {
    const run = new AbortController();
    await playReadSteps(steps, (file) => file, run.signal, (step) => { if (step.elementId === 'b') run.abort(); });
    expect(played).toEqual(['wait 0.6']);
  });
});

const settings: VoiceSettings = { providerId: 'gemini', modelId: 'm', voiceId: 'Kore', language: 'en-US', deliveryPreset: 'neutral', directionText: '' };
const take = (id: string, line: string, voiceId = 'Kore'): VoiceTakeRecord => ({
  id, label: id, audioUrl: `${id}.wav`, durationSec: 1, sampleRate: 24000, channels: 1, waveform: [], contentHash: 'h',
  transcriptSnapshot: line, inputFingerprint: 'f', settingsSnapshot: { ...settings, voiceId }, characterAssetIdSnapshot: 'mara', createdAt: '2026-01-01',
});
const line = (text: string, takes: VoiceTakeRecord[], preferredTakeId?: string) =>
  ({ speakerId: 'mara', line: text, voice: { takes, preferredTakeId } });

describe('the voice of a line', () => {
  it('asks for one, plays it, and tells old words from an old voice', () => {
    expect(lineVoice(line('Hi', []))).toEqual({ kind: 'make' });
    expect(lineVoice(line('Hi', [take('t', 'Hi')], 't'))).toEqual({ kind: 'play', take: take('t', 'Hi') });
    expect(lineVoice(line('Hello', [take('t', 'Hi')], 't'))).toMatchObject({ old: 'words', fits: undefined });
    expect(lineVoice(line('Hello', [take('t', 'Hi'), take('u', 'Hello')], 't'))).toMatchObject({ old: 'words', fits: 'u' });
  });
  it('compares voices only when the character has one', () => {
    const beat = line('Hi', [take('t', 'Hi', 'Puck')], 't');
    expect(lineVoice(beat, {})).not.toHaveProperty('old');
    expect(lineVoice(beat, { mara: { voiceProfile: { settings } } })).toMatchObject({ old: 'voice' });
  });
});
```

- [x] **Step 2: Run it.** `rtk npx vitest run --config client/vitest.config.ts client/src/services/readAloud.test.ts` — expect FAIL (modules missing).

- [x] **Step 3: Create `voiceTakes.ts`.** Move `DialogueVoiceRowState`, `isDialogueTakeStaleClient` and `dialogueVoiceRowState` from `VoiceTakeStatus.tsx` (lines 8 and 36-82) unchanged, under these imports, and add `lineVoice`:

```ts
import {
  preferredDialogueTake, resolveDialogueLineVoiceSettings,
  type DialogueBeatLike, type VoiceTakeRecord,
} from '../../../server/src/domain/voiceContracts';

type VoicedLine = Pick<DialogueBeatLike, 'line' | 'speakerId' | 'delivery' | 'voice'>;
export type VoiceCast = NonNullable<Parameters<typeof resolveDialogueLineVoiceSettings>[2]>;

/** What a line's voice should be now, when its character has a voice. Without one only the server knows the default. */
function castSettings(beat: VoicedLine, assets?: VoiceCast) {
  const asset = assets?.[beat.speakerId];
  const own = asset?.voiceVariants?.[0]?.settings ?? asset?.voiceProfile?.settings;
  return own && resolveDialogueLineVoiceSettings(own, beat, assets);
}

/** `old`: what changed since the take was made. `fits`: another take that says the line as it is now. */
export type LineVoice =
  | { kind: 'make' }
  | { kind: 'play'; take: VoiceTakeRecord; old?: 'words' | 'voice'; fits?: string };

export function lineVoice(beat: VoicedLine, assets?: VoiceCast): LineVoice {
  const takes = beat.voice?.takes ?? [];
  const take = preferredDialogueTake(beat) ?? takes.at(-1);
  if (!take) return { kind: 'make' };
  const settings = castSettings(beat, assets);
  if (!isDialogueTakeStaleClient(beat, take, settings)) return { kind: 'play', take };
  return {
    kind: 'play',
    take,
    old: take.transcriptSnapshot.trim() === beat.line.trim() ? 'voice' : 'words',
    fits: takes.find((other) => !isDialogueTakeStaleClient(beat, other, settings))?.id,
  };
}
```

- [x] **Step 4: Create `readAloud.ts`**

```ts
import type { TableReadPlaylistItem } from '../../../server/src/services/voiceGenerationService';
import { playClip, playMixedClip, waitForPause } from './audioAudition';

export type SoundMix = Parameters<typeof playMixedClip>[2];
export type ReadStep =
  | { kind: 'dialogue'; elementId: string; audioUrl: string; gapAfterSec: number }
  | { kind: 'sound'; elementId: string; audioUrl: string; mix: SoundMix }
  | { kind: 'pause'; elementId: string; pauseSec: number };

export const LINE_GAP_SEC = 0.4;

export function buildTableReadSteps(playlist: readonly TableReadPlaylistItem[]): ReadStep[] {
  return playlist.flatMap((item): ReadStep[] => {
    if (item.kind === 'dialogue') {
      return item.audioUrl ? [{ kind: 'dialogue', elementId: item.elementId, audioUrl: item.audioUrl, gapAfterSec: LINE_GAP_SEC }] : [];
    }
    return [{ kind: 'pause', elementId: item.elementId, pauseSec: item.pauseSec }];
  });
}

/** Plays the steps one after another until they end or `signal` aborts. */
export async function playReadSteps(
  steps: readonly ReadStep[], urlOf: (file: string) => string, signal: AbortSignal, onStep: (step: ReadStep) => void,
) {
  for (const step of steps) {
    if (signal.aborted) return;
    onStep(step);
    if (signal.aborted) return;
    if (step.kind === 'pause') await waitForPause(step.pauseSec, signal);
    else if (step.kind === 'sound') await playMixedClip(urlOf(step.audioUrl), signal, step.mix);
    else {
      await playClip(urlOf(step.audioUrl), signal);
      await waitForPause(step.gapAfterSec, signal);
    }
  }
}
```

- [x] **Step 5: Switch the node workspace over.**
  - `VoiceTakeStatus.tsx` keeps only `states` and the icon, with `import type { DialogueVoiceRowState } from '../../../services/voiceTakes';`.
  - `DialogueVoiceRow.tsx:12` becomes two imports: `VoiceTakeStatus` from `./VoiceTakeStatus`, the two functions from `../../../services/voiceTakes`.
  - `TableReadControls.tsx`: delete `TableReadStep` and `buildTableReadSteps`; import `startAudition` from `audioAudition`, `buildTableReadSteps` and `playReadSteps` from `../../../services/readAloud`, and `mediaUrl` from `../../timeline/productionAssembly`. Replace the `for (const step of steps)` loop with:

```ts
      await playReadSteps(steps, (file) => mediaUrl(project.id, file), run.signal, (step) => {
        if (step.kind === 'dialogue') onActiveLineChange?.(step.elementId);
      });
```
  - `phase4bVoiceAndCast.test.ts`: import from `../../../services/voiceTakes` and `../../../services/readAloud`.

- [x] **Step 6: Run** `rtk npx vitest run --config client/vitest.config.ts client/src/services/readAloud.test.ts client/src/components/canvas/hud/phase4bVoiceAndCast.test.ts` — expect PASS. Then `rtk npm run check`.
- [x] **Step 7: Commit** `Share voice take state and the read loop between workspaces`

---

### Task 2: A finished voice is not a foreign edit

Today a voice changes `scriptNode.artifacts.scenes`, so a half-typed draft reports a server change and stops saving. The server already ignores a client's `voice` and keeps its own by line id, so the draft does not need it.

**Files:**
- Create: `client/src/components/writing/scriptVoices.ts`, `scriptVoices.test.ts` (same folder), `client/src/services/rebasedWrite.ts`, `rebasedWrite.test.ts` (same folder)
- Modify: `client/src/components/writing/ScriptEditor.tsx:31,131-134,444,475-497,530-548`, `ScreenplayAssistant.tsx:193-195`, `screenplayLayout.ts:27`

**Interfaces:**
- Produces: `withoutVoices(scenes): ScreenplayScene[]`, `voicesByLine(scenes): Map<string, DialogueVoice>`, `rebasedWrite<T>(projectId, send: (revision: number, rebases: boolean) => Promise<T>, accept?: (fresh: FilmProject) => boolean): Promise<T>`

- [x] **Step 1: Failing tests**

```ts
// client/src/components/writing/scriptVoices.test.ts
import { expect, it } from 'vitest';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import { voicesByLine, withoutVoices } from './scriptVoices';

const scenes = (voice?: object) => [{ id: 's', slugline: 'INT. A - DAY', objective: '', elements: [
  { id: 'a', kind: 'action', description: 'x' },
  { id: 'b', kind: 'dialogue', speakerId: 'm', speaker: 'MARA', line: 'Hi', channel: 'on_screen', ...(voice && { voice }) },
] }] as unknown as ScreenplayScene[];

it('compares scripts by their words, and finds the voices by line', () => {
  const voice = { takes: [], preferredTakeId: 't' };
  expect(JSON.stringify(withoutVoices(scenes(voice)))).toBe(JSON.stringify(scenes()));
  expect([...voicesByLine(scenes(voice))]).toEqual([['b', voice]]);
});
```

```ts
// client/src/services/rebasedWrite.test.ts
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { rebasedWrite } from './rebasedWrite';

const { read } = vi.hoisted(() => ({ read: vi.fn(async () => ({ id: 'p', nodes: {}, revision: 2 })) }));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), apiJson: read }));
beforeEach(() => { read.mockClear(); });

it('reads the project and tries again after a conflict', async () => {
  const send = vi.fn().mockRejectedValueOnce(new ApiError('changed', 409)).mockResolvedValue('done');
  await expect(rebasedWrite('p', send)).resolves.toBe('done');
  expect(read).toHaveBeenCalledTimes(1);
});
it('gives up when the newer project does not suit, and on other errors', async () => {
  const conflict = vi.fn().mockRejectedValue(new ApiError('changed', 409));
  await expect(rebasedWrite('p', conflict, () => false)).rejects.toThrow('changed');
  expect(conflict).toHaveBeenCalledTimes(1);
  await expect(rebasedWrite('p', vi.fn().mockRejectedValue(new ApiError('bad', 422)))).rejects.toThrow('bad');
});
```

- [x] **Step 2: Run** `rtk npx vitest run --config client/vitest.config.ts client/src/components/writing/scriptVoices.test.ts client/src/services/rebasedWrite.test.ts` — expect FAIL.

- [x] **Step 3: Implement**

```ts
// client/src/components/writing/scriptVoices.ts
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { DialogueVoice } from '../../../../server/src/domain/voiceContracts';

/** The script as written. Voices are made beside it, so they are no change to it. */
export const withoutVoices = (scenes: readonly ScreenplayScene[]): ScreenplayScene[] =>
  scenes.map((scene) => ({
    ...scene,
    elements: scene.elements.map((beat) => {
      if (beat.kind !== 'dialogue') return beat;
      const { voice: _voice, ...words } = beat;
      return words;
    }),
  }));

export const voicesByLine = (scenes: readonly ScreenplayScene[]) =>
  new Map<string, DialogueVoice>(scenes.flatMap((scene) => scene.elements.flatMap((beat) =>
    beat.kind === 'dialogue' && beat.voice ? [[beat.id, beat.voice] as const] : [])));
```

```ts
// client/src/services/rebasedWrite.ts
import type { FilmProject } from '../types';
import { ApiError, apiJson, decisionRequired, projectRevision } from './api';
import { projectSaveState } from './projectSaveState';

/**
 * Sends a short write again on the newest project when background work saved something first.
 * `accept` looks at that project and says whether the write still stands.
 */
export async function rebasedWrite<T>(
  projectId: string,
  send: (revision: number, rebases: boolean) => Promise<T>,
  accept: (fresh: FilmProject) => boolean = () => true,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const rebases = attempt < 3 && projectSaveState(projectId).canRebase();
    try {
      return await send(projectRevision(projectId), rebases);
    } catch (error) {
      if (!rebases || decisionRequired(error) || !(error instanceof ApiError) || error.status !== 409) throw error;
      // Reading it also makes its revision the known one.
      if (!accept(await apiJson<FilmProject>(`/api/projects/${projectId}`))) throw error;
    }
  }
}
```

- [x] **Step 4: Use them in `ScriptEditor.tsx`.**
  - `initialScenes` memo returns `withoutVoices(scriptNode.artifacts.scenes)` instead of the raw list.
  - Delete line 444 (`...(el.voice ? …)`).
  - Declare `let scriptMoved = false;` beside `wasInitialCreation` (line 393) and `const savedWords = savedSignature;` beside `savingSignature` (line 390).
  - Replace lines 475-492 (the `apiFetch` call and `res.json()`) with:

```ts
      let node: VersionNode = targetNode;
      const data = await rebasedWrite(
        currentProject.id,
        (_revision, rebases) => apiJson<{ success?: boolean; error?: string; project?: FilmProject }>(
          `/api/projects/${currentProject.id}/nodes/${node.id}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...(removedScenes && decisionRevision.current !== undefined
                ? { 'x-project-revision': String(decisionRevision.current) }
                : {}),
            },
            body: JSON.stringify({
              artifacts: { ...(node.artifacts ?? {}), scenes: resolvedScenes },
              ...(removedScenes ? { removedScenes } : {}),
            }),
            errorToast: false,
            // What to do with removed scenes was decided about one version only.
            rebases: rebases && !removedScenes,
          },
        ),
        (fresh) => {
          const newest = fresh.nodes[node.id];
          if (removedScenes) return false;
          if (!newest || JSON.stringify(withoutVoices(newest.artifacts?.scenes ?? [])) !== savedWords) {
            scriptMoved = true;
            onUpdateProject(fresh);
            return false;
          }
          node = newest;
          return true;
        },
      );
```
  - Line 493 becomes `if (data.project) {`; line 494 `const savedNode = data.project.nodes[targetNode.id];`; the `normalized` value becomes `withoutVoices(Array.isArray(savedNode?.artifacts?.scenes) ? savedNode.artifacts.scenes : resolvedScenes)`.
  - In `catch`, after the `needsDecision` block: `if (scriptMoved) { setServerChangedDuringEdit(true); return false; }`.
  - Add `rebases: true` to the `useHudDraft` options (line 545). The save now writes only its own words onto the newest script.
  - Imports: `rebasedWrite`, `withoutVoices`; drop `apiFetch` if unused.
  - `ScreenplayAssistant.tsx`: delete the "Existing voice takes will be unlinked." block (193-195) and drop `voice: undefined` in `screenplayLayout.ts:27`. The server keeps the takes; the row will say they are old.

- [x] **Step 5: Run** the two new tests plus `client/src/components/writing/scriptDraftReliability.test.ts client/src/components/writing/screenplayLayout.test.ts` with the same vitest command — expect PASS. Then `rtk npm run check`, and `rtk npx playwright test e2e/writing-workspace.spec.ts`.
- [x] **Step 6: Commit** `Keep voices out of the script draft and save it over background work`

---

### Task 3: A new take can become the one in use

`startLineVoiceGeneration` never replaces a preferred take, and a second sound take is not selected. Linear shows one sound per line, so Make again must switch to it. Nodes keeps its behaviour.

**Files:**
- Modify: `server/src/routes/voiceRoutes.ts:135`, `server/src/services/voiceGenerationService.ts:823-830,927-937`, `server/src/routes/soundRoutes.ts:46-64,96-117,276,332`
- Test: `server/test/services/voiceRoutes.test.ts`, `server/test/services/soundRoutes.test.ts`

**Interfaces:**
- Produces: `prefer?: boolean` in the line voice body; `select?: boolean` in `/sound/import` (both shapes) and `/sound/generate`

- [x] **Step 1: Failing tests.** In `voiceRoutes.test.ts`, inside `describe('line voice routes')`:

```ts
  it('puts a new take in use only when asked', async () => {
    const { app, root, projectId, scriptId, voiceService } = await setupServer();
    try {
      const voice = async () => ((await ProjectService.loadProject(root, { trackOpened: false }))
        .nodes[scriptId].artifacts.scenes![0].elements[1] as any).voice;
      const make = async (extra: object) => {
        const { revision = 0 } = await ProjectService.loadProject(root, { trackOpened: false });
        const res = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/scripts/${scriptId}/lines/dlg_1/voice`,
          payload: { revision, fresh: true, ...extra } });
        expect(res.statusCode, res.body).toBe(200);
        await voiceService.waitForAllWorkers();
      };
      await make({});
      await make({});
      expect((await voice()).preferredTakeId).toBe((await voice()).takes[0].id);
      await make({ prefer: true });
      expect((await voice()).preferredTakeId).toBe((await voice()).takes[2].id);
    } finally {
      await app.close();
    }
  });
```

In `soundRoutes.test.ts`, after the `imported` assertions (line 80), before the `/import` 400 check:

```ts
    let revision = imported.json().project.revision;
    const importAgain = async (extra: object) => {
      const res = await server.inject({ method: 'POST', url: `${url}/import?itemId=${itemId}`,
        payload: { revision, base64: stereoWav(), mimeType: 'audio/wav', ...extra } });
      expect(res.statusCode, res.body).toBe(200);
      ({ revision } = res.json().project);
      return { take: res.json().take, spec: res.json().project.nodes[scene.id].soundItems[0].spec };
    };
    expect((await importAgain({})).spec.selectedTakeId).toBe(imported.json().take.id);
    const chosen = await importAgain({ select: true });
    expect(chosen.spec.selectedTakeId).toBe(chosen.take.id);
```

Then change the later uses of `imported.json().project.revision` in that test to `revision`, and the final `toHaveLength(1)` to `toHaveLength(3)`.

- [x] **Step 2: Run** `rtk npm --workspace=server test -- test/services/voiceRoutes.test.ts test/services/soundRoutes.test.ts` — expect FAIL (400, unknown key).

- [x] **Step 3: Implement.**
  - `voiceRoutes.ts`, after `label`: `prefer: z.boolean().optional(),`.
  - `startLineVoiceGeneration` input: `/** Puts the new take in use, unless another was chosen meanwhile. */ prefer?: boolean;`. In its `attachTakeToLine` call add `originalPreferredTakeId: beat.voice?.preferredTakeId,` after `defaults,` and pass `{ jobId, makePreferredIfStaleOrEmpty: input.prefer }`.
  - `soundRoutes.ts`: add `select: z.boolean().optional(),` to `generateSoundSchema` and to both objects of `importSoundSchema`; give `attachSoundTake` a last parameter `select?: boolean`; line 115 becomes `if (take.musicCredit || select) spec.selectedTakeId = take.id;`; pass `body.select` in both calls (276 and 332).

- [x] **Step 4: Run** the same command — expect PASS. Then `rtk npm run check`.
- [x] **Step 5: Commit** `Let a new voice or sound take be put in use as it is made`

---

### Task 4: Shared writes for voices and sounds

**Files:**
- Create: `client/src/services/lineVoice.ts`, `client/src/services/sceneSound.ts`, `client/src/services/lineVoice.test.ts`
- Modify: `client/src/components/canvas/hud/ScriptFloatingHud.tsx:486-565`, `SceneSoundSection.tsx:119-137,289-367`

**Interfaces:**
- Consumes: `rebasedWrite` (Task 2), `prefer`/`select` (Task 3)
- Produces: `makeLineVoice(projectId, scriptId, elementId, options?: { fresh?; prefer?; providerId?; modelId? }): Promise<FilmProject>`, `preferLineVoice(projectId, scriptId, elementId, takeId): Promise<FilmProject>`, `addSoundItem(projectId, nodeId, body: { cueId: string } | { title: string }): Promise<{ project; itemId }>`, `SoundSource`, `addSoundTake(projectId, nodeId, itemId, source, select?): Promise<FilmProject>`

- [x] **Step 1: Failing test** `client/src/services/lineVoice.test.ts`

```ts
import { afterEach, expect, it, vi } from 'vitest';
const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), apiJson: call }));
import { makeLineVoice } from './lineVoice';

afterEach(() => { call.mockReset(); });
const project = { id: 'p', nodes: {} };

it('starts one job, waits for it and returns the project', async () => {
  call.mockResolvedValueOnce({ job: { id: 'j' } })
    .mockResolvedValueOnce({ job: { status: 'complete' }, project });
  await expect(makeLineVoice('p', 's', 'l', { prefer: true, providerId: 'gemini', modelId: 'm' })).resolves.toBe(project);
  expect(JSON.parse(call.mock.calls[0][1].body)).toEqual({ revision: 0, prefer: true, providerId: 'gemini', modelId: 'm' });
  expect(call.mock.calls[1][0]).toBe('/api/projects/p/scripts/s/voice-jobs/j');
});
it('says when the words changed while it was made', async () => {
  call.mockResolvedValueOnce({ job: { id: 'j' } }).mockResolvedValueOnce({ job: { status: 'conflict' }, project });
  await expect(makeLineVoice('p', 's', 'l')).rejects.toThrow('The line changed while its voice was made. Make it again.');
});
```

- [x] **Step 2: Run** `rtk npx vitest run --config client/vitest.config.ts client/src/services/lineVoice.test.ts` — expect FAIL.

- [x] **Step 3: Implement**

```ts
// client/src/services/lineVoice.ts
import type { FilmProject } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

const headers = { 'Content-Type': 'application/json' };
const POLL_MS = 250;
const LONGEST_MS = 120_000;

/** Makes a take of the line as it is saved, and waits for it. */
export async function makeLineVoice(
  projectId: string, scriptId: string, elementId: string,
  options: { fresh?: boolean; prefer?: boolean; providerId?: string; modelId?: string } = {},
): Promise<FilmProject> {
  const script = `/api/projects/${projectId}/scripts/${scriptId}`;
  const { job } = await rebasedWrite(projectId, (revision) =>
    apiJson<{ job: { id: string } }>(`${script}/lines/${elementId}/voice`, {
      method: 'POST', headers, errorToast: false, body: JSON.stringify({ revision, ...options }),
    }));
  for (let waited = 0; waited < LONGEST_MS; waited += POLL_MS) {
    const now = await apiJson<{ job: { status: string; error?: { message?: string } }; project: FilmProject }>(
      `${script}/voice-jobs/${job.id}`, { errorToast: false });
    if (now.job.status === 'complete') return now.project;
    if (now.job.status === 'conflict') throw new Error('The line changed while its voice was made. Make it again.');
    if (['failed', 'cancelled', 'interrupted'].includes(now.job.status)) {
      throw new Error(now.job.error?.message || 'Voice generation failed');
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error('The voice is taking long. It appears here when it is ready.');
}

export async function preferLineVoice(projectId: string, scriptId: string, elementId: string, preferredTakeId: string) {
  const { project } = await rebasedWrite(projectId, (revision, rebases) =>
    apiJson<{ project: FilmProject }>(`/api/projects/${projectId}/scripts/${scriptId}/lines/${elementId}/voice`, {
      method: 'PATCH', headers, errorToast: false, rebases, body: JSON.stringify({ revision, preferredTakeId }),
    }));
  return project;
}
```

```ts
// client/src/services/sceneSound.ts
import { SOUND_IMPORT_MAX_BYTES } from '../../../server/src/domain/audio';
import type { FilmProject } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

const headers = { 'Content-Type': 'application/json' };
const soundUrl = (projectId: string, nodeId: string) => `/api/projects/${projectId}/nodes/${nodeId}/sound`;

/** Adding the same cue twice gives the item it already has. */
export const addSoundItem = (projectId: string, nodeId: string, body: { cueId: string } | { title: string }) =>
  rebasedWrite(projectId, (_revision, rebases) =>
    apiJson<{ project: FilmProject; itemId: string }>(`${soundUrl(projectId, nodeId)}/items`, {
      method: 'POST', headers, errorToast: false, rebases, body: JSON.stringify(body),
    }));

/** `words` makes a rough sound on this computer, for free. `track` is in the music library. */
export type SoundSource =
  | { kind: 'words'; prompt: string; durationSec?: number }
  | { kind: 'track'; musicTrackId: string }
  | { kind: 'file'; file: File };

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? ''));
  reader.onerror = () => reject(new Error('Failed to read audio file'));
  reader.readAsDataURL(file);
});

async function payload(source: SoundSource) {
  if (source.kind === 'words') return { prompt: source.prompt.trim().slice(0, 1000), durationSec: source.durationSec };
  if (source.kind === 'track') return { musicTrackId: source.musicTrackId };
  const { file } = source;
  if (file.size > SOUND_IMPORT_MAX_BYTES) throw new Error('Audio file exceeds the 32 MB import limit.');
  return {
    base64: await readFile(file),
    mimeType: file.type || 'audio/wav',
    label: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported',
  };
}

/** `select` puts the new take in use even when the item has one. */
export async function addSoundTake(projectId: string, nodeId: string, itemId: string, source: SoundSource, select?: boolean) {
  const body = await payload(source);
  const route = source.kind === 'words' ? 'generate' : 'import';
  const { project } = await rebasedWrite(projectId, (revision, rebases) =>
    apiJson<{ project: FilmProject }>(`${soundUrl(projectId, nodeId)}/${route}?itemId=${encodeURIComponent(itemId)}`, {
      method: 'POST', headers, errorToast: false, rebases, body: JSON.stringify({ revision, ...body, select }),
    }));
  return project;
}
```

- [x] **Step 4: Switch the node workspace over.**
  - `ScriptFloatingHud.handleGenerateVoice`: the `try` body becomes `onUpdateProject(await makeLineVoice(project.id, node.id, elementId, { ...(isRegenerate ? { fresh: true } : {}), ...(parseVoiceModelId(voiceAction.model?.id) ?? {}) }));` then `toast.success('Generated voice take');`. Keep its `catch` and `finally`.
  - `handlePreferVoiceTake`: the `try` body becomes `onUpdateProject(await preferLineVoice(project.id, node.id, elementId, preferredTakeId));`.
  - `SceneSoundSection.add`: `const result = await addSoundItem(project.id, node.id, cueId ? { cueId } : { title: title.trim() });`.
  - `SoundItemEditor`: `item` is always set where these run, so start each with `if (!item) return;`. `handleImportFile` keeps `busy`, its toasts and `catch`, and calls `onUpdateProject(await addSoundTake(project.id, node.id, item.id, { kind: 'file', file }))`; delete its size check and `FileReader`. `useMusicTrack` calls it with `{ kind: 'track', musicTrackId }`, `handleGenerateFoley` with `{ kind: 'words', prompt: cleanPrompt, durationSec }`.
  - Remove imports that are no longer used.

- [x] **Step 5: Run** the new test (PASS), `rtk npm run check`, then `rtk npx playwright test e2e/voice-generation.spec.ts e2e/scene-audio.spec.ts`.
- [x] **Step 6: Commit** `Share voice and scene sound writes between workspaces`

---

### Task 5: Voices beside the lines

**Files:**
- Create: `client/src/components/writing/soundCost.ts`, `client/src/components/writing/soundCost.test.ts`, `client/src/components/writing/useScriptSound.ts`, `client/src/components/writing/ScriptSoundControls.tsx`, `e2e/script-sound.spec.ts`
- Modify: `client/src/components/writing/ScriptEditor.tsx:185` (hook), `1492-1555` (row)

**Interfaces:**
- Consumes: `lineVoice` (1), `voicesByLine` (2), `makeLineVoice`, `preferLineVoice` (4), `playReadSteps` (1)
- Produces: `useScriptSound({ project, scriptNode, scene, storyId, onUpdateProject, saveFirst }): ScriptSound` with `voiceOf(beat)`, `making`, `sounding`, `play(steps, reading)`, `stop()`, `makeVoice(id)`, `useTake(id, takeId)`, `work(id, job)`, `costOf(beat)`, `action`; `SoundCost`, `voiceCost(beat, assets, action)`, `ROUGH_SOUND_COST`; `GenerateSound`, `CostNote`, `SoundRow`

- [x] **Step 1: Failing e2e** `e2e/script-sound.spec.ts`

```ts
import { createServer } from 'node:http';
import type { APIRequestContext, Page } from '@playwright/test';
import { test as base, expect, replaceScriptScenes } from './fixtures';

const test = base.extend<{ voices: { made: number } }>({
  voices: [async ({ ports }, use) => {
    const count = { made: 0 };
    const mock = createServer((_request, response) => {
      count.made += 1;
      response.setHeader('content-type', 'application/json');
      // Two seconds, long enough to be seen playing.
      response.end(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{
        inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(96000).toString('base64') },
      }] } }] }));
    });
    await new Promise<void>((resolve, reject) => { mock.once('error', reject); mock.listen(ports.voice, '127.0.0.1', resolve); });
    try { await use(count); } finally { await new Promise<void>((resolve) => mock.close(() => resolve())); }
  }, { auto: true }],
});
test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 870 } });

async function open(page: Page, request: APIRequestContext, project: any) {
  const nodes = Object.values(project.nodes) as any[];
  const script = nodes.find((node) => node.stage === 'script');
  const scene = nodes.find((node) => node.stage === 'scene');
  const asset = async (name: string, category: string) =>
    (await request.post(`/api/projects/${project.id}/assets`, { data: { name, category } })).json();
  const mara = (await asset('MARA', 'character')).asset.id;
  const room = await asset('ROOM', 'environment');
  const saved = await replaceScriptScenes(request, project, script, [{
    id: scene.artifacts.scriptSceneId, setting: 'INT', locationId: room.asset.id, timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: '',
    elements: [
      { id: 'walk', kind: 'action', description: 'Mara stops at the door.' },
      { id: 'wait', kind: 'dialogue', speakerId: mara, speaker: 'MARA', line: 'Wait here.', channel: 'on_screen' },
      { id: 'slam', kind: 'cue', cueType: 'sound', description: 'Door slam' },
      { id: 'title', kind: 'cue', cueType: 'title', description: 'Opening title' },
      { id: 'go', kind: 'dialogue', speakerId: mara, speaker: 'MARA', line: 'Go.', channel: 'on_screen' },
    ],
  }] as any, room.project.revision);
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/monitoring', (route) => route.fulfill({ json: { services: [] } }));
  await page.goto(`/?projectId=${project.id}&workspace=linear`);
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Script', exact: true }).click();
  const row = (id: string) => page.locator(`[data-beat-id="${id}"]`);
  await expect(row('wait')).toBeVisible();
  return { row };
}

test('a line gets its voice, says when its words changed, and is made again', async ({ page, request, project, voices }) => {
  test.setTimeout(90_000);
  const { row } = await open(page, request, project);
  const make = row('wait').getByRole('button', { name: 'Make voice' });
  await expect(make).toHaveAccessibleDescription(/^Hosted, may cost · .*Gemini/);
  await expect(row('wait').getByText(/^Hosted, may cost · /)).toBeVisible();
  await make.click();
  const play = row('wait').getByRole('button', { name: 'Play the voice, 2.0 seconds' });
  await expect(play).toBeVisible({ timeout: 20_000 });
  await play.click();
  await row('wait').getByRole('button', { name: 'Stop the voice' }).click();
  await expect(play).toBeVisible();

  await page.getByLabel('Dialogue line 2', { exact: true }).fill('Wait right here.');
  await expect(row('wait').getByText('The voice still says the old words.')).toBeVisible();
  const again = row('wait').getByRole('button', { name: 'Make again' });
  await expect(again).toHaveAccessibleDescription(/^Hosted, may cost · /);
  // Not saved yet: making it saves the words first.
  await again.click();
  await expect(row('wait').getByText('The voice still says the old words.')).toHaveCount(0, { timeout: 20_000 });
  expect(voices.made).toBe(2);
  // The first words have their take already.
  await page.getByLabel('Dialogue line 2', { exact: true }).fill('Wait here.');
  const fits = row('wait').getByRole('button', { name: 'Use the take that fits' });
  await expect(fits).toBeVisible();
  // Nothing is generated, so nothing is said about cost.
  await expect(row('wait').getByText(/may cost/)).toHaveCount(0);
  await fits.click();
  await expect(row('wait').getByText('The voice still says the old words.')).toHaveCount(0);
  expect(voices.made).toBe(2);
});

test('typing on while a voice is made loses nothing', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await row('wait').getByRole('button', { name: 'Make voice' }).click();
  await page.getByLabel('Dialogue line 5', { exact: true }).fill('Go now, and do not look back.');
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Server script changed')).toHaveCount(0);
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/projects/${project.id}`)).json();
    return JSON.stringify(saved.nodes).includes('do not look back');
  }).toBe(true);
});

test('on a phone the cost stands beside its button, clear of the line', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await page.setViewportSize({ width: 390, height: 844 });
  const note = row('wait').getByText(/^Hosted, may cost · /);
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeInViewport({ ratio: 1 });
  const line = await page.getByLabel('Dialogue line 2', { exact: true }).boundingBox();
  const cost = await note.boundingBox();
  expect(cost!.y).toBeGreaterThanOrEqual(line!.y + line!.height - 1);
});
```

- [x] **Step 2: Run** `rtk npx playwright test e2e/script-sound.spec.ts` — expect FAIL (no `data-beat-id`).

- [x] **Step 3: Failing unit test** `soundCost.test.ts`

```ts
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { VoiceSettings } from '../../../../server/src/domain/voiceContracts';
import type { AiActionState, AiModelOption } from '../ai/useAiAction';
import { GenerateSound } from './ScriptSoundControls';
import { ROUGH_SOUND_COST, voiceCost } from './soundCost';

const option = (id: string, label: string, location: 'local' | 'hosted', reason?: string): AiModelOption =>
  ({ id, label, output: 'Voice', location, available: !reason, ...(reason && { reason }) });
const flash = option('voice:gemini/flash', 'Flash · Gemini', 'hosted');
const kokoro = option('voice:kokoro/v1', 'Kokoro · Local', 'local');
const action = (extra: Partial<AiActionState> = {}): AiActionState => ({
  action: 'voice.generate', output: 'Voice', model: flash, options: [flash, kokoro], loading: false, ready: true, choosing: false,
  isOverridden: false, choose: async () => {}, ...extra,
});
const voice = (providerId: string, modelId: string): VoiceSettings =>
  ({ providerId, modelId, voiceId: 'v', language: 'en-US', deliveryPreset: 'neutral', directionText: '' });
const line = { speakerId: 'mara' };
const cast = (settings: VoiceSettings) => ({ mara: { voiceProfile: { settings } } });

describe('the cost of a voice', () => {
  it('follows the chosen model until the character or the line has its own', () => {
    expect(voiceCost(line, {}, action())).toEqual({ text: 'Hosted, may cost · Flash · Gemini', warns: true, follows: true });
    expect(voiceCost(line, {}, action({ model: kokoro }))).toEqual({ text: 'Local, free · Kokoro · Local', warns: false, follows: true });
    expect(voiceCost(line, cast(voice('kokoro', 'v1')), action())).toEqual({ text: 'Local, free · Kokoro · Local', warns: false, follows: false });
    const own = { ...line, voice: { takes: [], settingsOverride: { providerId: 'gemini', modelId: 'flash' } } };
    expect(voiceCost(own, cast(voice('kokoro', 'v1')), action())).toMatchObject({ warns: true, follows: false });
  });
  it('is careful about an engine it does not know, and says why one cannot run', () => {
    expect(voiceCost(line, cast(voice('other', 'x')), action())).toMatchObject({ text: 'May cost · x · other', warns: true });
    expect(voiceCost(line, {}, action({ loading: true })).unavailable).toBe('Checking the voice model…');
    const off = option('voice:gemini/pro', 'Pro · Gemini', 'hosted', 'Add a Gemini key');
    expect(voiceCost(line, cast(voice('gemini', 'pro')), action({ options: [off] })).unavailable).toBe('Add a Gemini key');
    // The chosen model is off, but this character does not use it.
    expect(voiceCost(line, cast(voice('kokoro', 'v1')), action({ unavailableReason: 'Add a key' })).unavailable).toBeUndefined();
  });
});

describe('a button that generates', () => {
  const draw = (cost: typeof ROUGH_SOUND_COST) =>
    renderToStaticMarkup(createElement(GenerateSound, { label: 'Make again', cost, onMake: vi.fn() }));
  it('is described by the cost note beside it', () => {
    const html = draw(voiceCost(line, cast(voice('gemini', 'flash')), action()));
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('Hosted, may cost · Flash · Gemini');
  });
  it('marks a warning with a sign, and leaves a free one quiet', () => {
    expect(draw(voiceCost(line, {}, action({ model: flash })))).toContain('<svg');
    expect(draw(ROUGH_SOUND_COST)).not.toContain('<svg');
  });
});
```

Run `rtk npx vitest run --config client/vitest.config.ts client/src/components/writing/soundCost.test.ts`: FAIL now, PASS after step 4.

- [x] **Step 4: Create the three files**

`soundCost.ts`:

```ts
import { resolveDialogueLineVoiceSettings, type DialogueBeatLike, type VoiceSettings } from '../../../../server/src/domain/voiceContracts';
import type { VoiceCast } from '../../services/voiceTakes';
import { parseVoiceModelId, type AiActionState } from '../ai/useAiAction';

/** What one press of a generating button runs on, said beside that button. */
export interface SoundCost {
  text: string;
  /** It may be billed, or nobody here can tell. */
  warns: boolean;
  /** Why it cannot run now. */
  unavailable?: string;
  /** It runs on the chosen voice model, so choosing another one changes it. */
  follows: boolean;
}

/** Rough sounds are drawn by this computer. */
export const ROUGH_SOUND_COST: SoundCost = { text: 'Local, free · Rough sound maker', warns: false, follows: false };

const UNSET: VoiceSettings = { providerId: '', modelId: '', voiceId: '', language: 'en-US', deliveryPreset: 'neutral', directionText: '' };

/** The engine of this very line, settled as the server does: the line's own settings, the character's voice, the chosen model. */
export function voiceCost(
  beat: Pick<DialogueBeatLike, 'speakerId' | 'delivery' | 'voice'>,
  assets: VoiceCast | undefined,
  action: Pick<AiActionState, 'model' | 'options' | 'loading' | 'unavailableReason'>,
): SoundCost {
  const follows = !resolveDialogueLineVoiceSettings(UNSET, beat, assets).providerId;
  if (action.loading) return { text: 'Checking the voice model…', warns: false, unavailable: 'Checking the voice model…', follows: false };
  if (follows && action.unavailableReason) {
    return { text: action.unavailableReason, warns: true, unavailable: action.unavailableReason, follows };
  }
  const { providerId, modelId } = resolveDialogueLineVoiceSettings({ ...UNSET, ...parseVoiceModelId(action.model?.id) }, beat, assets);
  const option = action.options.find((entry) => entry.id === `voice:${providerId}/${modelId}`);
  if (!option) return { text: `May cost · ${modelId} · ${providerId}`, warns: true, follows };
  if (!option.available) {
    const reason = option.reason ?? `${option.label} is unavailable`;
    return { text: reason, warns: true, unavailable: reason, follows };
  }
  const local = option.location === 'local';
  return { text: `${local ? 'Local, free' : 'Hosted, may cost'} · ${option.label}`, warns: !local, follows };
}
```

The note follows a changed model or a changed character voice by itself: both arrive as a new project or catalog, and nothing is stored.

`useScriptSound.ts`:

```ts
import { useEffect, useRef, useState } from 'react';
import type { ScreenplayScene, ScriptDialogueBeat } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';
import { startAudition } from '../../services/audioAudition';
import { makeLineVoice, preferLineVoice } from '../../services/lineVoice';
import { playReadSteps, type ReadStep } from '../../services/readAloud';
import { toast } from '../../services/toastService';
import { lineVoice } from '../../services/voiceTakes';
import { parseVoiceModelId, useAiAction } from '../ai/useAiAction';
import { mediaUrl } from '../timeline/productionAssembly';
import { findAssetByName } from './scriptDraftValidation';
import { voicesByLine } from './scriptVoices';
import { voiceCost } from './soundCost';

/** Makes and plays what is heard of the scene being written. */
export function useScriptSound({ project, scriptNode, scene, storyId, onUpdateProject, saveFirst }: {
  project: FilmProject;
  scriptNode?: VersionNode;
  /** The scene as it is written now, saved or not. */
  scene?: ScreenplayScene;
  storyId?: string;
  onUpdateProject: (project: FilmProject) => void;
  /** Saves the script and returns its id. Says why itself when it cannot. */
  saveFirst: () => Promise<string | undefined>;
}) {
  const action = useAiAction(project, 'voice.generate', onUpdateProject);
  const [making, setMaking] = useState<ReadonlySet<string>>(new Set());
  const [sounding, setSounding] = useState<{ id: string; reading: boolean }>();
  const run = useRef<AbortController | undefined>(undefined);
  const stop = () => run.current?.abort();
  // Another scene, or none: what was playing is no longer on the page.
  useEffect(() => () => run.current?.abort(), [scene?.id]);

  const voices = voicesByLine(scriptNode?.artifacts?.scenes ?? []);
  /** The line with its stored voice. A name typed a moment ago finds its character here as it does when it is saved. */
  const asSaved = (beat: ScriptDialogueBeat) => ({
    ...beat,
    speakerId: project.assets?.[beat.speakerId] ? beat.speakerId
      : findAssetByName(project.assets, beat.speaker, 'character', storyId)?.id ?? '',
    voice: voices.get(beat.id),
  });
  const voiceOf = (beat: ScriptDialogueBeat) => lineVoice(asSaved(beat), project.assets);
  const costOf = (beat: ScriptDialogueBeat) => voiceCost(asSaved(beat), project.assets, action);

  const play = async (steps: readonly ReadStep[], reading: boolean) => {
    const own = startAudition();
    run.current = own;
    try {
      await playReadSteps(steps, (file) => mediaUrl(project.id, file), own.signal,
        (step) => setSounding({ id: step.elementId, reading }));
    } catch (error) {
      if (!own.signal.aborted) toast.error(error instanceof Error ? error.message : 'Could not play this.');
    } finally {
      if (run.current === own) {
        run.current = undefined;
        setSounding(undefined);
      }
    }
  };

  /** Runs one job for a line, on the saved script. */
  const work = async (id: string, job: (scriptId: string) => Promise<FilmProject>) => {
    if (making.has(id)) return;
    setMaking((prev) => new Set([...prev, id]));
    try {
      const scriptId = await saveFirst();
      if (scriptId) onUpdateProject(await job(scriptId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not make this sound.');
    } finally {
      setMaking((prev) => new Set([...prev].filter((other) => other !== id)));
    }
  };
  const makeVoice = (id: string) => work(id, (scriptId) =>
    makeLineVoice(project.id, scriptId, id, { prefer: true, ...parseVoiceModelId(action.model?.id) }));
  const useTake = (id: string, takeId: string) => work(id, (scriptId) => preferLineVoice(project.id, scriptId, id, takeId));

  return { action, making, sounding, stop, voiceOf, play, work, makeVoice, useTake, costOf };
}
export type ScriptSound = ReturnType<typeof useScriptSound>;
```

`ScriptSoundControls.tsx`:

```tsx
import { useId, useState, type MouseEvent, type ReactNode } from 'react';
import { Loader2, Play, Square, TriangleAlert } from 'lucide-react';
import type { ScriptDialogueBeat } from '../../../../server/src/domain/screenplay';
import { LINE_GAP_SEC } from '../../services/readAloud';
import { AiModelMenu } from '../ai/AiActionButton';
import type { AiActionState } from '../ai/useAiAction';
import { cn } from '../ui/cn';
import type { SoundCost } from './soundCost';
import type { ScriptSound } from './useScriptSound';

/** Leaving the line being written would move the button away from under the click. */
const keepFocus = (event: MouseEvent) => event.preventDefault();
export const SOUND_BUTTON =
  'flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded px-1 font-sans text-xs text-text-secondary transition-colors duration-fast hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 motion-reduce:transition-none [&_svg]:size-3 [&_svg]:shrink-0';
const LINK = 'shrink-0 rounded font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50';

export const Making = () => (
  <span role="status" className="flex h-[22px] items-center gap-1 px-1 font-sans text-xs text-text-muted">
    <Loader2 aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />Making
  </span>
);

export function PlaySound({ name, seconds, playing, onPlay, onStop }: {
  name: string; seconds: number; playing: boolean; onPlay: () => void; onStop: () => void;
}) {
  return (
    <button type="button" className={SOUND_BUTTON} onMouseDown={keepFocus} onClick={playing ? onStop : onPlay}
      aria-label={playing ? `Stop the ${name}` : `Play the ${name}, ${seconds.toFixed(1)} seconds`}>
      {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
      <span className="tabular-nums">{seconds.toFixed(1)}s</span>
    </button>
  );
}

/** The cost of a press. A warning has a sign, so colour is not all that tells it. */
export function CostNote({ id, cost }: { id: string; cost: SoundCost }) {
  return (
    <span id={id} className={cn('min-w-0 break-words font-sans text-xs', cost.warns ? 'font-medium text-warning' : 'text-text-muted')}>
      {cost.warns && <TriangleAlert aria-hidden="true" className="mr-1 inline size-3 align-[-1px]" />}
      {cost.text}
    </span>
  );
}

/** One press makes it, so what it costs stands beside it. `models` lets a line without its own voice change the engine. */
export function GenerateSound({ label, cost, models, onMake }: {
  label: string; cost: SoundCost; models?: AiActionState; onMake: () => void;
}) {
  const note = useId();
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <button type="button" className={cn(LINK, 'text-text-primary')} aria-describedby={note} disabled={Boolean(cost.unavailable)}
        onMouseDown={keepFocus} onClick={onMake}>
        {label}
      </button>
      <CostNote id={note} cost={cost} />
      {models && cost.follows && (
        <AiModelMenu action={models} open={choosing} onOpenChange={setChoosing}>
          <button type="button" className={cn(LINK, 'text-text-muted')} aria-label="Change voice model">Change</button>
        </AiModelMenu>
      )}
    </>
  );
}

/** The row under a line or cue. It wraps, so the note drops below its button where the page is narrow. */
export const SoundRow = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn('flex min-h-[22px] flex-wrap items-center gap-x-2 gap-y-0.5 px-1 font-sans text-xs', className)}>{children}</div>
);

/** Beside a line's type: the voice it has. */
export function LineVoiceControl({ beat, sound }: { beat: ScriptDialogueBeat; sound: ScriptSound }) {
  const voice = sound.voiceOf(beat);
  if (voice.kind === 'make') return null;
  const { take } = voice;
  return (
    <PlaySound name="voice" seconds={take.durationSec} playing={sound.sounding?.id === beat.id && !sound.sounding.reading}
      onStop={sound.stop}
      onPlay={() => void sound.play([{ kind: 'dialogue', elementId: beat.id, audioUrl: take.audioUrl, gapAfterSec: LINE_GAP_SEC }], false)} />
  );
}

/** Under a line without a voice, or with one that no longer fits it. */
export function LineVoiceRow({ beat, sound }: { beat: ScriptDialogueBeat; sound: ScriptSound }) {
  const className = 'ml-[10%] sm:ml-[17%]';
  if (sound.making.has(beat.id)) return <SoundRow className={className}><Making /></SoundRow>;
  if (!beat.line.trim()) return null;
  const voice = sound.voiceOf(beat);
  const make = (label: string) => (
    <GenerateSound label={label} cost={sound.costOf(beat)} models={sound.action} onMake={() => void sound.makeVoice(beat.id)} />
  );
  if (voice.kind === 'make') return <SoundRow className={className}>{make('Make voice')}</SoundRow>;
  if (!voice.old) return null;
  const { fits } = voice;
  return (
    <SoundRow className={className}>
      <span className="text-text-secondary">
        {voice.old === 'words' ? 'The voice still says the old words.' : 'The voice is from before who speaks, or how, was changed.'}
      </span>
      {fits
        ? <button type="button" className={LINK} onMouseDown={keepFocus} onClick={() => void sound.useTake(beat.id, fits)}>Use the take that fits</button>
        : make('Make again')}
    </SoundRow>
  );
}
```

- [x] **Step 5: Mount them in `ScriptEditor.tsx`.** After the `useHudDraft` call (line 548):

```ts
  const editor = useProjectEditor();
  const saveFirst = async () => {
    if (draftState.current === 'blocked') {
      toast.warning(allIssues[0]?.reason ?? 'Settle what the script asks about first.');
      return undefined;
    }
    if (editor?.hasUnsavedChanges() && !(await editor.save(async () => {}))) return undefined;
    // The saved script is on the page with the next frame.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    return scriptNodeRef.current?.id;
  };
  const sound = useScriptSound({ project, scriptNode, scene: activeScene, storyId: story?.id, onUpdateProject, saveFirst });
```

`useProjectEditor` comes from `../../services/projectEditing`. In the row:
  - Line 1494 `<div data-beat={el.kind}` gains `data-beat-id={el.id}`.
  - Wrap the `DropdownMenu` (1509-1554) with the control in one box, and move the gutter position from the trigger to the box. The trigger's class loses `[@container_(min-width:860px)]:absolute`, `…:top-0.5` and the `isInvalidEl ? … : …` pair, and keeps `…:h-[26px]`:

```tsx
<div className={cn(
  'flex items-center gap-1 [@container_(min-width:860px)]:absolute [@container_(min-width:860px)]:w-[74px] [@container_(min-width:860px)]:flex-col [@container_(min-width:860px)]:items-start [@container_(min-width:860px)]:gap-0',
  isInvalidEl
    ? '[@container_(min-width:860px)]:left-3 [@container_(min-width:860px)]:top-1'
    : '[@container_(min-width:860px)]:left-0 [@container_(min-width:860px)]:top-0.5',
)}>
  {/* the DropdownMenu, unchanged but for its trigger's classes */}
  {el.kind === 'dialogue' && <LineVoiceControl beat={el} sound={sound} />}
</div>
```
  - After `{beatContent}`: `{el.kind === 'dialogue' && <LineVoiceRow beat={el} sound={sound} />}`.

- [x] **Step 6: Run** `rtk npm run check`, the unit test, then `rtk npx playwright test e2e/script-sound.spec.ts e2e/writing-workspace.spec.ts e2e/empty-project.spec.ts` — expect PASS. In the browser check a page of 390 px and of 1440 px, both themes: the label, the buttons and the cost notes never cover the line, and a note is read without hover.
- [x] **Step 7: Commit** `Make and hear a line's voice in the script`

---

### Task 6: Sounds beside the cues

**Files:**
- Create: `client/src/components/writing/sceneRead.ts`, `client/src/components/writing/sceneRead.test.ts`
- Modify: `useScriptSound.ts`, `ScriptSoundControls.tsx`, `ScriptEditor.tsx` (row), `e2e/script-sound.spec.ts`

**Interfaces:**
- Consumes: `addSoundItem`, `addSoundTake`, `SoundSource` (4), `ScriptSound.work` (5)
- Produces: `cueSoundItem(sceneNode, scriptId, scriptSceneId, elementId): SoundItem | undefined`; `soundMix(spec, take, maxSec?): SoundMix`; `ScriptSound.itemOf(beat)`, `ScriptSound.addSound(beat, source)`

- [x] **Step 1: Failing test** `sceneRead.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { getDefaultAudioSpec, type SoundItem, type SoundTakeRecord } from '../../../../server/src/domain/audio';
import type { VersionNode } from '../../types';
import { cueSoundItem, soundMix } from './sceneRead';

const soundTake = (durationSec: number): SoundTakeRecord => ({ id: 't', label: 'T', origin: 'foley', prompt: 'Door slam', audioUrl: 's.wav',
  durationSec, sampleRate: 48000, channels: 2, waveform: [], contentHash: 'h', createdAt: '2026-01-01' });
const soundItem = (elementId: string, durationSec = 2): SoundItem => ({ id: `i-${elementId}`, title: 'Door slam',
  cue: { scriptNodeId: 'script', scriptSceneId: 'room', elementId, description: 'Door slam', type: 'sound' },
  spec: getDefaultAudioSpec('sfx', { takes: [soundTake(durationSec)], selectedTakeId: 't' }) });

describe('sounds of cues', () => {
  it('finds the item of this script, scene and cue', () => {
    const scene = { soundItems: [soundItem('slam')] } as unknown as VersionNode;
    expect(cueSoundItem(scene, 'script', 'room', 'slam')?.id).toBe('i-slam');
    expect(cueSoundItem(scene, 'other', 'room', 'slam')).toBeUndefined();
    expect(cueSoundItem(undefined, 'script', 'room', 'slam')).toBeUndefined();
  });
  it('never loops, and cuts a long sound short when asked', () => {
    const { spec } = soundItem('slam', 40);
    expect(soundMix({ ...spec, loop: true }, spec.takes[0])).toMatchObject({ loop: false, trimEndSec: 40 });
    expect(soundMix({ ...spec, trimStartSec: 3 }, spec.takes[0], 8)).toMatchObject({ trimStartSec: 3, trimEndSec: 11 });
  });
});
```

- [x] **Step 2: Run** `rtk npx vitest run --config client/vitest.config.ts client/src/components/writing/sceneRead.test.ts` — expect FAIL.

- [x] **Step 3: Create `sceneRead.ts`**

```ts
import type { AudioSpec, SoundItem, SoundTakeRecord } from '../../../../server/src/domain/audio';
import type { SoundMix } from '../../services/readAloud';
import type { VersionNode } from '../../types';

/** The sound a Scene keeps for a cue, matched as the server does. */
export const cueSoundItem = (sceneNode: VersionNode | undefined, scriptId: string | undefined, scriptSceneId: string, elementId: string) =>
  sceneNode?.soundItems?.find(({ cue }): boolean =>
    cue?.scriptNodeId === scriptId && cue?.scriptSceneId === scriptSceneId && cue?.elementId === elementId);

/** Once through, with the item's own levels. `maxSec` keeps ambience from holding up a reading. */
export function soundMix(spec: AudioSpec, take: SoundTakeRecord, maxSec = Infinity): SoundMix {
  const start = spec.trimStartSec ?? 0;
  return {
    trimStartSec: start,
    trimEndSec: Math.min(spec.trimEndSec ?? take.durationSec, start + maxSec),
    fadeInSec: spec.fadeInSec, fadeOutSec: spec.fadeOutSec, gainDb: spec.gainDb, loop: false,
  };
}

/** A rough sound follows its cue's words. A library track or a file was chosen by ear and stays right. */
export const saysOldCue = (take: SoundTakeRecord, item: SoundItem, words: string) =>
  item.spec.role === 'sfx' && take.origin === 'foley' && (take.prompt ?? '').trim() !== words.trim().slice(0, 1000);
```

- [x] **Step 4: Add to `useScriptSound`**, before its `return`, and add `itemOf` and `addSound` to what it returns:

```ts
  const sceneNode = resolveSceneNodeForScriptScene(project, scriptNode, scene?.id);
  const itemOf = (beat: { id: string }) => scene && cueSoundItem(sceneNode, scriptNode?.id, scene.id, beat.id);
  const addSound = (beat: { id: string }, source: SoundSource) => {
    const scriptSceneId = scene?.id;
    return work(beat.id, async (scriptId) => {
      // Saving the script may just have made the Scene.
      const now = latestProject(project.id) ?? project;
      const owner = resolveSceneNodeForScriptScene(now, now.nodes[scriptId], scriptSceneId);
      if (!owner) throw new Error('This scene has no place for sounds yet. Give it a heading first.');
      const { itemId } = await addSoundItem(project.id, owner.id, { cueId: beat.id });
      return addSoundTake(project.id, owner.id, itemId, source, true);
    });
  };
```

Imports: `latestProject` from `../../services/api`; `addSoundItem`, `addSoundTake`, `type SoundSource` from `../../services/sceneSound`; `cueSoundItem` from `./sceneRead`; `resolveSceneNodeForScriptScene` from `./writingUtils`.

- [x] **Step 5: Add the control to `ScriptSoundControls.tsx`**

```tsx
type SoundCue = ScriptCueBeat & { cueType: 'sound' | 'music' };
/** Titles and visual effects make no sound. */
export const isSoundCue = (beat: ScriptBeat): beat is SoundCue =>
  beat.kind === 'cue' && (beat.cueType === 'sound' || beat.cueType === 'music');

export function CueSoundControl({ beat, sound }: { beat: SoundCue; sound: ScriptSound }) {
  const [library, setLibrary] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const ids = useId();
  const item = sound.itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  if (sound.making.has(beat.id)) return <Making />;
  if (item && take) {
    const mix = soundMix(item.spec, take);
    return (
      <PlaySound name="sound" seconds={(mix.trimEndSec ?? take.durationSec) - (mix.trimStartSec ?? 0)}
        playing={sound.sounding?.id === beat.id && !sound.sounding.reading} onStop={sound.stop}
        onPlay={() => void sound.play([{ kind: 'sound', elementId: beat.id, audioUrl: take.audioUrl, mix }], false)} />
    );
  }
  const music = (item?.spec.role ?? beat.cueType) === 'music';
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={SOUND_BUTTON} disabled={!beat.description.trim()}>Add sound</DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {music
            ? <DropdownMenuItem onSelect={() => setLibrary(true)}>From the music library</DropdownMenuItem>
            : (
              <DropdownMenuItem className="flex-col items-start gap-0.5" aria-labelledby={`${ids}-make`} aria-describedby={`${ids}-cost`}
                onSelect={() => void sound.addSound(beat, { kind: 'words', prompt: beat.description })}>
                <span id={`${ids}-make`}>Make a sound from these words</span>
                <CostNote id={`${ids}-cost`} cost={ROUGH_SOUND_COST} />
              </DropdownMenuItem>
            )}
          <DropdownMenuItem onSelect={() => file.current?.click()}>From a file</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={file} type="file" accept="audio/*" className="hidden" aria-label="Sound file" onChange={(event) => {
        const chosen = event.target.files?.[0];
        event.target.value = '';
        if (chosen) void sound.addSound(beat, { kind: 'file', file: chosen });
      }} />
      <MusicLibraryDialog disabled={false} open={library} onOpenChange={setLibrary} useLabel="Use for this cue"
        onUse={(musicTrackId) => sound.addSound(beat, { kind: 'track', musicTrackId })} />
    </>
  );
}

/** Under a cue whose rough sound was made from other words. */
export function OldCueSound({ beat, sound }: { beat: SoundCue; sound: ScriptSound }) {
  const item = sound.itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  if (!item || !take || !beat.description.trim() || sound.making.has(beat.id) || !saysOldCue(take, item, beat.description)) return null;
  return (
    <SoundRow className="justify-end">
      <span className="text-text-secondary">The sound was made from the old words.</span>
      <GenerateSound label="Make again" cost={ROUGH_SOUND_COST}
        onMake={() => void sound.addSound(beat, { kind: 'words', prompt: beat.description })} />
    </SoundRow>
  );
}
```

The note is a second line inside the menu item, so it is read before the press; the item keeps its short name through `aria-labelledby`. The rough sound maker (`earshot-foley`) always runs on this computer, so its cost is fixed.

New imports: `useRef`; `ROUGH_SOUND_COST` from `./soundCost`; `resolveActiveSoundTake` from `server/src/domain/audio`; `type ScriptBeat` from `server/src/domain/screenplay`, with `type ScriptCueBeat = Extract<ScriptBeat, { kind: 'cue' }>;` declared at the top; the dropdown parts from `../ui/dropdown-menu`; `MusicLibraryDialog` from `../canvas/hud/MusicLibraryDialog`; `saysOldCue`, `soundMix` from `./sceneRead`.

In the `ScriptEditor` row add `{isSoundCue(el) && <CueSoundControl beat={el} sound={sound} />}` after `LineVoiceControl`, and `{isSoundCue(el) && <OldCueSound beat={el} sound={sound} />}` after `{beatContent}`. One-line cues need room for both parts of the gutter: the inner wrapper (line 1503) gains `isSoundCue(el) && '[@container_(min-width:860px)]:min-h-[50px]'`.

- [x] **Step 6: Extend the e2e**

```ts
test('a sound cue gets a rough sound from its words, a title cue shows nothing', async ({ page, request, project }) => {
  const { row } = await open(page, request, project);
  await expect(row('title').getByRole('button', { name: 'Add sound' })).toHaveCount(0);
  await row('slam').getByRole('button', { name: 'Add sound' }).click();
  const make = page.getByRole('menuitem', { name: 'Make a sound from these words' });
  await expect(make).toHaveAccessibleDescription('Local, free · Rough sound maker');
  await expect(make.getByText('Local, free · Rough sound maker')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'From a file' })).toHaveAccessibleDescription('');
  await make.click();
  await expect(row('slam').getByRole('button', { name: /^Play the sound, / })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Cue 3', { exact: true }).fill('A glass breaks');
  await expect(row('slam').getByText('The sound was made from the old words.')).toBeVisible();
  const again = row('slam').getByRole('button', { name: 'Make again' });
  await expect(again).toHaveAccessibleDescription('Local, free · Rough sound maker');
  await again.click();
  await expect(row('slam').getByText('The sound was made from the old words.')).toHaveCount(0, { timeout: 20_000 });
});
```

- [x] **Step 7: Run** the unit test, `rtk npm run check`, `rtk npx playwright test e2e/script-sound.spec.ts` — expect PASS.
- [x] **Step 8: Commit** `Add and hear the sound of a cue in the script`

---

### Task 7: Play in the tools reads the scene

**Files:**
- Modify: `sceneRead.ts`, `sceneRead.test.ts`, `ScriptEditor.tsx`, `FloatingTools.tsx`, `WritingWorkspace.tsx:150,346,1787-1805,1963-1971`, `client/src/services/audioAudition.ts`, `client/src/components/project/WorkspaceHeader.tsx:200`, `e2e/step-outline.spec.ts:80`, `e2e/script-sound.spec.ts`

**Interfaces:**
- Consumes: `ScriptSound.play/stop/sounding/voiceOf/itemOf`
- Produces: `ToolPlay { label: string; playing: boolean; run: () => void }` exported by `FloatingTools.tsx`, which takes `play?: ToolPlay`; `sceneReadSteps(beats, voiceOf, itemOf): ReadStep[]`; `stopAudition(): void`; `ScriptEditor` prop `onPlayChange?: (play: ToolPlay | undefined) => void`

- [x] **Step 1: Failing unit test**, added to `sceneRead.test.ts` (import `sceneReadSteps` and `type ScriptBeat`):

```ts
it('reads a scene in order, holds unvoiced lines, and leaves out what cannot be heard', () => {
  const beats = [
    { id: 'walk', kind: 'action', description: 'x' },
    { id: 'said', kind: 'dialogue', speakerId: 'm', speaker: 'M', line: 'Hi', channel: 'on_screen' },
    { id: 'unsaid', kind: 'dialogue', speakerId: 'm', speaker: 'M', line: 'one two three four five', channel: 'on_screen' },
    { id: 'hush', kind: 'silence', beatNote: '' },
    { id: 'slam', kind: 'cue', cueType: 'sound', description: 'Door slam' },
    { id: 'none', kind: 'cue', cueType: 'sound', description: 'Rain' },
    { id: 'title', kind: 'cue', cueType: 'title', description: 'T' },
  ] as ScriptBeat[];
  const steps = sceneReadSteps(beats,
    (beat) => (beat.id === 'said' ? { kind: 'play', take: { audioUrl: 'v.wav' } as never } : { kind: 'make' }),
    (beat) => (beat.id === 'slam' ? soundItem('slam', 40) : undefined));
  expect(steps).toEqual([
    { kind: 'pause', elementId: 'walk', pauseSec: 0.6 },
    { kind: 'dialogue', elementId: 'said', audioUrl: 'v.wav', gapAfterSec: 0.4 },
    { kind: 'pause', elementId: 'unsaid', pauseSec: 2.4 },
    { kind: 'pause', elementId: 'hush', pauseSec: 1.5 },
    { kind: 'sound', elementId: 'slam', audioUrl: 's.wav', mix: expect.objectContaining({ trimEndSec: 8, loop: false }) },
  ]);
});
```

- [x] **Step 2: Run** the unit test — expect FAIL.

- [x] **Step 3: Add `sceneReadSteps` to `sceneRead.ts`** (imports: `resolveActiveSoundTake`, `lineLengthSec` and `SILENCE_DEFAULT_SEC` from `server/src/domain/beatTiming`, `LINE_GAP_SEC`, `type ReadStep`, `type LineVoice`, and `ScriptBeat`, `ScriptDialogueBeat`):

```ts
const ACTION_PAUSE_SEC = 0.6;
const LONGEST_CUE_SEC = 8;

/** What Play goes through. It uses only what is there: a line without a voice is held as long as it takes to read. */
export const sceneReadSteps = (
  beats: readonly ScriptBeat[],
  voiceOf: (beat: ScriptDialogueBeat) => LineVoice,
  itemOf: (beat: ScriptBeat) => SoundItem | undefined,
): ReadStep[] => beats.flatMap((beat): ReadStep[] => {
  if (beat.kind === 'action') return [{ kind: 'pause', elementId: beat.id, pauseSec: ACTION_PAUSE_SEC }];
  if (beat.kind === 'silence') return [{ kind: 'pause', elementId: beat.id, pauseSec: SILENCE_DEFAULT_SEC }];
  if (beat.kind === 'dialogue') {
    const voice = voiceOf(beat);
    return voice.kind === 'play'
      ? [{ kind: 'dialogue', elementId: beat.id, audioUrl: voice.take.audioUrl, gapAfterSec: LINE_GAP_SEC }]
      : [{ kind: 'pause', elementId: beat.id, pauseSec: lineLengthSec(beat) + LINE_GAP_SEC }];
  }
  const item = itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  return item && take ? [{ kind: 'sound', elementId: beat.id, audioUrl: take.audioUrl, mix: soundMix(item.spec, take, LONGEST_CUE_SEC) }] : [];
});
```

Run the unit test — expect PASS.

- [x] **Step 4: The bar.** In `FloatingTools.tsx` replace the `Images` import with `Play, Square`, drop `openGenerationsGallery`, and add:

```tsx
export interface ToolPlay { label: string; playing: boolean; run: () => void }
```

`FloatingTools` takes `play?: ToolPlay`. The All generations line becomes `{play && <Tool icon={play.playing ? Square : Play} label={play.label} onClick={play.run} />}`, first in the bar. In `WorkspaceHeader.tsx`, after the History `Popover` (line 200), import `Images` and `openGenerationsGallery` (`../../services/generations`) and add:

```tsx
          <button type="button" aria-label="All generations" title="All generations" onClick={() => openGenerationsGallery()} className={TOOL}>
            <Images aria-hidden="true" className="size-3.5" />
          </button>
```

- [x] **Step 5: The reader.** In `ScriptEditor.tsx`, after the `sound` hook (new prop `onPlayChange`):

```ts
  const reading = Boolean(sound.sounding?.reading);
  const readingId = sound.sounding?.reading ? sound.sounding.id : undefined;
  const canRead = Boolean(activeScene?.elements.some((beat) => beat.kind === 'dialogue' ? beat.line.trim() : sound.itemOf(beat)));
  const toggleReading = useRef(() => {});
  toggleReading.current = () => {
    if (reading) sound.stop();
    else if (activeScene) void sound.play(sceneReadSteps(activeScene.elements, sound.voiceOf, sound.itemOf), true);
  };
  useEffect(() => {
    onPlayChange?.(canRead || reading
      ? { label: reading ? 'Stop reading' : 'Play the scene', playing: reading, run: () => toggleReading.current() }
      : undefined);
  }, [canRead, reading, onPlayChange]);
  useEffect(() => () => onPlayChange?.(undefined), [onPlayChange]);
  useEffect(() => {
    if (!readingId) return;
    document.querySelector(`[data-beat-id="${CSS.escape(readingId)}"]`)?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [readingId]);
```

`canRead` is false for a scene of actions only, so the button never plays silence. The row div gains `aria-current={readingId === el.id || undefined}` and, when that is so, the classes `bg-row-hover ring-1 ring-inset ring-focus`.

- [x] **Step 6: The page.** In `audioAudition.ts`: `export function stopAudition() { active?.abort(); }`. In `WritingWorkspace.tsx`:
  - state after line 150: `const [scriptPlay, setScriptPlay] = useState<ToolPlay>();`
  - `ScriptEditor` gets `onPlayChange={setScriptPlay}`
  - `openRoom`, after its flush: `stopAudition();` with the comment `// The room hides the tools, and with them the way to stop.`
  - before `return (` (line 1589): `const play = scriptPlay?.playing || activeSection === 'script' ? scriptPlay : undefined;`
  - `<FloatingTools play={play} …`. Import `type ToolPlay` with `FloatingTools`.

- [x] **Step 7: E2E.** `e2e/step-outline.spec.ts:80` becomes `await page.locator('header').getByRole('button', { name: 'All generations' }).click();` and its test name `the tools go to what is next and the writing partner, …`. Add to `script-sound.spec.ts`:

```ts
test('Play reads the scene with what is there and makes nothing', async ({ page, request, project, voices }) => {
  test.setTimeout(90_000);
  const { row } = await open(page, request, project);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await row('wait').getByRole('button', { name: 'Make voice' }).click();
  await expect(row('wait').getByRole('button', { name: /^Play the voice/ })).toBeVisible({ timeout: 20_000 });
  const posts: string[] = [];
  page.on('request', (sent) => { if (sent.method() === 'POST') posts.push(new URL(sent.url()).pathname); });

  await tools.getByRole('button', { name: 'Play the scene' }).click();
  await expect(row('wait')).toHaveAttribute('aria-current', 'true');
  await expect(tools.getByRole('button', { name: 'Stop reading' })).toBeVisible();
  await expect(row('go')).toHaveAttribute('aria-current', 'true', { timeout: 10_000 });
  await expect(tools.getByRole('button', { name: 'Play the scene' })).toBeVisible({ timeout: 10_000 });
  expect(posts.filter((path) => /voice|read|sound/.test(path))).toEqual([]);
  expect(voices.made).toBe(1);

  // One thing sounds at a time.
  await tools.getByRole('button', { name: 'Play the scene' }).click();
  await row('wait').getByRole('button', { name: /^Play the voice/ }).click();
  await expect(tools.getByRole('button', { name: 'Play the scene' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Writing sections' }).getByRole('button', { name: 'Idea', exact: true }).click();
  await expect(tools.getByRole('button', { name: /^Play/ })).toHaveCount(0);
});

test('on a phone the tools and the line controls fit', async ({ page, request, project }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const { row } = await open(page, request, project);
  await expect(row('wait').getByRole('button', { name: 'Make voice' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button', { name: 'Play the scene' })).toBeInViewport({ ratio: 1 });
});
```

- [x] **Step 8: Run** `rtk npm run check`, then `rtk npx playwright test e2e/script-sound.spec.ts e2e/step-outline.spec.ts` — expect PASS.
- [x] **Step 9: Commit** `Read a scene aloud from the side tools`

---

### Task 8: Play drives the Edit step's player

**Files:**
- Modify: `client/src/components/timeline/edit/EditStep.tsx:24-30,64,123-127`, `WritingWorkspace.tsx` (`play`, `CombinedTimelineSection`), `e2e/edit-step.spec.ts`

`CombinedTimelineSection` and `TimelineEditorWorkspace:401` already spread the host into `EditStep`, so they need no change.

**Interfaces:**
- Consumes: `ToolPlay` (7)
- Produces: `EditStepHost.onPlayChange?: (play: ToolPlay | undefined) => void`

- [x] **Step 1: Failing e2e**, at the end of `edit-step.spec.ts`:

```ts
test('the side tools play the cut on its own player', async ({ page, request, project }) => {
  test.setTimeout(90_000);
  await seedEditFilm(caller(request), project);
  const edit = await openEdit(page, project.id);
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  await tools.getByRole('button', { name: 'Play the cut' }).click();
  await expect(edit.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await tools.getByRole('button', { name: 'Pause the cut' }).click();
  await expect(edit.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
```

- [x] **Step 2: Run** `rtk npx playwright test e2e/edit-step.spec.ts -g "side tools"` — expect FAIL.
- [x] **Step 3: Implement.** Add the prop to `EditStepHost` and to the destructuring at line 64. After `toggle` (line 127):

```ts
  // The page's side tools press the same button.
  const press = useRef(toggle);
  press.current = toggle;
  const canPlay = playbackReady && total > 0;
  useEffect(() => {
    onPlayChange?.(canPlay ? { label: playing ? 'Pause the cut' : 'Play the cut', playing, run: () => press.current() } : undefined);
  }, [canPlay, playing, onPlayChange]);
  useEffect(() => () => onPlayChange?.(undefined), [onPlayChange]);
```

Import `useEffect` and `type { ToolPlay } from '../../writing/FloatingTools'`. In `WritingWorkspace.tsx` add `const [cutPlay, setCutPlay] = useState<ToolPlay>();`, pass `onPlayChange={setCutPlay}` to `CombinedTimelineSection`, and replace `play`:

```ts
  // Whatever is heard can be stopped from any step.
  const play = [scriptPlay, cutPlay].find((player) => player?.playing)
    ?? (inCut ? cutPlay : activeSection === 'script' ? scriptPlay : undefined);
```

- [x] **Step 4: Run** `rtk npm run check`, then `rtk npx playwright test e2e/edit-step.spec.ts e2e/scene-steps.spec.ts` — expect PASS.
- [x] **Step 5: Commit** `Play the cut from the side tools`

---

### Task 9: One thing sounds at a time, everywhere

Players with their own `<audio>` or `<video>` (gallery, cast sample, music library, takes in the room, project review) ignore the shared audition today. One listener on the document covers them all.

**Files:**
- Create: `client/src/services/soleSound.ts`, `client/src/services/soleSound.test.ts`
- Modify: `client/src/main.tsx:11`, `client/src/components/timeline/assemblyState.ts:110-125`, `client/src/components/timeline/TimelinePreview.tsx` (root div, hook), `client/src/components/timeline/MotionWorkspace.tsx:102`, `client/src/components/assets/CharacterVoiceSection.tsx:1,151,559-569`

**Interfaces:**
- Produces: `useSoleSound(playing: boolean, stop: () => void): void`, `claimSound(media): void`, `watchMediaSound(target: Document): void`

- [x] **Step 1: Failing test**

```ts
import { expect, it, vi } from 'vitest';
import { startAudition } from './audioAudition';
import { claimSound } from './soleSound';

const player = (extra: object = {}) => ({ muted: false, volume: 1, paused: false, closest: () => null, pause: vi.fn(), ...extra });

it('a player that starts pauses the one before it, and an audition pauses both', () => {
  const first = player(), second = player();
  claimSound(first);
  claimSound(second);
  expect(first.pause).toHaveBeenCalledTimes(1);
  expect(second.pause).not.toHaveBeenCalled();
  startAudition();
  expect(second.pause).toHaveBeenCalledTimes(1);
});
it('silent players and parts of a larger player leave the sound alone', () => {
  const run = startAudition();
  claimSound(player({ muted: true }));
  claimSound(player({ closest: () => ({}) }));
  expect(run.signal.aborted).toBe(false);
});
it('starting again does not pause itself', () => {
  const only = player();
  claimSound(only);
  claimSound(only);
  expect(only.pause).not.toHaveBeenCalled();
});
```

- [x] **Step 2: Run** `rtk npx vitest run --config client/vitest.config.ts client/src/services/soleSound.test.ts` — expect FAIL.

- [x] **Step 3: Implement**

```ts
import { useEffect, useRef } from 'react';
import { startAudition } from './audioAudition';

/** For a player made of several parts: takes the sound while it runs, and stops when something else takes it. */
export function useSoleSound(playing: boolean, stop: () => void) {
  const latest = useRef(stop);
  latest.current = stop;
  useEffect(() => {
    if (!playing) return;
    const run = startAudition();
    const pause = () => latest.current();
    run.signal.addEventListener('abort', pause, { once: true });
    return () => {
      run.signal.removeEventListener('abort', pause);
      run.abort();
    };
  }, [playing]);
}

type Player = Pick<HTMLMediaElement, 'muted' | 'volume' | 'paused' | 'pause'> & { closest(selector: string): unknown };
let holder: { media: Player; signal: AbortSignal } | undefined;

/** A player on the page starts to sound. Inside `data-sound-part` the player around it answers for it. */
export function claimSound(media: Player) {
  if (media.paused || media.muted || media.volume === 0 || media.closest('[data-sound-part]')) return;
  if (holder?.media === media && !holder.signal.aborted) return;
  const { signal } = startAudition();
  holder = { media, signal };
  signal.addEventListener('abort', () => media.pause(), { once: true });
}

/** Media events do not bubble, so they are caught on the way down. */
export function watchMediaSound(target: Document) {
  const claim = (event: Event) => { if (event.target instanceof HTMLMediaElement) claimSound(event.target); };
  target.addEventListener('play', claim, true);
  target.addEventListener('volumechange', claim, true);
}
```

- [x] **Step 4: Use it.**
  - `main.tsx` after `initMonitoring();`: `watchMediaSound(document);`.
  - `usePlayback`: replace its effect with `useSoleSound(playing, () => setPlaying(false));` and drop the unused imports.
  - `TimelinePreview`: `useSoleSound(playing, onPause);` at the top, `data-sound-part` on its root `<div>`.
  - `MotionWorkspace`, after `send`: `useSoleSound(playing, () => { send('pause'); setPlaying(false); });`. Its preview is an iframe, which the listener cannot see.
  - `CharacterVoiceSection`: `onPlay={() => setIsPlaying(true)}`; delete `auditionRef` and the `startAudition` import. Two claims for one player would pause it.

- [x] **Step 5: Run** the unit test (PASS), `rtk npm run check`, then `rtk npx playwright test e2e/script-sound.spec.ts e2e/edit-step.spec.ts e2e/scene-audio.spec.ts e2e/cast-and-places.spec.ts`. In the browser: play a voice sample in the cast panel, then Play in the tools; the sample stops.
- [x] **Step 6: Commit** `Let one thing sound at a time in the whole app`

---

### Task 10: Close the slice

**Files:** Modify `AGENTS.md`, `docs/voice-generation.md`

- [x] **Step 1:** Add to `AGENTS.md`: **Voices are not part of the script draft**: `ScriptEditor` compares and saves scenes through `withoutVoices`; read a line's voice from the project by its id. And: **Anything that sounds goes through `audioAudition.ts`**: a plain `<audio>`/`<video>` is covered by `watchMediaSound`; a player made of several parts uses `useSoleSound` and marks its root `data-sound-part`.
- [x] **Step 2:** In `docs/voice-generation.md` replace what describes the removed `gen.voice` node with one paragraph: takes belong to dialogue lines (`beat.voice`), `prefer` puts a new take in use, Linear's Play only plays what exists, the node workspace's Read also makes what is missing.
- [x] **Step 3: Run** `rtk npm run check`, `rtk npm run lint`, `rtk npm test`. The whole Playwright suite waits for the merge.
- [x] **Step 4: Look at it** in both themes at 1440, 1000 and 390 px, by keyboard alone: read the cost beside each button that generates, make a voice, change the words, make it again, add a sound, play the scene, stop with the same button.
- [x] **Step 5: Commit** `Describe how voices and sounds work in the script`

## Left to the owner

1. The warning names no price, because the voice catalog has none.
2. Play stops at the end of the scene, and a cue sounds for at most 8 seconds.
3. A cue with a sound is changed in the scene's Sound section, not in the script.
