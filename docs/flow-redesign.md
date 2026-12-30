# Flow redesign: nodes, fields and workspaces

Decided 2026-12-15 in a filmmaker review of every node and field. This document is the target. Where the code disagrees, the code is out of date. Pre-release: no migration, no legacy aliases. Old projects may stop opening.

> **Partly replaced.** How 3D sets, cameras, sketches, frames and approvals work is decided in [One 3D set per location](superpowers/specs/2026-12-30-one-3d-set-design.md): a location has one 3D set, a shot can have several cameras and one approved, and Camera, Frame and Take are the stages of a shot. What this document says under Previs, Shot and "The film stage" about those is history. In Linear, Scenes, Previs and Takes became one step, [Shots](superpowers/plans/2026-12-29-shots-board.md).

## Principles

1. **The graph is for creative decisions.** Nodes are things a filmmaker writes and branches. Generated outputs live inside nodes as versions. Assembly and delivery live in workspaces, not nodes.
2. **One home per decision.** Each field has exactly one editable place. Nothing is mirrored read-only.
3. **Upstream changes mark downstream as stale; they never rewrite it.** The user reviews what changed and keeps or redoes.
4. **Images anchor consistency.** Treatment reference images and asset references feed every image and video generation.

## Vocabulary

| Kind | Meaning | Used for | UI |
|---|---|---|---|
| **Variant** | A different creative direction, as sibling nodes | Idea branch, Treatment, Story, Script, Previs | Side by side on canvas. One is **Active**, and downstream follows it. |
| **Version** | Another generation attempt at the same thing | Treatment images, sketches, keyframes, takes, voice lines, SFX | Strip inside the node, one **★ preferred** |
| **Alternate** | Another coverage option for a shot | Shot list entries | Stacked under the shot in the strip, one chosen for the cut |
| **Cut version** | A different edit | Timeline | The same pill as a variant, beside the Edit title and in the canvas timeline |

You write a variant, generate a version, shoot an alternate and edit a cut version.

Switching a variant is one action, the same in Linear and on the canvas (`switchVariant`, `activateNodeVariant`): it is in use at once, and the steps after it follow to its own branch. All Stories are variants of each other, and so are all Looks. A Look restyles the Story it is switched in and starts no branch. A Story made or copied in Linear is in use from the start. Each Story keeps the Idea it was written from. `isActiveVariant` in `activeChoices.ts` says which one is in use.

In Linear the Look, Story, Script and Edit headers show the step and the variant in use as a path. Scenes, Previs and Takes use a small pill beside the scene or shot title. Both open the same switcher (`components/variants/VariantPill.tsx`). Hover or focus a row to preview that variant and see its actions. Click the row to switch. A new Scene or Previs starts as a copy of the one in use. A take with media is archived, not deleted.

### Status

Every stage output has one state: **Empty · Draft · Approved · Stale · Running · Failed**.

- *Stale* means something upstream changed after approval. "Review" shows a diff of the inputs, then Keep or Redo.
- A node card shows **one badge and the next action** (for example "Stale · Review camera" or "Next: Generate keyframe").
- The shot strip shows **4 pipeline dots per shot**: Sketch · Camera · Keyframe · Take.
- Durations are always exact (7.5 s, never "8 s").

## Graph

```
Idea ─► Treatment ─► Story ─► Script ─► Scene ─► Previs (one per scene) ─► Shot (one per approved camera)
                      ▲                   ▲
                      └── Treatment ──────┘  (Story = film default, Scene = optional look shift)
```

**Removed node types:** Mood, Look, Voice, Voice Take, Sound, Video, Motion, Motion Take, VFX / Effect, Export.

### Idea (root)
- Fields: pitch, logline, dramatic question, payoff, format notes, tags.
- **Brief:** what the film is (format, runtime, genre, audience and so on). A Story stores only the brief fields it changes and follows the Idea for the rest.
- **Answers:** questions the Idea was asked, each with the writer's answer, kept beside the premise and never written into it. Prompts get both; where they disagree, the premise wins. Changing an answer marks Stories "idea changed". Editing the premise asks whether the answers still fit.
- **Sharpen** assist (conflict, stakes, ending questions) lives inside the panel.
- Editing marks child Stories "idea changed". No automatic rewrite.
- The New Project wizard only creates nodes. It finishes with Idea → Treatment → chosen Story connected on the canvas. Re-running it creates a new Idea branch. (The no-genesis sample template is reworked as later phases land.)

### Treatment (replaces Mood + Look)

Shown to people as **Look** (2026-12-23): in film, a treatment is a written story summary. Code, routes and stored data still say `treatment`.
- Look preset, look in your own words, grain, haze, light, palette (black and white, or 1 to 3 colours), **avoid list**. Feel and Pace belong to the Story, because the screenplay is written from them. A field that is not set adds nothing to prompts.
- **Images:** one ordered list of reference images, uploaded, added from a link or generated from the Treatment. Order sets priority. The first 4 can be sent to assets, keyframes and video takes, as many as the model has room for after cast, places and props; later ones are marked "Not sent". On the page they hang from the lower edge of the look, and a References field in the look counts them and adds more. A keyframe made without a previs frame keeps one slot for the nearest earlier frame. Changing the first 4 marks takes and keyframes stale. References never go to storyboard sketches, which are deliberately a drawn storyboard medium.
- Attaches to **Story** (film default) and **Scene** (override). On a Scene the override is a **look-shift delta**: only the changed fields (the Story's Feel and Pace included), shown as chips. It stays live against the parent.
- Variants are A/B looks, each with its own images.

### Story
| Field | Note |
|---|---|
| Angle | One line: what makes this variant different. Shown on the card. |
| Synopsis | How it starts, an empty line, then what gets harder. Linear shows it as Opening and Middle. It stops before the ending. |
| Ending | What happens last (`payoff`). Prompts that need the whole story get both (`storyText`). |
| Feel, Pace | Free text. They guide the screenplay and every step after it, with or without a Treatment. Changing them marks the script stale. |
| Structure | One pick (3-act, slow burn, twist reveal, loop…). It's a generation hint; plot pacing is folded in. |
| Cast proposals | Characters proposed by this variant. They become Assets when a Script is written from it, matched by name with a merge prompt. |

Removed: tone, lighting, color mode, negative guards, scene rhythm, director notes, plot pacing, the "Script" button.

### Characters and Assets
- A character is an **Asset** (`category: character`). "Cast" is the character filter of Assets. There's no second store.
- A character holds name, role, description, visual references and angles, and **voice** (provider, voice id, style).
- Story cast, Script speakers and shot subjects reference it **by id**. Renaming it renames it everywhere. Script speaker gets autocomplete, and an unknown name prompts "Create character?"
- Speakers and scene locations store asset ids; `speaker` and `slugline` are derived text refreshed on every save.
- **Locations** are environment Assets that hold the set description and references, reused by every Scene set there.
- **Also called** (`aliases`) links other names in the text to an Asset. **Tags** only group and find Assets; there are no folders.
- Who is in a scene comes from its script, less `excludedAssetIds` and plus its bindings. Who is in a shot is `subjectAssetIds`: absent means everyone in the scene, a list (even an empty one) means exactly those. The place is never in that list.
- A look can be fixed per scene (a binding with `variantId`); other scenes follow the default. Changing the cast or a look of an approved shot asks for approval again.
- Cast changes go through one route (`POST /projects/:id/cast`, `applyCastChanges`), so scenes, previs and shots stay in step.

### Script
- Writing only: scenes with slugline, objective, action, dialogue lines (speaker id, delivery, line) and sound cues.
- **Each dialogue line owns its voice takes** as versions (generate, regenerate, ★ preferred, delivery note). **Read** generates missing lines and plays a table read.
- **Script scenes create Scene nodes automatically, 1:1, bound by id.** Add a scene and its node appears. Reorder and the timeline reorders. Delete asks "delete or keep as orphan" when shots or previs exist. Edits mark the Scene "script changed".
- Script variants own their own Scene set. The timeline follows the Active Script.

Removed: the direction tab (scene rhythm override, atmospheric mood, visual look & grade, director notes) and manual scene binding.

### Scene
| Section | Fields |
|---|---|
| Header | Slugline and objective (read from Script, with "Edit in Script"), target duration |
| **Shots** | Shot list (below) |
| **Setting** | Location (environment Asset), time of day, weather, practicals present |
| **Continuity** | Enters with (wardrobe, props, condition), Leaves with (state changes). "Enters with" is pre-filled from the previous scene's "Leaves with". |
| **Sound** | SFX cues (auto-listed from script cues, plus manual) with takes as versions |
| **Direction** | Look-shift chips and Scene notes |

Removed: lighting text and rig, blocking text, axis convention, the Stage tab (all go to Previs), "Import assembly asset" (goes to Assets), the Staging/Stage tab names.

**Shot list row:** title (no number prefix), **shot type** (WS / MS / MCU / CU / ECU / OTS / POV / Insert / Two-shot; merges framing and viewpoint), subjects (Asset ids), action (the single "what we see" text), duration, sketch (draw / import / generate; versions), shot notes. A reference image sits under *More*. Alternates stack under a shot.

Removed from the row: lens, movement (go to Previs), aspect ratio (project setting), audio cut and cut checks (go to the timeline).

### Previs (one per Scene)
| Section | Content |
|---|---|
| Viewport | 3D set, a scrub bar across the whole scene with shot ranges, and a detail-level toggle |
| Camera | One per shot, auto-placed from shot type and subjects. Lens, height, angle, move path, 180° line. |
| Set and people | Set pieces belong to every shot; people belong to one shot and start where the shot before left them. A shot stores only what it changes. |
| Light | The rig (key source, temperature, hardness, ratio, sun azimuth and elevation, practicals), auto-seeded from Treatment lighting style, Scene time of day and practicals |

- **One set and one light rig per place.** The scene's own place keeps them on the Previs; a shot moved elsewhere with Where uses `places[locationId]`, shared by every shot there (`previsAt` in `shotSet.ts`).
- **The physical camera and the lighting rig exist only here.** If a camera move changes the framing, the shot list's shot type label updates. It's one value, not a copy.
- **Approval is per shot:** it locks camera and timing and captures the rehearsal clip and start/end frames.
- Set or light changes mark only the approved shots they affect. Those keep their old capture until approved again, or until **Keep camera** accepts it.
- **First approval of a shot creates its Shot node under this Previs.** Each Previs variant has its own Shots, with their own frames and takes; the shot list stays with the Scene. The open cut decides which Previs is active (`domain/activeChoices.ts`), and code that works on one Previs or Shot keeps using that one.
- Prompt lighting text is derived from the rig and style, never typed.

Removed: the Assets tab, the Export tab, "Use in timeline", "Create Shot", "Use this rehearsal in Shot", and the Animatic / Camera Matrix / Code ports.

### Shot
One vertical flow, no tabs:

1. **Header:** title, shot type, duration, rehearsal status (Stale → "Open Previs"). A frame or take made for an older camera is flagged with **Keep** or **Redo**.
2. **Keyframes:** start frame and optional end frame, made from the previs capture, Treatment reference images and subject Assets. Versions, approve, import.
3. **Prompt:** always composed from action, shot type, Treatment, continuity and dialogue timing, plus one optional **Extra direction** field. A collapsible **"What the model receives"** below it shows the request, reference images and dropped fields.
4. **Generate:** source is **AI video / Code (Remotion, Three.js) / Import**. Model picker on the button. Seed and workflow under Advanced. Cost and time estimate before running.
5. **Takes:** grid of versions: play, rate, ★ preferred, trace link. Action marks go under the take's *Align* menu.

Removed: Frames/Generate/Bundle/Takes tabs, the separate generation brief, "Choose placement", the "Generate Shot" duplicate, the Camera Rig port.

## Workspaces

### Layout
| Zone | What |
|---|---|
| Center | Graph canvas |
| Right side panel | Properties of the selected node (replaces floating HUDs). Resizable, about 420px. Breadcrumb (Script › Scene 2 › Shot 3), pin. |
| Bottom dock | Timeline: player and tracks. Clicking a clip selects its Shot. |
| Full-screen | **Previs** (3D) and **Edit** (timeline maximised), via Expand. Esc returns. |
| Header | Project, undo/redo, Activity, Settings, **Export** |

Removed: the All/Story/Shots/Edit mode tabs and the Checks button (replaced by Export readiness and stale badges).

### Linear (the way through the whole film)

The two workspaces are Linear and Nodes (the canvas), under one shared header. The open one is kept in the URL, so a reload stays there. The header also holds History, theme and the command palette; Checks is a menu in the status bar, and Settings is in the project menu; undoing an auto-arrange lives in the History dropdown.

The cast stands in a column on the right edge at every step, following the scene being worked on. A face opens a card to change how they look in this scene, from here on or everywhere; the full list and editor open in the same place. Names in the script, scene headings and the shot room open the same card. Under 1024px a header button opens the list instead.

The brief is a sentence under the Idea's title whose words are edited in place. A Story says how it differs from that brief, with Reset. Treatment is its own section between Idea and Story, as in the graph. The chosen look's example fills it, with one small form over the picture and the looks in a row along the bottom that scrolls sideways. A look brings its colours along unless the palette was chosen by hand. Light and Avoid are dropdowns that also take the user's own words; Avoid holds several. The reference images are the bottom of the same panel, always open: one row of equal cards that can be dragged or moved with arrows. The Add card stays at the end of the row and opens one popover: upload on the left; a link (public addresses only) or generation with its model and count on the right. It opens once the premise is written and every story has one: skipping the choice creates a default look with no preset, and so does deleting the last look of a written story. Creating one creates the empty Story it attaches to. None of them opens a dialog.

Idea, Treatment and Story start at the page's left edge, with labels above their fields (`pageGrid.ts`). Only Script has a left column: its scene cards start at that same edge, with the script text beside them. Text never moves sideways on scroll. The Idea is on trial in two layouts, a poster beside the text (default) and a title card over two columns. In development a Leva panel switches them (`useIdeaLayout.ts`). The Story is on trial in two layouts as well: its tension curve above the three parts (default), or the parts standing on the curve (`useStoryLayout.ts`), switched in the same panel. The curve draws the structure, not the text, and is never sent to a model. The first story starts from "Choose the story", which opens the suggested stories with the first one shown in place of the writer's own; clicking a part copies it, and each story in the list can be copied whole. The list is a dashed box that hangs from the line above the story; only the story on show is open, with its angle and how it begins. Select fills an unwritten story, and asks whether to update a written one or add a copy; an update can be undone. When a layout is chosen, delete the other; with the last choice, delete the panel and the `leva` dependency.

Words that can be edited inside a sentence (the brief, a Story's structure) have a faint tint. Their choices float under the word, so opening one never moves the page.

Premise, context, synopsis, angle and payoff are saved as markdown and never show its symbols: `markdown-editor.tsx` edits them, and `markdown-text.tsx` shows them on cards.

One rule per direction, so a film with many scenes and shots stays readable:

- **Down** moves the film through production. Idea, Story and Script are read as a page. A scene's heading and objective are written on its card, not on the page (only a phone-width page has no cards, so there the heading stays on the page). The card scrolls up beside its script and stays once it reaches its row. Its actions follow the view: Scene AI, reorder and delete beside the script; open or edit the script, and switch previs version, on the film stage. The newest card fills the height left below it and gives it up as the next one arrives, so the cards are always one continuous list. Shots take the full height of their scene's row in the film's shape; a scene with more than fit scrolls sideways on its own. Every frame in the film is one size, including the empty one a scene is planned from.
- **The film stage** then pins, and its steps are sections of the left navigation: Scenes, Previs, Takes, Edit. The stage pins behind the last screen of the script. As the script leaves, the space under it fills with shots from the last scene up, each appearing in place, one at a time from left to right; previs wipes over them in the same frame, takes wipe over previs, and the frames spread out in time and drop into one strip above the timeline editor. A frame keeps its place through every step. A step shows only its own work: a shot without a previs or take says so, and only the timeline falls back to the best picture. In the left navigation a section waits at the foot of the list, rises level with its content's top edge, and opens into the space above the next section. Nothing is marked active by scrolling. The navigation collapses to a strip of icons, and starts that way in windows under 1440px; the choice is remembered.
- **Right** is time: a scene's shots in cut order.
- **In** is one shot. Its frame grows into the shot room on the step the stage is showing (Plan, Previs, Shoot), and Escape folds it back into the same frame. Scene settings, continuity and sound are in one scene strip, opened from the scene's name in the shot room or from its card on the stage. In the shot room, arrow keys and the title menu move between shots.

Position is a pure function of scroll (`stageLayout.ts`), so scrolling back rewinds. All scenes always fit the stage: past about seven, the scene in focus is magnified and the rest become thin rows. Every step runs from the first scene to the last, and the focus glides back to the top between steps. Reduced motion snaps between states.

### Timeline (project-level, one timeline type)
- **Auto-assembled:** Active Script scene order, then each Scene's shot order (chosen alternate), then one placement per shot with duration from the shot list.
- Each placement shows the **best available picture**: ★ take → approved keyframe → previs capture → sketch → slate card. A **layer toggle** forces one layer (Sketch / Previs / Keyframe / Take) to watch a timed storyboard or animatic.
- Code takes render natively. Mixed AI and code cuts are supported.
- User edits (trim, split, reorder, transitions, J/L audio cuts) are **overrides** on the assembly. New shots insert in place.
- Audio: preferred dialogue line takes and SFX cue takes are placed under their shots. **Music** is a timeline layer from the music library, with license and credits kept. Gain, fades and loop are set here.
- Layers: Title (native text), Image/Video overlay (Asset), Animated overlay (code source). Blend, opacity and timing are timeline properties.
- **Cut versions:** a pill (`CutVersionMenu`). New assembles afresh from the shot lists, Duplicate keeps the edit. Story and Script variants each keep their own cut versions. Each cut has its own Previs choices and its own ★ takes (`timelines[cut].takes`); a new cut starts with those of the open one.
- **Switching a Previs or a Scene** keeps the scene's clips and attached layers for the one that is left (`project.sceneEdits`, `services/sceneEdits.ts`) and brings back those of the chosen one. The first time, the clips keep their order and lengths and play the new branch's pictures. A Story without a Script has no cut of its own yet.

### Export (header popover)
| Part | Content |
|---|---|
| What | Cut version, range (whole film / selected scenes) |
| Format | **Video file** (MP4 H.264, ProRes option) · **DaVinci Resolve** (FCPXML, EDL, media, SRT) · **Source package** (media, code sources, timeline manifest) |
| Settings | Resolution, FPS and audio default to project settings and can be overridden. Burn-in subtitles (video only). |
| Readiness | Blockers before export, with a choice to allow placeholders or require final takes |
| History | Past exports: date, format, version, stale flag, Reveal in Finder |

The Blender previs scene stays in code but is **hidden from the UI** until after video is complete.

Removed: Prepare preview (the timeline renders on demand), Download MP4 (Reveal in Finder instead), Output settings (go to project settings), and every other export entry point.

### AI models
- Settings holds defaults per output type (Text, Image, Video, Voice), plus keys and local runtimes.
- **Every AI action is a split button** (`[Generate keyframe ▾]`) listing ready models, with cost and local/hosted shown. The pick is remembered per action type, per project. A label appears when it differs from the default.
- An unavailable model is stated on the button. There is no silent fallback.
- The provider is **not shown on cards**. It's recorded on each version and visible in its details and trace.

### Activity tray (replaces the jobs modal and the Generations gallery)
| Part | Content |
|---|---|
| Queue | Running and queued jobs: thumbnail, what ("Shot 3 · keyframe"), model, real progress or elapsed time, cost, Cancel |
| Batches | One expandable row per batch, with Cancel all |
| Order | Drag to reorder queued jobs, pause/resume the queue |
| Failed | Error and trace id, Retry, Retry with another model |
| History | Finished results: rate, open, compare |
| Canvas | Job badge on nodes, completion toast with "Review" |

## Cleanup (delete)

- `/prototypes` route, the toolbar Prototypes button, `client/src/components/canvas/prototypes/**` (uncommitted files included)
- Leva dev controls (the "Design controls" button on the Projects hub)
- Legacy node-type aliases (`ideation`, `creative.idea`, `story.master_script`, `gen.voice`, `source.voice`, `source.audio`, `story.scene_beat`, `cinematography.shot`, `gen.video_take`, `footage`, `vfx.overlay`, `editor.video`, `sink.video_assembly`, `sink.export`, `source.motion`, `editor.motion`, …)
- Dead ports: Previs `out_media` / `out_spatial` / `out_code`, Shot `out_spatial`, Take `in_spatial` / `in_animatic`
- Agent presence scaffolding (AG-UI cursor overlay, static seeded agents)
- The node types removed above

## Phased plan

Each phase ships on its own, leaves the app working, and removes what it replaces in the same phase. No compatibility layers.

| # | Phase | Scope | Depends on |
|---|---|---|---|
| **0** | **Cleanup** ✅ | Prototypes, Leva, agent presence, dead ports and unused port types, provider picker off cards. Node-type aliases are removed in the phase that deletes or reworks each node type, not here. | — |
| **1** | **Shell** ✅ | Right side panel replaces floating HUDs (existing panels move in as they are). Slim header. Activity tray (replaces jobs modal + Generations gallery). Status model and one badge + next action per card. Shared AI split-button component and per-action model memory. | 0 |
| **2** | **Assets as single entities** ✅ | Characters and Locations as Assets referenced by id. Voice on character. Speaker autocomplete. | 1 |
| **3** | **Treatment** ✅ | Merge Mood + Look into Treatment. Moodboard, style frames (lookdev), references wired into image/video generation. Scene look-shift delta. Remove Mood/Look nodes and every direction field from Story, Script and Scene. | 1, 2 |
| **4** | **Idea, Story, Script** ✅ | Idea fields + Sharpen assist. Wizard creates nodes only. Story fields. Script = writing only. Per-line voice takes + Read. Auto 1:1 Script scene → Scene node. Remove Voice and Voice Take nodes. | 2, 3 |
| **5** | **Scene + shot list** ✅ | Scene sections (Shots, Setting, Continuity, Sound, Direction). Shot list row fields and shot types. SFX cues with takes. Remove Sound node and Stage/Staging tabs. | 4 |
| **6** | **Previs per scene** ✅ | One Previs per Scene: set, blocking, cameras per shot from shot type, lighting rig, per-shot approval, Shot node created on approval, shot-type label sync. Full-screen Previs workspace. Remove per-shot Previs. | 5 |
| **7** | **Shot** ✅ | One-flow Shot panel. Prompt + "What the model receives". Code as a take source. Remove Motion Take. | 6 |
| **8** | **Timeline** | Project-level auto-assembled timeline with overrides, best-available picture, layer toggle, cut versions, music/titles/overlays, dialogue and SFX placement. Bottom dock + full-screen Edit. Remove Video, Motion and VFX nodes. | 7 |
| **9** | **Export** | Header popover, 3 formats, readiness, history. Blender hidden. Remove the Export node and the other export entry points. | 8 |

Phase 1 lands in slices: **1a** side panel ✅, **1b** Activity tray ✅, **1c** status model + card badge ✅, **1d** AI split button ✅.

Phase 3 lands in slices: **3a** Treatment node, Story link, Scene look shift, Mood/Look/direction removed ✅; **3b** moodboard and style frames wired into generation ✅.

Phase 4 lands in slices: **4a** Idea fields and Sharpen, Story fields, "idea changed" staleness, wizard creates nodes only and adds Idea branches ✅; **4b** Story cast proposals → Assets merge, voice takes on dialogue lines and Read, Voice/Voice Take nodes removed ✅; **4c** Script scenes create Scene nodes 1:1 ✅.

Phase 5 lands in slices: **5a** shot list rows name one shot type ✅; **5b** Scene sections Shots / Setting / Continuity / Direction, staging text and Stage tab removed, light rig edited in Previs (Lighting tab) ✅; **5c** SFX cues with takes in the Scene's Sound section, Sound node removed ✅. Placed takes still become internal `stage: 'sound'` timeline sources until Phase 8.

Phase 7 lands in slices: **7a** one-flow Shot panel ✅ (header with shot type, duration and rehearsal status; Keyframes → Prompt → Generate → Takes, no tabs; the prompt follows the shot plan's action until edited, marked Auto/Edited with "Use plan action"; "What the model receives" folds under it; Generate picks AI video or Import; "Choose placement" stays while a shot can sit in the cut more than once (Phase 8 makes it one placement per shot); video generation refuses an outdated or not-yet-pulled rehearsal on the server, not only in the UI); **7b** Code as a take source, Motion Take removed ✅ (a code take is a Shot's `footage` take with `type: 'source.motion'`, created with `source: 'code'`; it lives in the Shot's Takes with its runtime, settings, size, source and render state, and "Edit composition" opens it in the Motion editor; it plays in a timeline only once rendered and fresh).

Phase 8 lands in slices:
- **8a** Video, Motion and VFX nodes leave the graph ✅. The timeline is one project timeline (no `kind`), opened with `POST /film-timeline` and never a canvas card; its record stays an internal `editor.video` node, and its text/overlay sources are internal `assembly` nodes. Code takes render natively: the timeline plays and exports a code take straight from its composition source (no pre-render, no masters), so it is placeable once it has a source. Timeline usage edges, HyperFrames overlays, Motion timelines, Montage Rhythm and the Video/Motion/VFX/Working Cut panels are removed. This supersedes 7b's "plays only once rendered".
- **8b** Cut versions dropdown ✅. Each Script owns its cut versions (`filmScriptId`; `scriptCuts` remembers the last one open per Script). Switching the Active Script opens that Script's cut and leaves the other Script's cut as edited, instead of rewriting one shared timeline. The timeline toolbar's dropdown switches cuts and adds one (copy of the open cut, or a fresh assembly), renames and deletes (a Script keeps at least one). Routes: `POST /timelines`, `PATCH /timelines/:id {title}`, `DELETE /timelines/:id`.
- **8c** Best-available picture, layer toggle, one placement per shot. **8c-1** ✅ a placement without a picture exports its stand-in: the timeline render already drew the previs capture, schematic or a slate card, and review exports (MP4, DaVinci) now accept it with a warning (DaVinci gets a PNG via `materializeSlate`); a master export still requires real takes. **8c-2** ✅ a Shot's ★ take plays wherever the Shot is placed (split pieces included), aligned to its action mark; an edited placement, or one the take is too short for, is offered the ★ take as "Update available" instead; clearing the ★ returns an unedited placement to its stand-in. Preferring a take is how it reaches the timeline, so "Choose placement" and "Use in timeline" are gone; a Shot with no placement keeps "Add to timeline", which also ★s the take (as does `use-in-video`). **8c-3** ✅ layer toggle: the timeline toolbar's Picture menu (Best available / Sketches / Previs / Keyframes / Takes only) forces one layer on every placement for viewing (`forcePictureLayer`, `layerPicture`); a placement without that layer shows a card naming what is missing. The cut is unchanged. Phase 8c ✅. **8d** Music/titles/overlays layers, full-screen Edit.
- **8d** ✅ Music, titles and overlays. **Add music…** in the timeline Add menu opens the music library and lays the track on a `Music` lane from the start of the cut (`POST /timelines/:id/music`); the track is copied into `assets/music/` and its license and attribution stay on the source (`metadata.musicCredit`, for the Phase 9 export credits). Sound layers can **loop** (`layer.loop`): the preview wraps media time and the render reads the source with `-stream_loop -1`. Overlays: the visual-layer picker lists Asset pictures (`POST /timelines/:id/asset-overlay`, an `assembly.overlay` over the whole cut) beside takes and code sources (animated overlays); titles stay native text. **Full-screen edit** (toolbar toggle, Esc exits) hides the canvas and lets the preview and timeline docks fill the window.
- **9a** ✅ Export popover in the header (⌘E): cut version, format (Video file MP4/ProRes · DaVinci Resolve · Source package), output size/fps, an **Allow stand-in pictures** switch (off = master: real takes required), readiness from `GET /export-status`, and History (`project.exportHistory`: format, cut, time, **Out of date** when the cut's content hash changed, Reveal in Finder via `POST /exports/:id/reveal`; disabled under tests with `STUDIO_REVEAL_DISABLED`). Every export path records itself. The DaVinci modal is deleted.
- **9b** ✅ The header Export is the only entry point: the timeline toolbar loses Prepare preview, Export MP4, Export sources, Download last export and DaVinci handoff; the Export node (HUD, card menus, `stage: 'export'` creation, its ports) is gone; the command palette and project menu open the popover (**Export…**). Blender has no UI entry (the `/api/export/blender` route stays in code). PRODUCT.md and README.md describe the new graph, timeline and export. Phase 9 ✅.
- **9c** ✅ Phase 9 leftovers. Project settings own output: every timeline is conformed on save to the project FPS and aspect-ratio size (`conformTimelineOutput`; a changed FPS retimes frame counts through seconds, source trims stay in seconds), and the timeline's **Output settings** dialog is gone. Color space moved into the Export popover (video and DaVinci). The preview's idle overlay no longer offers **Prepare preview**: it prepares itself once a shot has media. The `'export'` production stage is removed from the stage types, validation and the node card.

Phase 6 lands in slices:
- **6a** One Previs node per Scene. It is created with its Scene (1:1, like 4c) and holds the scene's set/stage (`previsBlocking`, moved from the Scene), the light rig (moved from Scene `artifacts.environment.lightRig`), the detail level, and `previsShots[planId]`: per-shot camera overrides, optional shot blocking (moving stand-ins), action marks, duration and `approvedRehearsal`. Approving a shot (`POST /nodes/:previsId/shots/:planId/approve`) creates its Shot node on first approval (parent = the Previs, `artifacts.metadata.planId`). Plans lose `linkedPrevisId`; per-plan Previs nodes, "Create Shot", "Use this rehearsal in Shot" and the previs Assets/Export tabs are removed. The Previs panel gains a shot selector; Lighting moves fully here. ✅ A Scene variant gets its own Previs seeded with the set and rig; a Previs variant copies set, rig and cameras without approvals. 
- **6b** Full-screen Previs workspace: viewport with a scrub bar across the whole scene and shot ranges; Set, Blocking, Cameras (one per shot), Lighting sections; per-shot approval. ✅ The Previs panel's full-screen button (Esc leaves) shows a large viewport (camera view, or a 16:9 stage view on Blocking) over a scene strip: one segment per shot sized by duration, with its state and the playhead. Clicking a segment picks that shot at that moment; "Play scene from here" plays on into the next shot. The Plan/Camera/Blocking/Lighting controls and approval sit beside it.
- **6c** Blocking or lighting changes mark approved shots Stale (they keep their capture); a camera framing change updates the shot list's shot type; prompt lighting text derived from rig + style only. ✅ Reframing a shot in Previs writes the plan's shot type (an OTS/POV/two-shot kept at its medium framing stays as it is); retiming writes the plan's duration, so the two never disagree. Shot-plan notes are composition notes; the rig prompt line cites the Previs.

Known e2e failures that predate the redesign (they also fail at the commit before Phase 0). Each is rewritten or deleted by the phase that reworks its flow:

| Test | Owner phase |
|---|---|
| ~~`working-cut-variants`~~ rewritten around the cut versions dropdown | 8b ✅ |
| ~~`comfy-generation`~~ passes since 7a (Shot flow without tabs; the spec approves keyframes before video) | 7 ✅ |
| ~~`motion-output`~~ shared Motion timeline test deleted with Motion timelines | 8a ✅ |
| ~~`rendered-motion-video`~~ rewritten: a code take plays natively in the timeline | 8a ✅ |
| ~~`video-connections`~~ passes since 8a | 8a ✅ |
| ~~`director-sequence`~~ passes since 8b (each Script variant keeps its own cut) | 8b ✅ |
| ~~`timeline-audio-export`~~ passes since 8c-1 (stand-in pictures export) | 8c ✅ |
| ~~`davinci-recovery`~~ passes since 9a (rewritten for the Export popover) | 9 ✅ |
| ~~`previs-handoff`~~ rewritten for one Previs per Scene in 6a | 6 ✅ |
| Not-owned failures are quarantined with `test.fixme` and listed in `e2e/known-failures.txt` (since 9a); diff runs with `scripts/e2e-diff.mjs` | — |
| `project-saving` › global Save includes a note while its text editor still has focus | not owned; fix separately |
| `trace-links` › trace link, Shot take trace, Idea draft traceHistory, mocked voice trace, Generations popover ratings (5 tests) | not owned; fix separately |
| Pre-existing e2e failures (quarantined at 9a) | ✅ All fixed after Phase 9: the tests followed old UI (Idea pitch field and Sharpen proposals, wizard draft key and single Story, Shot panel without tabs, scene sluglines, trace links to the local `/view` page). The suite is fully green with nothing quarantined. |

After phase 9, update `PRODUCT.md` and `README.md` to match.
