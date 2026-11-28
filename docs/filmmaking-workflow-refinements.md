# Filmmaking Workflow Refinements

**Status:** Proposed design specification · **Date:** 25 November 2026

This document captures the agreed refinements to Shotgraph's individual production stages while preserving the node graph as the central workspace and keeping all existing stages and output targets intact.

---

## Guiding Constraints

1. **Node graph stays central:** Specialized views (e.g., Spine/Script, Storyboard/Animatic, Cut/Timeline) orbit and project from the central DAG rather than replacing it.
2. **Refine steps individually:** Retain all existing `ProductionStage` nodes and delivery paths (`assembly`, `previs.threejs`, Blender, DaVinci Resolve, Motion) and upgrade the filmmaking craft inside each stage.

---

## 1. `ideation` Node as the Film Spine & Downstream Pre-Population

Currently, `ideation` (`1. Premise, hooks, angles` in `client/src/types.ts`) acts as a loose premise/hook container, and guided setup jumps straight from a brief to generating full story candidates.

### 1.1 Interactive Spine Development
Instead of generating full synopses immediately from a short prompt, `ideation` should act as a creative sparring step (implemented in `.agents/skills/film-spine/SKILL.md`):
1. **Parse the raw idea** against the six Spine pillars.
2. **Ask 3–5 targeted questions** only for missing or weak elements, offering **3–4 tailored options** (with the strongest dramatic choice marked `(Recommended)`) plus **custom user input**.
3. **Lock a structured Film Spine** on the `ideation` node before downstream generation begins.

### 1.2 Proposed `ideation` Spine Payload
Store a structured `spine` object on the `ideation` node (`UniversalGraphNode.data.spine` or typed extension):

- `workingTitle`: string
- `logline`: string (Protagonist + trait/flaw + inciting incident + goal + stakes/opposition)
- `dramaticQuestion`: string (the central question answered by the final frame)
- `theme`: string (the underlying human argument)
- `protagonist`: `{ name: string; externalWant: string; internalNeed: string; flawOrLie: string }`
- `antagonisticForce`: `{ force: string; howItPressuresFlaw: string }`
- `toneAndScope`: `{ genre: string; subGenre: string; emotionalTone: string; touchstones: string[]; targetRuntimeSec: number; scale: 'contained' | 'multi_location' }`

### 1.3 What the Locked Spine Pre-Populates Downstream
When the user locks the Spine and spawns or updates downstream nodes:

| Target Stage | Pre-Populated Fields |
| --- | --- |
| **`taste`** | Initial mood, pacing cadence, lighting contrast, and reference touchstones derived from `toneAndScope`. |
| **`story` / `script`** | Target runtime (`plannedDurationSec`), act/beat count, character **Want vs. Need** subtext constraints, and scene value-shift guardrails. |
| **`assets` (Subject Anchors)** | Draft Subject Anchor stubs for the **Protagonist**, **Antagonistic Force**, and **Primary Location** so visual identity locking starts immediately. |
| **Project / `assembly`** | Default target duration and format/aspect ratio from `toneAndScope`. |

---

## 2. `storyboard` Audio-First Animatic + `previs` Handoff

`storyboardPanels` on `UniversalGraphNode` (`client/src/types.ts`) already stores `{ id, beat, notes, reference, duration, camera, label }`. Upgrading `storyboard` and `previs` (`previs.threejs`) turns pre-vis into a real pacing gate before expensive `footage` generation.

### 2.1 `storyboard` as a Playable Radio-Play Animatic
- **Audio binding per panel:** Allow each `storyboardPanels` item to link a `voice_take` (or scratch TTS / `sound` clip) and optional timing offset.
- **Sequential animatic playback:** Playing the `storyboard` node (or previewing it in the timeline) steps through panel stills in order using each panel's `duration` synchronized against the bound audio track.
- **Goal:** Let the director hear pacing, dialogue rhythm, and beat timing *before* spending compute or API budget on video takes.

### 2.2 Seeding `previs` (`previs.threejs`) from `storyboard`
When a `previs` node is spawned from or connected to a `storyboard` node:
- Pass each panel's `camera`, `duration`, `beat`, and `notes` into the `previs` scene spec.
- Auto-seed low-poly staging blocks and initial camera trajectories/keyframes per beat so the director only refines blocking, focal length, and camera weight rather than building the 3D previs from scratch.

---

## 3. Shot-to-Shot Cinematic Continuity

Currently, `shotContextOverrides.continuityNotes` (`client/src/types.ts`) is populated manually or from generic scene summaries, while `assets` / `--sref` handle visual look parity.

### Automatic Exit-State Inheritance (`Shot N → Shot N+1`)
When creating or synthesizing prompt context for **Shot N+1** following **Shot N** within the same scene:
1. Extract Shot N's **exit state**:
   - Lighting motivation & time of day
   - Screen direction / eye-line (e.g., subject looking screen-right, camera on left axis)
   - Wardrobe / prop / physical condition (e.g., jacket torn, rain-soaked)
   - Emotional beat at the end of the shot
2. Inject that exit state into Shot N+1's `shotContextOverrides.continuityNotes` (as an editable, visible inherited block) so camera placement, lighting, and performance stay spatially and emotionally continuous across cuts.

---

## 4. Two-Pass Progressive Script Generation

Single-shot full-script generation (e.g., 8 beats with full dialogue and visual action in one `agy` / `claude` / `ollama` call) currently takes ~115s+ and risks hitting the 300s timeout or failing monolithically.

### Progressive Graph-Native Generation
Split script generation into two stages that map directly onto Shotgraph's existing node hierarchy:

1. **Pass 1 — Fast Beat Outline (~5–10s):**
   - Generate only the ordered beat list: `{ beatTitle, oneLineAction, valueShift, plannedDurationSec }`.
   - Render the beat/scene nodes immediately so the user can reorder, delete, or adjust durations right away.
2. **Pass 2 — Parallel / On-Demand Scene Expansion (~10–20s per scene):**
   - Expand each beat into full `script` dialogue and visual action **per scene node** (in parallel with bounded concurrency, or on-demand when the user selects a scene).
   - **Benefits:** Immediate creative momentum, isolated per-scene retries on failure (no lost full-script drafts), and the ability to begin storyboarding Scene 1 while later scenes are still expanding.

---

## Next Steps (Implementation Order)

1. Extend `ideation` node data/UI to capture the structured **Film Spine** (using the `film-spine` interactive Q&A flow) and wire pre-population into `taste`, `story`/`script`, and `assets`.
2. Add panel-level audio binding and sequential animatic playback to `storyboard`, plus `storyboard → previs` camera/duration seeding.
3. Implement `Shot N → Shot N+1` exit-state inheritance in `shotContextOverrides.continuityNotes`.
4. Split `skill-beat-scriptwriter` / script generation into Pass 1 (beat outline) and Pass 2 (per-scene expansion).
