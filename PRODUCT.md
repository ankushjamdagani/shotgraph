# Product

<!-- impeccable:product-schema 1 -->

<!-- Derived from the source at commit 22f725c (2026-12-09). -->

## Platform

web

The desktop browser is the authoring surface: an infinite graph canvas. Below the `md` breakpoint the app shows `ProjectReview` instead, a cut-review layout (scene picker plus selected take playback). Graph editing is not a mobile goal.

## Users

**Indie video creators**: solo creators or very small teams running Shotgraph locally to make AI-assisted videos. They arrive with an idea, a script, references or nothing. They need to carry it through story, script, scenes, shots and takes to a deliverable, keeping the alternatives they explored along the way. They finish in a professional tool (DaVinci Resolve, Blender) rather than inside Shotgraph.

## Product Purpose

Shotgraph is a local-first node-graph studio for developing and producing AI-assisted video. A creator sharpens an idea into a story, writes a script, breaks it into scenes, storyboards and rehearses them in low-poly Three.js previs, plans shots from the approved rehearsal, generates or imports takes, assembles a cut and hands it off. Success means they can explore directions in parallel, see what each generation actually used and cost, and deliver a real importable cut built from real media, without paying for generation they did not deliberately request.

## Positioning

Four mechanisms together, which neighbouring AI video tools do not truthfully share:

1. **Branching node graph.** Every creative stage is a node with typed ports. Variant families keep alternatives side by side. Choosing a variant switches only the relevant branch, cut, placement or reference. Cycles and incompatible connections are rejected.
2. **Local-first, keys optional.** The project is a folder the user owns, holding state, source footage, derived media, history and exports. Text generation runs on installed headless CLIs or Ollama, and image and voice can run on local runtimes. Hosted providers are opt-in.
3. **Real finishing handoff.** Exports produce a rendered video file, or FCPXML v1.10 and EDL with copied media for DaVinci Resolve, or a source package. (A Blender scene-assembly export exists in code and is hidden until video is complete.) Shotgraph does not try to replace the finishing tool.
4. **Rehearse before spend.** Storyboard panels feed a Three.js previs whose *approved rehearsal* is the required input to a Shot. Camera, blocking and timing are checked before any expensive take is generated.

## Operating Context

- **Runtime:** a local client on port 3000 and a Fastify server on port 3030. FFmpeg/FFprobe must be on PATH, and Finder Trash requires macOS. The server binds to `127.0.0.1` (opt in to other machines with `HOST=0.0.0.0`), and every route except the session bootstrap needs the per-server session token.
- **Entry:** Projects hub (search, sort, grid/list, rename, copy, remove/Trash) → **New Project** wizard or a blank project → studio canvas.
- **Wizard steps:** Brief → Sharpen (quick questions on conflict, stakes, ending) → Idea (logline, conflict, dramatic question) → Mood → Story (choose one direction or write your own) → Look → Review. The draft and route are resumable.
- **Studio:**
  - infinite canvas with select/box-select tools, zoom and fit
  - minimap, auto-arrange, sticky notes
  - Cmd+K command palette
  - floating node HUDs
  - undo/redo and a History popover
  - a project jobs list
  - status bar with the project-size chip and a System status chip (connection + monitoring)
  - Generations gallery
  - Asset library and Asset Studio
  - media trimmer
  - the project timeline in a bottom dock (full-screen Edit), with cut versions and a picture-layer toggle
  - the header **Export** popover: video file (MP4/ProRes), DaVinci Resolve bundle or source package, with readiness and history
- **Node graph (user-facing names):**
  - Idea → **Treatment** → **Story** → **Script** → **Scene** → **Previs** (one per Scene) → **Shot** (one per approved camera). A Treatment (mood, look, style frames) attaches to a Story and can shift the look of a Scene.
  - Dialogue and sound cues are written in the Script; their takes live on the Scene. Video takes (generated, imported or code) live on the Shot, which marks one ★ take.
- **Ownership:** Scenes own Shots, and Shots own Takes. The timeline is project-level, not a node: it auto-assembles the active Script's scenes and shots, plays each Shot's best picture (★ take, keyframe, previs, sketch, then a slate), places dialogue and SFX takes under their shots, and adds music from the library, titles and Asset overlays as layers. User edits are overrides. Each Script keeps its own cut versions.
- **Settings:** AI Providers dialog with per-output (Text / Image / Video) defaults and model access, the Ollama model tag, ComfyUI endpoint and workflows, and local media runtimes. Project settings have General, Typography and Providers tabs. General covers name, aspect ratio, target duration, FPS, project mode, genre and language.

## Capabilities and Constraints

**Providers in code today**

- **Text:** Antigravity CLI, Codex CLI, Claude CLI, Ollama (default `qwen3:4b`). ChatGPT deliberately errors as unconfigured.
- **Image:**
  - Gemini: Imagen 3, Gemini 2.5 Flash Image (image-to-image)
  - headless CLI image agents: Antigravity CLI, and ChatGPT through Codex CLI (`runCodexImage`)
  - ComfyUI image workflows
  - local MLX: Bonsai Image 4B, FLUX.2 Klein 4B
  - external copy-prompt targets: Midjourney, Flux, generic
- **Video takes:** ComfyUI video workflows (configured endpoint or managed ComfyUI), or import.
- **Voice:** Google Gemini Speech, ElevenLabs, Kokoro (local). Table-read controls and per-character voices.
- **Sound/music:** Sound nodes plus a music library whose entries record source URL, license and attribution.

**Generation contract**

- Jobs are queued, cancellable, cached by effective inputs, and recorded in a generations ledger with provenance, ratings and an Open trace link.
- Storyboard generation can fall back to the next ready provider during a quota cooldown.
- Unavailable engines and malformed responses surface errors with trace ids. No sample content is substituted and no percentages are invented.

**Delivery and observability**

- **Delivery:** Resolve bundle (`timeline.fcpxml`, `timeline.edl`, `timeline.json`, copied track media, `manifest.json`, `STYLE_GUIDE.md`, `IMPORT.txt`, and `subtitles.srt` when transcript text exists). It needs shots on the Video timeline or a baked composited master and Blender bundle (`scene_assembly.py`). The Motion composition renders a master. Native Resolve import and Blender execution remain manually verified at best.
- **Observability:** OpenTelemetry traces stored locally for 180 days and exported to self-hosted Langfuse when keys are set. Client errors go to self-hosted GlitchTip with an offline queue. Any generated output can be exported as a redacted debug bundle. Use Langfuse rather than an in-app trace viewer.

**Persistence**

- Atomic saves with `.bak`, stale-revision rejection, and history snapshots you can move between or open as a new project.
- Save As copies managed media. Original media is preserved.

**Engineering constraints**

- Previs and motion rendering is a pure function of time `t`. Capture runs frame by frame in headless Chromium on WebGL, using vanilla three r187 without R3F.
- Pre-release: projects are throwaway, with no backward compatibility.

**Present but unproven**

- Agent presence (an AG-UI protocol with a cursor overlay) is scaffolding seeded with static agents and is not a working parallel-agent feature.
- A `/prototypes` route and development-only Leva comparison controls exist for design review and are not product surfaces.

**Open decisions**

- Second independent idea roots, and whether Blender or Three.js outputs count as finished deliverables. Scope beyond desktop authoring plus narrow-screen review is undecided.

## Brand Commitments

- Name: **Shotgraph**. Icon: `client/public/icon.svg`.
- Two first-class themes, **Paper & Ink** and **Film Lab**, with a theme customizer. Every reviewed screen must work in both.
- The approved Projects hub and New Project wizard are the visual baseline. Their system is recorded in `client/DESIGN.md`, which owns it.
- Copy voice is plain, factual, short and imperative ("Start with an idea.", "Ready for the studio."). It is specific about failure and recovery, with no hype.

## Evidence on Hand

- Source of truth is the code. `README.md` and §3 of `docs/shotgraph-requirements.md` were brought up to date with it at `22f725c`. The rest of the requirements doc records intent and open decisions, not current behaviour. Check the topic docs under `docs/` against the code before relying on them.
- Look-preview imagery is in `client/public/look-previews/` and experience-lab references are in `client/public/experience-lab/`.
- Sample media is under `assets/` (images, music, sfx, subjects, video_clips, voice) and `raw_footage/`.
- Storybook (`npm run storybook`) covers reviewed patterns in both themes.
- No users, testimonials, customers, benchmarks, pricing or press exist. Do not fabricate them.

## Product Principles

1. **Keep alternatives visible.** Branching and variants are the product. Never collapse explored options into one overwritten state.
2. **Honest state over smooth illusion.** Show real milestones, real errors with trace ids, and real provenance. Never fake readiness, progress or generated content.
3. **The creator owns the work.** Local folder, preserved originals, portable handoff, hosted providers optional.
4. **Rehearse, then spend.** Reuse cached results, rehearse cheaply in previs, and make every expensive generation explicit and attributable.
5. **Delegate finishing.** Shotgraph shapes and assembles. Resolve and Blender finish.

## Accessibility & Inclusion

- Radix primitives for all interactive behaviour, visible keyboard focus, labelled icon-only controls.
- Both themes pass `node client/scripts/check-contrast.mjs` for text and control/focus boundaries.
- Honor reduced motion for transitions and artwork. Announce meaningful generation state changes to assistive technology.
