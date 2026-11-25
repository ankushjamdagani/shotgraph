# Spatial Studio V2: Comprehensive Master Architectural Blueprint & System Plan

## 1. Executive Vision & Core Philosophy

**Spatial Studio V2** is a local-first, zero-API-key cinematic director studio designed to bridge generative AI video creation, professional non-linear editing (NLE), and autonomous AI agent workflows.

### 1.1 The Spatial Canvas Paradigm Shift
Traditional generative video web interfaces rely on rigid multi-step columns or restrictive right-side inspector panels. Spatial Studio V2 replaces this with an **infinite spatial director canvas** powered by `@xyflow/react`:
- **Canvas-Centric Creative Flow**: All ideation, screenplay writing, visual asset generation, shot optics planning, footage take review, and timeline assembly happen in a single spatial graph (DAG).
- **In-Place Floating HUDs**: Instead of rigid fixed sidebars, controls open as in-place floating Heads-Up Displays (HUDs) positioned dynamically adjacent to the active node, with automatic viewport collision detection and pin locking.
- **Local-First Zero-API-Key Foundation**: All core editing, audio synthesis, foley cue planning, rhythm cutting, and timeline exports run locally on-device (via macOS native `say` + `ffmpeg`, procedural acoustic analysis, and local NLE formatting), with prompt synthesis pipelines for Runway Gen-3, Kling, Luma Dream Machine, Sora, Minimax, Flux, Midjourney, and ComfyUI.

---

## 2. Complete System Architecture

```mermaid
flowchart TD
    subgraph UI_Viewport["Spatial Canvas & Viewport Layer"]
        Toolbar["Left Vertical Floating Toolbar<br>(Pointer V, Marquee S, Hand H, Sticky N, Undo/Redo, Zoom)"]
        Canvas["React Flow Spatial DAG Canvas<br>(useNodesState, 60fps Dragging, Handle Growth)"]
        HUD["Viewport-Bounded In-Place HUDs<br>(Idea, Script, Shot, Take, Comp, Asset)"]
        Minimap["Interactive MiniMap<br>(Stage Silhouettes, Previews, Click-to-Center)"]
        Timeline["Bottom Multi-Track Timeline Dock<br>(Playhead Scrubber, Scene Reordering, Cut Switcher)"]
        HeaderMenu["Project Name Menu & Theme Dropdown<br>(Rename, Duplicate, Recents, Dark/Light Themes)"]
        SettingsModal["Project Settings Modal<br>(General Specs, Typography, Themes, Taste & Style DNA)"]
    end

    subgraph Core_Engine["Unified Action & State Engine"]
        ActionRegistry["StudioActionRegistry<br>(Single source of truth for all UI & Agent operations)"]
        CmdK["CMD+K Command Palette"]
        MCPAgents["MCP Server / AI Agent Interface"]
        ToastErrorBoundary["StudioErrorBoundary & Toast System"]
    end

    subgraph Creative_Suite["Creative Suite & Prompt Synthesis (9 Repos)"]
        VideoDirector["win4r/video-director (Cinematics & Optics)"]
        TakeOne["talsiach/take-one (Actor Seed & Coverage)"]
        Rossark["rossark0/rossark-motion (Camera Weight Flow)"]
        Huashu["alchaincyf/huashu-motion (Kinetic Typography)"]
        Reanimate["NiazMorshed2007/reanimate (SVG Path Morphing)"]
        Explainroo["vincentsch/explainroo (Whisper Forced Sync)"]
        Argo["shreyaskarnik/argo (Demo Overlays)"]
        Earshot["Leonxlnx/earshot (Foley & Acoustic Engine)"]
        Cook["Leonxlnx/cook (Autonomous Montage & Rhythm)"]
    end

    subgraph Local_Backend["Node.js / Express Backend & Local Media Stack"]
        ProjectService["Project & DAG Service<br>(Soft invalidation, safe deletion, scene management)"]
        ProjectRegistry["ProjectRegistry (~/.studio/projects-index.json)<br>(Cascading presets, recents, Finder trash)"]
        LocalMedia["Hosted & Media Stack<br>(Gemini Speech API + ffmpeg normalization, WAV takes)"]
    end

    Toolbar --> Canvas
    Canvas <--> HUD
    Canvas <--> Minimap
    Canvas <--> Timeline
    HeaderMenu --> SettingsModal
    CmdK <--> ActionRegistry
    MCPAgents <--> ActionRegistry
    ActionRegistry --> Canvas
    ActionRegistry --> Timeline
    ActionRegistry <--> ProjectService
    ProjectService <--> ProjectRegistry
    ProjectService <--> LocalMedia
    ProjectService <--> Creative_Suite
```

---

## 3. Spatial Canvas Engine & 60fps Interaction Architecture

### 3.1 60fps Cursor-Glued Dragging
- **Decoupled State Engine**: Converted graph state in `SpatialDirectorCanvas.tsx` to `useNodesState` and `useEdgesState` passing `onNodesChange` and `onEdgesChange` directly to `ReactFlow`.
- **Zero Mouse Latency**: During dragging, node coordinates update locally at 60fps matching cursor velocity. State persistence to `project.nodes` and `PATCH /api/projects/:id` triggers asynchronously on `onNodeDragStop`.

### 3.2 Modern 3-Tool Interaction Modes
| Tool | Shortcut | Canvas Drag Behavior | Node Drag Behavior | Cursor |
|---|:---:|---|---|:---:|
| **Pointer Tool** | `V` | Pans the canvas smoothly | Drags selected node(s) | `default` |
| **Area Select Tool** | `S` | Draws rectangular marquee selection box | Selects & initiates box | `crosshair` |
| **Hand Pan Tool** | `H` | Pans the viewport smoothly | Pans canvas without moving nodes | `grab` / `grabbing` |

### 3.3 Director Sticky Notes (`N`)
- Custom React Flow node type `stickyNote`.
- **4 Color Presets**: Amber/Yellow (`#FEF08A`), Sky Cyan (`#BAE6FD`), Coral Rose (`#FECDD3`), Mint Emerald (`#A7F3D0`).
- **Click-to-Edit Markdown**: Click toggles auto-resizing textarea; blur renders formatted markdown (headers, bold/italic, bullet lists, interactive checkboxes `[ ]`, and links).
- **Position Pinning**: Pin button locks note position (`isPinned: true`) preventing accidental canvas displacement.

### 3.4 Auto-Layout & Beautify Flow (`B`)
- Auto-aligns nodes along sequential horizontal production stages:
  - `ideation` ($x = 60$) &rarr; `script` ($x = 420$) &rarr; `shot` ($x = 780$) &rarr; `footage` ($x = 1140$) &rarr; `vfx` ($x = 1500$) &rarr; `assembly` ($x = 1860$).
  - Resolves vertical overlapping with a uniform $280\text{px}$ offset and fits view with gentle animation.

---

## 4. Node Architecture & Visual Hierarchy

### 4.1 Width-Only Resizing & Constrained Defaults
- **Default Width**: All production version nodes default to $320\text{px}$ (`w-80`).
- **Dynamic Auto-Height**: Card heights adjust automatically to fit dialogue, prompt text, and thumbnails without content truncation or clipping.
- **Horizontal `<NodeResizeControl>`**:
  - Left and right edge handles constrained between $280\text{px}$ (min) and $640\text{px}$ (max).
  - Width updates persist in `node.width` and sync to project state.

### 4.2 Distinct Silhouettes for All 8 Production Stages
1. **Idea Premise (`ideation`)**:
   - Golden amber accent (`#F59E0B`), lightbulb signature badge, bold premise statement, core thesis question.
2. **Screenplay Beat (`script`)**:
   - Emerald accent (`#10B981`), typewriter styling, speaker slug, dialogue excerpt, audio stem badge, one-click voiceover generation.
3. **Subject Anchor (`assets`)**:
   - Electric violet accent (`#8B5CF6`), portrait media frame (1:1 / 4:5), turnaround angle badge (`portrait`, `three_quarter`, `full_body`), anchor star.
4. **Director Shot Optics (`shot`)**:
   - Cyan accent (`#06B6D4`), anamorphic lens specs (e.g. `35mm Anamorphic`, `f/1.8`), camera motion trajectory pill, `--sref` continuity tag.
5. **Video Take Slate (`footage`)**:
   - Cinema gold accent (`#EAB308`), 16:9 monitor slate, hover-to-play video preview, model engine tag (`Runway Gen-3`, `Kling`, `Luma`), active cut star toggle.
6. **Motion Graphics & VFX (`vfx`)**:
   - Hot magenta accent (`#D946EF`), alpha overlay badge, in-point timecode, duration, blend mode (`screen`, `multiply`, `additive`).
7. **Master Composition (`assembly`)**:
   - High-contrast zinc accent (`#FAFAFA`), multi-track NLE channels, total duration summary, FCPXML DaVinci bundle export trigger.
8. **Director Taste DNA (`taste`)**:
   - Rose accent (`#F43F5E`), visual style swatches, cut pacing metrics, lighting DNA guidelines.

### 4.3 Hover Quick-Add (`+`) Next Stage Badges
Hovering over any node's right source handle reveals an animated quick-add badge:
- **Ideation** &rarr; `+ Script Beat`
- **Script Beat** &rarr; Multi-stage picker (`+ Shot & Optics`, `+ Subject Anchor`)
- **Subject Anchor** &rarr; `+ Shot & Optics`
- **Shot & Optics** &rarr; `+ Video Take Slate`
- **Video Take Slate** &rarr; `+ Motion Graphics & VFX`
- **Motion Graphics / VFX** &rarr; `+ Master Composition`

Clicking the badge calculates clean downstream coordinates (`x = currentX + currentWidth + 80`), auto-spawns the node, creates the connecting edge, selects the node, and opens its in-place HUD.

### 4.4 Soft Invalidation & DAG Integrity
- Modifying or deleting an upstream ancestor (e.g. Script or Idea) does **not** delete downstream assets or takes.
- Affected children receive an amber warning bar: `⚠️ Ancestor modified: [Script Dialogue Changed]`.
- A one-click **"Re-sync"** button recalculates prompt variables against updated upstream state.

---

## 5. In-Place Viewport-Bounded Floating HUDs

All stage-specific inspector and synthesis controls open as floating HUDs anchored adjacent to the selected node in canvas space:
- **Collision Detection**: If the active node is near the right or bottom screen edge, the HUD automatically flips to the left or top to prevent clipping.
- **Pin Locking**: Pin toggle button locks the HUD open, allowing multi-node comparison.

### 5.1 Stage HUD Implementations
1. **Screenplay HUD (`ScriptFloatingHud.tsx`) & Voice Performance HUD (`VoiceFloatingHud.tsx`)**:
   - Visual action description & spoken dialogue line editor on Script; dedicated `gen.voice` controller and immutable `source.voice` takes.
   - Speaker casting (Anya, Marcus, Narrator) & pluggable hosted speech generation (starting with Google Gemini Speech + `ffmpeg` WAV normalization).
   - **Earshot Foley Engine**: Procedural acoustic scene analysis producing cut-synced foley hitpoints and ambient beds.
2. **Shot Director & Optics HUD (`ShotFloatingHud.tsx`)**:
   - Camera motion trajectory: `Slow Push-In Z-Axis`, `Orbit 360 Parallax`, `Truck Left Dolly`, `Boom Crane Up`.
   - Optical specs: Focal length (`24mm Wide`, `35mm Anamorphic`, `50mm Portrait`, `85mm Macro`), Aperture (`f/1.4`, `f/1.8`, `f/2.8`, `f/4`).
   - Platform prompt tabs: Runway, Kling, ComfyUI, Luma Dream Machine.
   - Creative suite skills injection pills: `[🎬 Video Director]`, `[🎯 Take-One Pin]`, `[🎥 Rossark Flow]`, `[⚡ Huashu Spring]`.
   - One-click rich prompt copy with `--sref` style reference continuity.
3. **Video Take Review HUD (`TakeFloatingHud.tsx`)**:
   - Embedded video monitor with playback scrubber and timecode display (`00:00:02:18 / 00:00:05:00`).
   - Active Cut star button (`⭐ Currently Active Cut`).
   - **Take-One Director**: Actor seed consistency pinning (`#8492019`) and camera coverage angle matrix (Master Angle, OTS, Medium Close-Up, Choker Macro, Dutch Angle).
   - Drag-and-drop replacement zone for local MP4 video files.
4. **Composition & Timeline HUD (`CompositionFloatingHud.tsx`)**:
   - Multi-track channel strip monitor: Track V2 (Alpha Overlays), Track V1 (Video Cuts), Track A1 (Voiceover), Track A2 (Foley SFX).
   - **Cook Montage Loop**: Rhythm cutting engine with tempo slider (60–160 BPM) and pacing modes (*Frenetic, Rhythmic, Measured, Contemplative*), generating cut instructions and eyeline continuity analysis.
   - One-click DaVinci Resolve FCPXML bundle export.

---

## 6. Timeline, Scenes & MiniMap Navigation

### 6.1 Bottom Playback Dock (`BottomPlaybackDock.tsx`)
- **Timecode Scrubber**: Draggable playhead scrubbing timecode smoothly across project duration.
- **Scene Blocks**: Visual blocks representing project scenes; clicking any scene block smoothly centers the spatial canvas on that scene's nodes.
- **Scene Add & Reorder**: Inline `+ Add Scene` button and drag-to-reorder scene sequence.
- **Cut Switcher**: Quick toggle badge on scene blocks to switch active video take.

### 6.2 Interactive MiniMap
- Stage-colored silhouettes and embedded media thumbnails.
- Hover preview tooltip card showing node title, stage tag, and visual slate.
- Click-to-center viewport navigation with 500ms easing (`setCenter(x, y, { duration: 500 })`).

---

## 7. Project Management, Settings & Theme Engine

### 7.1 Project Name Header Dropdown (`ProjectNameMenu.tsx`)
Clicking the project name in the top navigation reveals a popover menu:
- **Inline Rename**: Click-to-edit project title with Enter confirmation.
- **Duplicate Project**: Instant duplication producing `<Name> (Copy)` with cloned DAG.
- **Export DaVinci Bundle**: Generates FCPXML timeline and media folder.
- **Project Settings**: Direct shortcut to modal (`Cmd+,`).
- **Recent Projects Submenu**: Displays last opened projects with humanized timecodes and direct switching.
- **Delete Project**: Confirmation modal with checkbox to move project directory to macOS Trash or unlist from registry.

### 7.2 Project Settings Modal (`ProjectSettingsModal.tsx`)
Organized into 4 tabs:
1. **General Specs**: Project name, target duration, framerate (24/30/60 FPS), aspect ratio (`9:16`, `16:9`, `1:1`, `2.39:1`).
2. **Typography**: Display font (`Inter`, `Geist`, `System Sans`) and screenplay monospace font (`Courier Prime`, `JetBrains Mono`).
3. **Visual Theme**: Embedded `ThemeDropdownMenu` with live canvas preview.
4. **Taste & Style DNA**:
   - Base presets: *Liquid Glass, Editorial Grain & Paper, Pop Bold Vibrant*.
   - Accent color picker & cut pacing slider.
   - Negative guard constraints.
   - Live editable `STYLE.md` director guideline document.

### 7.3 Theme Engine (`ThemeDropdownMenu.tsx`)
Integrated into both the Project Hub header and Project Settings modal:
- **Dark Themes**:
  - `studio-obsidian`: Pure black/zinc with high-contrast borders.
  - `film-lab-mono`: Analog monochrome film grading.
  - `midnight-navy`: Deep slate navy with cyan accents.
  - `cinema-tungsten`: Warm dark charcoal with amber golden accents.
- **Light Themes**:
  - `paper-ink`: Warm ivory/cream with crisp dark ink typography.
  - `studio-daylight`: Modern architectural neutral gray with vivid accents.
  - `nordic-light`: Minimalist white with subtle slate borders.

### 7.4 Projects Hub (`ProjectHubModal.tsx`)
- Displays real media thumbnails or dynamic DAG blueprint graphs showing aspect ratio badges, duration tags, and colored pipeline stage progress bars.

---

## 8. Integration of the 9 Creative Repositories

| Repository | Creative Capability | DAG Stage | Implementation Hook |
|---|---|:---:|---|
| **`alchaincyf/huashu-motion`** | Remotion kinetic typography & spring text motion | `vfx` | Spring physics directives injected into overlay generator |
| **`rossark0/rossark-motion-skill`** | 60fps natural camera weight flow & breathing loops | `shot`, `footage` | Inertia and weight-shifting directives injected into camera prompts |
| **`talsiach/take-one`** | Multi-take director, actor seed pinning, coverage matrix | `footage` | `TakeFloatingHud`: Seed `#8492019` & coverage angles (Master, OTS, Close-Up) |
| **`NiazMorshed2007/reanimate`** | SVG path morphing & micro-motion reverse-engineering | `vfx` | Vector path transition rules in motion graphics pass |
| **`shreyaskarnik/argo`** | Automated demo orchestration & UI overlays | `vfx`, `assembly` | Lower-thirds, badge callouts, and cursor overlay timing |
| **`vincentsch/explainroo`** | Technical explainer director, Whisper word timing sync | `script` | Word-level subtitle sync and speech pacing controls |
| **`win4r/video-director`** | Anamorphic optics, volumetric lighting, spatial blocking | `shot` | `ShotFloatingHud`: 35mm lens, f/1.8 aperture, lighting prompts |
| **`Leonxlnx/earshot`** | Procedural acoustic scene analysis & cut-synced foley | `script` | `ScriptFloatingHud`: `POST /api/skills/earshot/audio-cues` |
| **`Leonxlnx/cook`** | Autonomous Cook loop, tempo-matched cut recipes | `assembly` | `CompositionFloatingHud`: `POST /api/skills/cook/montage-recipe` |

### 8.1 Creative Suite Backend Endpoints
- `GET /api/skills/creative-suite`: Returns catalog of all 9 creative skills with metadata.
- `POST /api/skills/enrich-prompt`: Merges stage prompt with active creative skill directives.
- `POST /api/skills/earshot/audio-cues`: Evaluates scene description and returns ambient bed and foley hitpoints.
- `POST /api/skills/cook/montage-recipe`: Evaluates shot list and BPM tempo to generate cut instructions and eyeline vectors.

---

## 9. Unified Action Registry & MCP / AI Agent Parity

### 9.1 `StudioActionRegistry`
Every action in Spatial Studio V2 is registered in a central registry:
```ts
interface StudioAction {
  id: string; // e.g. 'node.create', 'node.resize', 'scene.add', 'voice.synthesize', 'foley.generate'
  title: string;
  description: string;
  category: 'canvas' | 'nodes' | 'timeline' | 'project' | 'audio' | 'export';
  shortcut?: string;
  parametersSchema?: Record<string, any>;
  execute: (context: ActionContext, params?: any) => Promise<any>;
}
```

### 9.2 CMD+K Command Palette
Accessible via `Cmd+K` anywhere in the app, providing fuzzy search and instant execution of all registered actions.

### 9.3 MCP Tool Mapping
When connected to Antigravity AI agents or an MCP server, tools map 1:1 to `StudioActionRegistry.execute(id, params)`, enabling autonomous agents to create nodes, adjust optical parameters, trigger voiceover synthesis, and export timelines.

---

## 10. Verification & Quality Assurance Protocol

### 10.1 Test Coverage
- **Backend Unit Tests**: 29/29 Vitest tests passing in `server/test/skills/creativeSuite.test.ts`, `server/test/services/projectService.test.ts`, and `server/test/services/voiceService.test.ts`.
- **TypeScript Compilation**: Zero compilation errors across both `server` and `client` workspaces (`tsc --noEmit`).

### 10.2 Automated Browser Verification Suite (`scripts/verify-v2-polish.ts`)
Comprehensive 11-step Playwright test executing in headless Chromium:
1. Projects Hub visual blueprint cards & theme dropdown.
2. Spawning full 5-stage pipeline chain with auto-alignment.
3. Hover quick-add (`+`) badge on node right handles.
4. Tool modes (Pointer `V` vs Marquee `S` vs Hand Pan `H`) & MiniMap preview.
5. Project Name header dropdown menu (inline rename, duplicate, recents).
6. Project Settings modal 4th tab: "Taste & Style DNA".
7. Theme dropdown switching to Light Theme ("Paper & Ink").
8. Shot HUD with creative suite skills pills (`[🎬 Video Director]`, `[🎯 Take-One]`).
9. Script HUD with Earshot Foley Engine procedural audio cue generation.
10. Video Take Review HUD with Take-One consistency seed & coverage angle matrix.
11. Composition HUD with Cook Montage Loop rhythm cuts & BPM pacing.
