# Shotgraph

A local-first node-graph studio for AI-assisted video: sharpen an idea into a story and script, branch scenes, storyboard and rehearse them in Three.js previs, generate or import takes, assemble a cut, and hand it off to DaVinci Resolve or Blender.

## Run locally

Use Node.js 22.13+ on the 22.x line or Node.js 24+.

```sh
npm install
npm run dev
```

Open [the studio](http://127.0.0.1:3000). FFmpeg and FFprobe must be on PATH for media import, voice normalization, and export preflight. Finder Trash currently requires macOS. Failed Trash operations preserve files.

Create a project from the brief with the guided flow (Brief → Sharpen → Idea → Mood → Story → Look → Review) or start blank. In the studio, Idea → Story → Script → Scene builds the creative chain. A Scene can add a Storyboard, Voice and Sound; a Storyboard feeds a Previs, and the Previs's approved rehearsal is the input a Shot needs. A Shot holds generated or imported video takes and Motion Takes. Import video into a take, or select a take node and import a replacement. The source is retained in `raw_footage`; processed copies live in `assets`.

Speech generation uses dedicated Voice controllers (`gen.voice`) and immutable Voice takes (`source.voice`). Providers are Google Gemini Speech (`GEMINI_API_KEY`), ElevenLabs (`ELEVENLABS_API_KEY`) and local Kokoro; see [the voice generation guide](docs/voice-generation.md). The timeline plays attached video and dialogue. Narrow screens show a cut review layout; graph editing is intended for desktop.

The language engines are Antigravity (`agy` on PATH, override with `AGY_BIN_PATH`), Codex (`codex` on PATH), Claude (`claude` on PATH), and local Ollama. Choose defaults per output (Text, Image, Video) in **AI Providers**. Install/authenticate the engine you select. Unavailable engines and malformed responses produce errors; the app does not substitute generated-looking sample output. You can create a blank project without a language model.

Export from the header **Export** button (⌘E): pick the cut version and a format. **Video file** renders MP4 (H.264) or MOV (ProRes 422 HQ). **DaVinci Resolve** writes `timeline.fcpxml` (FCPXML v1.10), a primary-video `timeline.edl`, `timeline.json`, copied media, `manifest.json`, `STYLE_GUIDE.md` and `IMPORT.txt` in a unique directory under `exports` (`subtitles.srt` only when transcript text is present). **Source package** copies media and code sources with the timeline manifest. With **Allow stand-in pictures** on, shots without a real take export their previs, sketch or a slate for review; a master (switch off) needs a real take for every shot. Past exports are listed with an out-of-date flag and Reveal in Finder. In DaVinci Resolve, import the timeline and, if clips appear offline, import the bundled audio and video files directly into the same Media Pool.

Every generation is recorded in a per-project ledger. The Generations gallery lists outputs with ratings and provenance, any output can be exported as a redacted debug bundle, and node HUDs link to its trace. Traces are stored locally and exported to self-hosted Langfuse when configured; client errors go to self-hosted GlitchTip. The status bar shows project size and a System status chip. See [observability](docs/observability.md).

## Validation

```sh
npm run check
npm run lint
npm run analyze:unused
npm test
npm run test:e2e -- e2e/<name>.spec.ts   # the specs your change touches
npm run test:e2e:full                    # all of them, before merging to main
npm run build
```

ESLint reports existing effect dependency findings as warnings. Knip reports unused code candidates for review, including exports that may only need to become private.

Server tests use disposable registries. Browser tests start separate servers on ports 3100/3131 and create disposable projects under `.tmp-e2e`, rather than reusing your recent projects. They require Chromium installed for Playwright and FFmpeg/FFprobe for the real media fixture.

## Local API

The frontend proxies `/api` and `/ws` to the backend. `PORT`, `STUDIO_CLIENT_PORT`, `STUDIO_API_URL`, and `STUDIO_HOME` configure local instances.

Access is limited to this machine by default:

- The backend binds to `127.0.0.1` and answers only loopback clients whose `Host` header names a loopback host (`localhost`, `127.0.0.1`, `[::1]`). The Host check keeps DNS-rebinding pages out.
- Every route except `/api/session` and `/api/health` needs the per-server session token, which changes on every restart. `/api/session` returns it and sets an HttpOnly `SameSite=Strict` cookie (`studio_session_<port>`). Reads accept the `x-studio-token` header or that cookie, so `<img>`, `<video>` and `<audio>` tags load project media. Writes accept only the header. The WebSocket gateway takes the token as a query parameter. The timeline preview runs in a sandboxed iframe that carries no cookie, so its media URLs carry a read-only per-project key (`GET /api/projects/:id/media-key`) that works only on that project's media routes.
- Browser callers must use an allowed origin. `STUDIO_ORIGINS` is a comma-separated list of exact origins; the defaults permit the development app on port 3000 and the backend on 3030.

To reach the studio from other machines, opt in with `HOST=0.0.0.0` (or a specific interface address). This turns off the loopback and Host checks, and any machine that can reach that address can open a session and read or change your projects, including prompts and traces. Use it only on a network you trust. A Vercel deployment (`VERCEL` set) runs in this remote mode.

### On your phone

Turning the phone to move the camera needs a secure (`https`) address, and iPhones give the motion sensors to no other page. With [Tailscale](https://tailscale.com) on the computer and the phone, the studio gets one that only your own devices can open:

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:3000
STUDIO_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,https://<computer>.<tailnet>.ts.net:8443 npm run dev
```

Then open that last address on the phone. The hosts named in `STUDIO_ORIGINS` are the only extra ones the page answers to, and the backend stays on `127.0.0.1`. Every device of your tailnet can then read and change your projects. `tailscale serve --https=8443 off` ends it. Without a secure address the camera is recorded with your fingers instead.

Project reads never create projects. Explicit creation refuses an existing project folder. Saves retain `.studio/project.json.bak`, use atomic replacement, and reject stale revisions. Automatic edits and explicit saves also record project snapshots in `.studio/history`; open the History popover from the footer to browse saved states. Save as in the project dropdown copies the project and managed media to a new folder. Click a history entry to move the saved project to that point; newer entries stay selectable, and the Current marker survives reloads. Each move saves current edits first and retains later history. Active generation must finish before moving between saved states. The row menu can also open a state as an independent project. Snapshots contain project state rather than media copies, so keep normal backups of the project and source media.

## UI design system

The evolving Radix UI + Tailwind component library lives in `client/src/components/ui`. Read [the UI conventions](client/AGENTS.md) and [design system](client/DESIGN.md) before frontend changes.

```sh
npm run storybook          # http://127.0.0.1:6006
npm run build-storybook    # static catalogue in client/storybook-static
```

Storybook includes a theme toolbar, component states, accessibility checks and interaction examples. Projects and New Project are the reviewed baseline; other screens move onto the system as they are reviewed.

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
| `endReference` | For video, optional: the image input that takes the approved end keyframe |
| `motionReference` | For video, optional: the video input that takes the shot's move clip with stand-ins |
| `cleanMotionReference` | For video, optional: the video input that takes the move clip without people |
| `seed` | An optional seed node ID and input name in the same object format |
| `outputNodeId` | The output node that saves the generated image or video |

Choose a workflow and generate, then save the result as a variant. For image-to-video, choose an image already attached to an Asset node. Use **Generate new variant** to deliberately bypass reuse. A submitted job can be resumed by reopening the same node. If submission status is unknown, check ComfyUI before starting another job.


The project timeline assembles the active Script automatically; each Script keeps its own cut versions. A Shot can hold code takes (editable Remotion or web/Three.js source), which play natively in the timeline. See [the editor model](docs/assembly-workspace.md).
