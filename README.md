# Shotgraph

A local node-graph studio for developing briefs, branching production ideas, importing takes, reviewing an active cut, and preparing a DaVinci handoff.

## Run locally

Use Node.js 22.13+ on the 22.x line or Node.js 24+.

```sh
npm install
npm run dev
```

Open [the studio](http://127.0.0.1:3000). FFmpeg and FFprobe must be on PATH for media import, voice normalization, and export preflight. Finder Trash currently requires macOS. Failed Trash operations preserve files.

Create a project from the brief, optionally use guided story generation, and add the first scene in the studio. Import video into the active take, or select a take node and import a replacement. The source is retained in `raw_footage`; processed copies live in `assets`. Speech generation uses dedicated Voice controllers (`gen.voice`) and immutable Voice takes (`source.voice`) powered by Google Gemini Speech (configure `GEMINI_API_KEY` on the server; see [the voice generation guide](docs/voice-generation.md)). The timeline plays attached video and dialogue. Mobile provides a review layout; graph editing is intended for desktop.

The language engines are Antigravity (`agy` on PATH, override with `AGY_BIN_PATH`), Claude (`claude` on PATH), and local Ollama. Install/authenticate the engine you select. Unavailable engines and malformed responses produce errors; the app does not substitute generated-looking sample output. You can create a blank project without a language model.

Export requires real footage for each scene. It produces FCPXML, a primary-video EDL, copied media, a manifest, and a style guide in a unique directory under `exports`. SRT is included only when transcript text is present. Keep the timeline beside its media folders. In DaVinci Resolve, import the timeline and, if clips appear offline, import the bundled audio and video files directly into the same Media Pool. The local Resolve 21 test linked the clips after direct media import. Blender execution still needs manual verification.

## Validation

```sh
npm run check
npm run lint
npm run analyze:unused
npm test
npm run test:e2e
npm run build
```

ESLint reports existing effect dependency findings as warnings. Knip reports unused code candidates for review, including exports that may only need to become private.

Server tests use disposable registries. Browser tests start separate servers on ports 3100/3131 and create disposable projects under `.tmp-e2e`, rather than reusing your recent projects. They require Chromium installed for Playwright and FFmpeg/FFprobe for the real media fixture.

## Local API

The frontend proxies `/api` and `/ws` to the backend. Mutations require the per-server `x-studio-token` returned by `/api/session`; browser callers must also use an allowed origin. `STUDIO_ORIGINS` is a comma-separated allowlist. The defaults permit the local development app on port 3000 and the backend on 3030. `PORT`, `STUDIO_CLIENT_PORT`, `STUDIO_API_URL`, and `STUDIO_HOME` configure local instances.

Project reads never create projects. Explicit creation refuses an existing project folder. Saves retain `.studio/project.json.bak`, use atomic replacement, and reject stale revisions. Automatic edits and explicit saves also record project snapshots in `.studio/history`; open the History popover from the footer to browse saved states. Save as in the project dropdown copies the project and managed media to a new folder. Click a history entry to move the saved project to that point; newer entries stay selectable, and the Current marker survives reloads. Each move saves current edits first and retains later history. Active generation must finish before moving between saved states. The row menu can also open a state as an independent project. Snapshots contain project state rather than media copies, so keep normal backups of the project and source media.

See [the audit](audits/2026-11-16/AUDIT.md) and [implementation evidence](audits/2026-11-16/IMPLEMENTATION.md).

## UI design system

The evolving Radix UI + Tailwind component library lives in `client/src/components/ui`. Read [the UI conventions](client/AGENTS.md) and [design system](client/DESIGN.md) before frontend changes.

```sh
npm run storybook          # http://127.0.0.1:6006
npm run build-storybook    # static catalogue in client/storybook-static
```

Storybook includes a theme toolbar, component states, accessibility checks and interaction examples. Projects is the first migrated screen; other screens move onto the system as they are reviewed.

### Local generation

See the [local generation guide](docs/local-generation.md) for Ollama, Bonsai, FLUX.2 Klein, Kokoro, Foley, and the music library.

### ComfyUI image and video workflows

Open **AI Providers** from Projects, the studio header, or a Shot or Asset node. Connect an existing loopback server, or use **Set up for me** on Apple Silicon to download and start a Shotgraph-managed ComfyUI runtime. Managed setup requires Git and uv on PATH, and uses loopback port 8190. Set `STUDIO_COMFYUI_URL` on the Shotgraph server to manage the address through the environment. Install the models and custom nodes required by your workflows in ComfyUI, then export each graph in API format.

Managed runtime follow-up: verify that stopping the Shotgraph server with SIGTERM also stops ComfyUI and frees port 8190 for the next launch.

On an Asset or Shot node, open **Generate with ComfyUI** and import a JSON file with these fields:

| Field | Value |
| --- | --- |
| `name` | A label for the workflow picker |
| `kind` | `image` for Asset nodes or `video` for Shot nodes |
| `workflow` | The exported ComfyUI API graph object |
| `prompt` | An object with `nodeId` and `input` identifying the prompt field |
| `reference` | For video, the image-loading node ID and input name in the same object format |
| `seed` | An optional seed node ID and input name in the same object format |
| `outputNodeId` | The output node that saves the generated image or video |

Choose a workflow and generate, then save the result as a variant. For image-to-video, choose an image already attached to an Asset node. Use **Generate new variant** to deliberately bypass reuse. A submitted job can be resumed by reopening the same node. If submission status is unknown, check ComfyUI before starting another job.


Video nodes assemble clips, titles and audio independently of Scripts. Add a Motion Take from a Shot to generate or import editable Remotion or web/Three.js source. Connect selected Motion Takes to an independent Motion node to order, trim, inspect and render the whole composition. Video timelines consume rendered Takes and Motion outputs directly. See [the editor model](docs/assembly-workspace.md).
