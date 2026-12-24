Work ONLY inside experiments/previs-places/. Do not touch client/, server/, e2e/, or any config. Another process is using those. Do not install packages: use three, playwright and esbuild already in the root node_modules. ffmpeg is on PATH.
Do NOT edit shot.js or brief.md. Another agent is writing kit.js and describe.js in the same folder at the same time: do not create or edit those. Read shot.js first.

Write experiments/previs-places/capture.mjs (Node ESM) and experiments/previs-places/page.js (browser module).

## CLI
node experiments/previs-places/capture.mjs --world <file> --out <dir> [--stills] [--clip] [--check] [--fast]
node experiments/previs-places/capture.mjs --previs <layout.json> --detail <blocking|staging|look> --out <dir> [same flags]
With no mode flag do --stills. Keep it fast: launch one browser, one page, build the world once. --stills should take a few seconds.
--world ending .js = a free-code world. --world ending .json = a scene description, built by describe.js.

## Isolation (generated code is untrusted)
- Playwright chromium, headless, chromiumSandbox: true, args ['--use-angle=metal','--ignore-gpu-blocklist','--enable-gpu'] on darwin. Log WEBGL_debug_renderer_info renderer into the report.
- No HTTP server. context.route('**/*') answers ONLY from an explicit map under http://world.test/ (page html, page.js, shot.js, kit.js, describe.js, the world file, /three/ -> node_modules/three/build/ and /addons/ -> node_modules/three/examples/jsm/, resolved and checked to stay inside those folders). Abort every other request and record it as an error. serviceWorkers: 'block'.
- Import map: "three" -> /three/three.module.js, "three/addons/" -> /addons/, "kit" -> /kit.js.
- Before running, reject a .js world over 1 MB, or whose import specifiers are not 'three', 'three/addons/...' or 'kit'. Reject dynamic import(), fetch, XMLHttpRequest, WebSocket, Worker, eval, new Function, Date.now, performance.now and Math.random with a clear message naming the line. (The network block is the real protection; this is for early clear errors.)
- 120 s overall timeout, then kill the browser. Always close the browser.

## World contract
A .js world exports: export function build({ THREE, kit, seed }) returning a THREE.Group (or a Promise of one). It contains geometry AND its own light fixtures (emissive surfaces and Point/Spot/RectArea lights). It sets no camera, sky or renderer state.
A .json world: page.js calls `describe(json, { THREE, kit, seed })` imported from /describe.js, same return value.

## page.js owns everything shared, so both kinds are lit and shot identically
- WebGLRenderer antialias, preserveDrawingBuffer, 1280x720, pixel ratio 1, SRGB output, AgXToneMapping, exposure 1.15, PCFShadowMap enabled.
- Dusk sky: large inverted sphere, vertex-colour or small canvas gradient: zenith #26344f, mid #56617a, horizon #b0846f, below horizon #2b2d33. fog: false, toneMapped true. Build scene.environment from that same sky with PMREMGenerator, environmentIntensity 0.55.
- HemisphereLight(0x7f8fb5, 0x2a2622, 0.55). One DirectionalLight 0x9fb0d8 intensity 0.35 from (-20, 30, 15) with a 2048 shadow map covering x -30..45, z -30..25, normalBias 0.03.
- Fog(0x6d6a74, 60, 220).
- Call RectAreaLightUniformsLib.init() so RectAreaLight works.
- Traverse the world: meshes that are opaque cast and receive shadows unless userData.noShadow. At most 4 extra shadow-casting lights: turn castShadow off beyond that and note it in the report.
- window.renderTrack(t) and window.renderScout(name): set camera from shot.js, near 0.05, far 400, render. Pure functions of their arguments.
- If the world has update(t) in root.userData.update, call it with t before rendering.
- With --previs: capture.mjs bundles (esbuild, in memory, browser esm, write nothing to client/) an entry that re-exports setupPrevisScene, configurePrevisRenderer, applyRehearsalBlocking, updatePrevisSubjectMarkers from client/src/utils/three/cameraSpline.ts. page.js then uses those for scene, light and renderer INSTEAD of the shared sky/lights above, because it must show today's product honestly. Hide floating subject label markers. Same cameras.

## Outputs in --out
- stills: scout-<name>.png for all SCOUTS, track-<seconds with 2 decimals>.png for TRACK_TIMES, and sheet.jpg (all 11 images, 3 columns, 640 px wide each, made with ffmpeg; no drawtext filter available).
- clip: all 192 frames as jpeg quality 0.92 piped to ffmpeg -> track.mp4 (h264, yuv420p, crf 16, 24 fps). Count the frames, fail if not 192.
- check: render t=[0, 3.375, 7.5] in order, then again in reverse order after rendering other times; compare decoded pixels (canvas readPixels hashes) and report identical or the largest channel difference.
- report.json: { world, ok, errors[] (console errors, page errors, shader errors, blocked requests), renderer, triangles, drawCalls (from renderer.info at t=0), textures, geometries, objects, lights, ids[] (every object's userData.id or non-empty name, unique), missingIds[] (required list below not present), duplicateIds[], boundsBelowGround[] (ids whose box min.y < -0.3), buildMs, frameMs (average over 30 track frames, using readPixels to force finish), check }.
  Required ids: shop shop.door shop.shelves shop.sign shop.freezer canopy canopy.lights column.1 column.2 column.3 column.4 pump.near pump.far.1 pump.far.2 street cinema block cars surroundings
- If the world throws, still write report.json with ok:false, message and stack, print it, exit 1.
Print a short summary to stdout, not the whole report.

## Prove it works
Write experiments/previs-places/worlds/smoke/world.js: ground plane, a few boxes at the pump.near and shop positions with userData.id, one point light, no kit import. If kit.js does not exist yet, serve an empty module for it. Run:
  node experiments/previs-places/capture.mjs --world experiments/previs-places/worlds/smoke/world.js --out experiments/previs-places/worlds/smoke/out --stills --clip --check
You may run only that script via `node experiments/previs-places/capture.mjs ...`, one simple command per call, no pipes or &&. You cannot rm. Fix until it passes, then report the printed summary, and anything you did not do.
