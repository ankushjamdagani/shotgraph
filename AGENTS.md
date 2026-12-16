# Agent notes

## three.js

Project skills `threejs-*` (from CloudAI-X/threejs-skills, installed via `npx skills add cloudai-x/threejs-skills`) target three r186. Facts they cannot know about this repo:

- Client uses `three@^0.187.0` with `WebGLRenderer`, vanilla three (no React Three Fiber). Do not add R3F/drei.
- Previs code: `client/src/utils/three/*` and `client/src/components/canvas/graph/PrevisViewport3D.tsx`. Layout contract: `server/src/services/previsLayout.ts` (`previsLayoutSchema`).
- Rendering must be a pure function of time `t` (seconds). No wall-clock state (`Date.now`, `Timer` deltas, `mixer.update(dt)`) driving what is drawn; use `mixer.setTime(t)` and sample motion from `t`. Exports and motion captures render frame-by-frame.
- Motion compositions are captured in headless Playwright Chromium (`server/src/services/motionRuntime.ts`), where WebGL is usually software-rendered. Stay on WebGL; no WebGPU/TSL for now.
- Dispose geometries, materials, textures and renderers you create. Share unit geometries rather than allocating per mesh.

## Delegating to agy and Codex

Target design: `docs/flow-redesign.md`. Build it phase by phase; commit when a phase is verified.

**agy** (`agy -p`) implements; Claude writes the spec and verifies; Codex reviews.

- Headless print mode denies every shell command not on an allow-list. Run it with the repo's list:
  `agy -p "$(cat spec.md)" --mode accept-edits --settings scripts/agy-settings.json`
- Allow rules are command **prefixes** without wildcards: `command(grep)`, `command(sed -n)`. `command(grep *)` matches nothing.
- Tell agy to run one simple command per call (no pipes, `&&` or `;`) and to prefer its file tools. Do `rm` of whole directories yourself before handing off; then tell agy which paths are already gone.
- If agy needs a file's contents (defaults, constants), give them in the spec or delete the file only after agy runs. Otherwise it guesses.
- `npm --workspace=server test` is not matched by `command(npm --workspace=server run)`; both forms are on the list now. When adding a script, add every spelling agy may use.
- The allow list also covers `npm --workspace=client run …`, `npm --workspace=server run …` and `npx vitest run …`; name these in specs so agy can run one workspace or one test file.
- Never ask agy to run a command outside `scripts/agy-settings.json`; add a narrow prefix there first (e.g. `command(node client/scripts/check-contrast.mjs)`).
- agy cannot `rm`. Tell it to list files to delete in its report instead (you delete them after). A denied command **ends its print turn** mid-task; resume the same conversation with `agy -c -p "<what was denied; continue>" ... --log-file <scratch>/agy.jsonl`.
- Run agy as a background command and wait for its completion notice. Do not poll with `pgrep -f "agy ..."`: the pattern matches the polling shell's own command line, so the loop never ends.
- agy can stop with `RESOURCE_EXHAUSTED (code 429): Individual quota reached ... Resets in <time>` (result `status: ERROR`, empty response). Its edits so far stay in the tree; after the reset, resume the same conversation with `agy -c -p "Quota stopped you mid-task. Continue the spec; finish and report."`.
- agy exits 0 even when every tool call was denied. Check `git status` and the log for `auto-denied` before trusting its report.
- Run `npm run check`, `npm run lint` and `npm test` on a clean tree first, so pre-existing failures are known.

**Codex** reviews read-only:
  `codex exec -s read-only "<review instructions; run git diff yourself>"`
  `codex review --uncommitted` takes no custom prompt; combining them errors out.
  Run it with `</dev/null`: in a background shell `codex exec` otherwise waits forever on "Reading additional input from stdin".

**Browser checks** (restart `verify-client` after any `client/tailwind.config.js` change: the running Vite server keeps the old config and new colour classes silently don't exist): run this session's own servers (`.claude/launch.json` `verify-server` / `verify-client`). Projects are throwaway; any project may be opened, edited or deleted. The server registry resolves a project by id, so a copied folder with the same id opens the original path.

`verify-server` does not reload: restart it after any `server/src` change, or new routes 404.

**Panel drafts autosave**: the project editor saves any `useHudDraft` that reports dirty. A panel that seeds its form from defaults differing from what the server stores (e.g. a record the server creates on first use) reads as dirty after the next project update and silently overwrites the server's values. Seed from the same shared function the server uses (`seedPrevisShot`), and in e2e wait a few seconds after a save before asserting stored values.

**E2E**: Playwright starts its own servers (3131/3100), so run one e2e command at a time and don't edit files during a run (the Vite dev server picks up edits). Run the specs a phase touches. Some failures predate the redesign (listed in `docs/flow-redesign.md`); to check whether a failure is new, run it at the base commit in a throwaway worktree: `git worktree add --detach <scratch>/base HEAD`, symlink `node_modules`, `client/node_modules` and `server/node_modules`, run, then `git worktree remove --force`.

@RTK.md
