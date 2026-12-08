# Action previs run log (2026-12-07)

Raw notes while running a Fast & Furious-style action sequence from idea to previs in the app (localhost:3000, server :3030).

- Projects page: thumbnail request for project k83h-uCx returns 500 (missing motion mp4) instead of 404/placeholder.
- Sharpen step: each follow-up question is generated serially after the previous answer (~15-30 s each, 4 questions ≈ 1.5-2 min of waiting). Question quality is good and action-aware.
- Dev: editing `server/src/domain/*` (imported by the client) triggers a full Vite reload, killing in-flight wizard LLM calls. The draft survives, but the running generation is lost.
- agy headless: `--dangerously-skip-permissions` is blocked here; `--mode accept-edits --settings '{"permissions":{"allow":["command(npx vitest)", ...]}}'` with prefix rules works. Pipes are not covered by rules.
- Storyboard → previs camera: `storyboardRehearsalCamera` mapped any movement outside 10 names to `static`. "Whip Pan", "Crash Zoom", "FPV drone dive", "Car mount" all became a static camera.
- Previs layout bounds: positions ±100 m, sizes ≤100 m. A car at 200 km/h covers ~220 m in 4 s, so chases cannot be blocked at real speed.
- Previs layout kinds: no road/bridge/barrier. Highways become arbitrary "wall"/"prop" boxes.
- Previs camera: always level (lookAt with Y up) → no dutch angles; no mounted rigs (bumper, hood, under-car, door); no shake; framing always distance-to-fill, so "crazy angles" are impossible.
- After any server restart the client gets "Studio session expired. Reload and try again." on the next AI call; the client does not refresh its session token itself, so the user has to reload by hand (the wizard draft survives).
- Mood step: AI pick "Pure Nitrous Overdrive" fits, but the mood cards' thumbnails are the same generic mountain/forest stock images for every genre.
- Story core step defaults Production Scale to "Contained (1 location, 1–2 characters)" even for a multi-vehicle highway chase.
- Wizard: aspect ratio defaults to 9:16 (Reels) and its picker sits below the fold of the final Review step, so a cinematic chase silently becomes vertical. Project aspect and timeline output size are separate settings; changing output to 1280×720 left the project at 9:16.
- Script: drafted 3 equal 10 s scenes; slugline says DAY although the chosen look is a night highway. "Add scene" creates one empty scene node per click, and scene staging (environment, blocking) is not run automatically, so the storyboard planner gets no spatial layout.
- Storyboard: the planner always returns `targetPanels` (default 4) panels, even when the direction asks for 6-8. After the prompt change, panels use action vocabulary (drone dive, bumper cam, dutch interior, side-door mount).
- Timeline auto-runs "prepare preview" (an FFmpeg job) every time storyboard panels change, even with 0 media attached.
- Storyboard frame generation (Generate Frame) worked through a ready provider (gemini/antigravity) in about 60 s.
- **Bug (fixed):** a background frame render saves the project and bumps its revision. The open Previs HUD ignores `project:updated` while it has unsaved edits, so "Save shot blocking" returned 409 and discarded about 50 s of LLM blocking. Saves now send the base layout; the server accepts them when that node's blocking is unchanged.
- Previs layout suggestion: about 50 s per panel, run serially per panel; there is no batch "suggest all panels".
- Many node icon buttons have no aria-label (title only).
- Creating previs nodes for several panels in parallel (API calls at the same time) collided on the project revision: one node was created, the others were silently missing. A staggered rerun worked. (Later finding: this was my test script bypassing the client's write queue. In the app, writes from one tab are already queued, and the server serializes saves with a revision check, so there is no lost update. Two tabs still get a 409 on purpose.)
- Previs LLM placed the highway long along X while vehicles drive along +Z, so lane dashes would cross traffic. It also adds its own "lane dash" prop boxes on top of the road.
- Interior mount rendered solid green: the camera sat inside the rig car's proxy. A dash-cam aimed at the driver needs its own framing.
- A storyboard added under a second scene is placed on top of the first storyboard node on the canvas (overlapping cards).
- "Add scene" on the script card is easy to lose off-canvas; reaching a node needs Find node.
- Second pass, scene 2 ("bridge collapse"): storyboard draft took 20 s and returned 6 panels (1.4-2 s each) using drone dive, crash zoom, under-car chase, dutch interior, whip pan and hood rig. "Previs all panels" created and blocked all 6 in about 2 minutes. By hand that is 6 node creations, 6 HUD visits and about 50 s of model time per panel, one after another.
- The previs-layout request carried the whole-project revision header, so any background write (a frame render) made a read-only layout suggestion fail with 409.
- Third pass, storyboard frames: starting all 6 frame renders at once made the antigravity image CLI fail 3 of them with capacity errors. Two at a time got 5 of 6. The last one then hit an exhausted quota (resets in about 4 h), and Gemini's image quota was also used up, so nothing could render it.
- Image errors stored the first 180 characters of the CLI output, which is preamble ("I am generating…"), so the real cause (capacity, quota) was cut off.
- After any frame job bumped the revision, the next frame start got a 409. The client's save queue then went into "conflict" and silently blocked every later write until reload, because frame starts counted as authoring writes.
- An unused server endpoint `storyboard-frames/batch` already exists; the HUD never calls it.
- New scenes are placed at the nearest free slot, which put scene 3 above scene 1 on the canvas.
- Fourth pass, ChatGPT image fallback: the app had no OpenAI provider. Codex CLI (signed in with ChatGPT) can generate images: 1664×936 PNG in about 45 s.
- Every CLI runner left the child's stdin open. `codex exec` waits for stdin EOF when stdin is a pipe, so any Codex call from the server (including the existing Codex text engine) hung until timeout.
- Fetching the project during a save can return an empty body (a JSON parse error on the client).
- Server edits restart `tsx watch`, which kills in-flight generation requests (500 "Request failed").
- Side-mount shot (panel 4) is sometimes blocked for a few frames when the tuner passes between the camera and the truck. There is no occlusion check for mounted rigs.

## Changes made this session
1. Action camera moves: whip_pan, crash_zoom, drone_dive, chase, plus a synonym parser (no more silent static camera).
2. Camera rigs: `mount` (front/rear bumper, hood, roof, side, wheel, under, interior), `roll` (dutch angle), `shake`; all deterministic and inferred from storyboard notes.
3. Previs world raised to ±600 m. New kinds: road (instanced lane dashes), bridge, barrier (done by agy). Floor and grid grow to the vehicles' travel; camera far plane is 2000 m.
4. Storyboard and previs prompts now teach action coverage and real vehicle speeds.
5. The client retries once with a fresh session token after a server restart.
6. Blocking saves no longer conflict with unrelated background writes.
7. Roads given long along X are rotated so lanes run the way traffic drives; the prompt tells the LLM not to add lane-dash props.
8. Interior/under rigs hide the rig vehicle's proxy; an interior rig aimed at an actor becomes a dash cam 0.75 m in front of their face.
9. Storyboard panel count follows the direction ("6-8 panels" → 7) or the pace (action ≈ 1 panel per 1.6 s, clamped 3-12); `targetPanels` is only sent for gap/refine.
10. Timeline skips the auto "prepare preview" job while no shot has media.
11. "Previs all panels" in the storyboard HUD: creates the missing Previs nodes one at a time (no revision collisions), asks for layouts 3 at a time and saves each one as it arrives. Panels that already have blocking are skipped. (`client/src/services/previsAllPanels.ts`)
12. previs-layout is exempt from the project revision check, since it only reads the project.
13. Wizard (done by agy): aspect defaults to 16:9 and is inferred from the idea text (reels/tiktok/shorts/instagram/vertical → 9:16; film/movie/cinematic/trailer/scene → 16:9) unless the user picked one. Aspect, duration and fps sit at the top of the Review step.
14. "Frames for N" in the storyboard HUD: renders every panel with a missing or outdated frame, two at a time, retrying a failed panel once.
15. Frame starts no longer use the project revision check or the authoring write queue (they only read the project; each job carries a panel snapshot).
16. Image CLI errors keep the tail of the output; an exhausted quota now reads "This image model's quota is used up (resets in …). Choose another frame model and try again."
17. Car rigs aimed at another subject check for occlusion at 11 points across the shot and switch to the other side, a raised arm or a lateral shift when something blocks the view (a side rig on the far side of its own car now moves to the near side).
18. Node placement (done by agy, tuned by me) uses real card heights (storyboard 440, previs and shot 360, others 310) with a 32 px gap, reserves a new storyboard's full height, and prefers slots below so scenes stack in script order.
19. The Previs batch button shows how many panels still need blocking, or "Previs ready".
20. ChatGPT image provider ("ChatGPT (Codex CLI)", id `chatgpt`), using Codex's built-in image generation with the panel's reference images.
21. Frame jobs fall back through other ready providers (ChatGPT → Gemini → Antigravity) when one is out of quota. Verified: an antigravity request for panel 5 hit the quota and was rendered by ChatGPT.
22. `executeProcess` closes the child's stdin, which fixes Codex hangs.
23. "Add all scenes" on the script card's add menu creates a Scene and a Storyboard for every unmapped script scene, one after another (done by agy).
24. Drafting storyboard panels for an unstaged scene first runs scene staging and saves it on the Scene, so the planner gets the layout and screen direction.
25. The `storyboard-frames/batch` endpoint is kept as an API (it has route tests, runs 2 workers and now gets the quota fallback).
26. Wizard (done by agy): sharpen questions come in one model call (mode `questions`, up to 3) and the wizard steps through them locally; synthesis must infer production scale (chase/crew/journey → multi_location, wars/worlds → expansive), with `inferIdeaScale` as fallback.
27. A provider that runs out of quota is skipped until its stated reset (default 15 min), so later frames go straight to the next provider instead of failing first.
28. Scene 3 end to end in the app: auto-staging saved a spatial layout and 180° axis on the Scene, the planner drafted 3 panels, "Frames for 3" rendered all three via the ChatGPT fallback, and "Previs for 3" blocked all three (hood rig, low tracking).
29. Tests: `server/test/domain/previsActionCamera.test.ts` (11 tests), `previsAllPanels.test.ts`, `inferAspectRatio.test.ts`. Plus a rig occlusion test and `directorPlacement.test.ts`. Plus `storyboardQuota.test.ts`, `createAllScenes.test.ts`, `idea.test.ts` and the sharpen skill tests. Server 265 and client 46 tests pass; both typecheck clean.

30. Camera occlusion: a subject inside another object (a glowing core inside a truck) no longer counts its container as an occluder. Applies to the default visibility search, reveal cameras and car rigs, so the camera still dodges real traffic instead of treating every pose as blocked. Test in `previsActionCamera.test.ts`.
31. Genre-aware mood thumbnails (agy for the code): six original genre plates (action chase, sci-fi, intimate drama, comedy, horror, fantasy) generated with ChatGPT via Codex and stored in `client/public/look-previews`. `genrePlate()` picks one from the genre, or from the idea text when no genre is set; each mood keeps its own colour grade on top. Test: `mood-visuals.test.ts`.
32. Wizard: pressing Review Idea while a follow-up question was still loading let that stale request fail later and show "The engine did not return valid JSON" on the Idea step. Synthesis now aborts it.
33. Full wizard run in the app to project creation ("Deadwater Ignition", id yGShOYxK): 3 batched questions answered locally, idea synthesized with scale `multi_location`, mood cards showed the action plate, 16:9 preselected and shown at the top of Review, project saved with aspect 16:9 and the scale on the idea node.
34. Tests now: server 267, client 52; both typecheck clean.

35. (Superseded by 38) Faster frames: a ChatGPT frame took 45 s, of which about 33 s is the image call itself and the rest is the Codex agent reading its skill docs and inspecting the file. The Codex image prompt now skips that, so a frame takes about 35 s (still 16:9). The server now limits renders per image provider (ChatGPT 4, Gemini 3, Antigravity 2) and queues the rest, so "Frames for N" starts 4 at a time instead of 2. Six ChatGPT frames take about two rounds of 35 s instead of three rounds of 45 s. Test: `withProviderSlot` in `storyboardQuota.test.ts`. The prompt change was timed with the CLI directly; a full batch in the app was not re-run, since every panel already has a frame.
36. (Superseded by 39) Look step: the photographic looks now show the genre image with a different colour grade per look; the stylized looks (Crisp Studio Digital, Graphic / Illustrated) keep their own artwork. This also fixes a bug: the picker keyed its grade on a look name that doesn't exist, so the three looks sharing the daylight photo looked identical. The Review step thumbnail uses the same image. Test: `look-picker.test.ts`. Checked in the app with a street-racing idea.
37. Tests now: server 269, client 54; both typecheck clean.

38. Frame accuracy over speed (user priority). Audit of all 12 frames: content follows the prompts (Kael's neon-green tuner, partner's matte-black muscle car, Mara on the hood), but no frame could see any other. The project has no character or vehicle reference images, so faces drifted (Kael in scene 3 looks like a different man), and ChatGPT frames drifted from the monochrome pencil-wash style into full colour. Changes:
    - Continuity references: each frame now gets the nearest earlier frame of the film (the previous scene's last frame for a scene's first panel) and the film's first frame, same style only, after any cast/explicit references. The prompt says to match drawing style, colour treatment, faces, wardrobe and vehicle designs, but to take composition, camera and action only from the prompt. The film's first frame gets none, since it sets the look.
    - These references stay out of the staleness hash, so redrawing one panel never marks its neighbours outdated (a route test caught this cascade).
    - "Frames for N" and the batch endpoint now render one at a time in panel order, so each frame exists before the next one references it.
    - Reverted the Codex prompt shortcut from item 35: skipping the agent's image skill docs could weaken how it uses reference images. Per-provider slots stay, since they only prevent capacity failures.
    - Found and fixed while verifying: panel ids repeat across storyboards (every board has `pnl-1`), so the first version looked up the wrong panel. The lookup now matches board and panel. Test added.
    - Verified by redrawing scene 1 panel 4 (it had no frame) and scene 3's three panels with ChatGPT. Scene 1 panel 4 now matches the Antigravity frames' pencil-wash style and cast, where earlier ChatGPT frames came out in full colour. Scene 3's new frames are more muted and closer to the sketch style, and the tuner and Mara's wardrobe now stay the same across all three panels. They are still more painterly than scenes 1 and 2. Old frames stay as takes.
    - Tests in `storyboardFramePrompt.test.ts`.
39. Look and Mood cards now each have their own image: 64 original stills (ChatGPT via Codex), the same scene per genre rendered in each of the 8 looks, for 7 genres plus a neutral set (`client/public/look-previews/looks/<genre>/<look>.jpg`, 6.5 MB). Mood cards use the still of the closest look. The single genre plates from item 31 were removed. A test checks every still exists. Checked in the app for a street-racing idea.
40. Wizard questions are adaptive again: one question at a time, each requested as soon as an answer is picked, with all earlier answers; changing an earlier answer drops the later questions. The batched "questions" mode was removed from the client, the sharpen skill and the route. Checked in the app: after picking "their undefeated name against the crew that left them for dead", question 2 asked which flaw holds the driver back "while trying to protect their undefeated name against the crew that left them for dead".
41. Scene 2 car mix-up fixed at the source. The script line said Kael rode "beside his partner", so staging put him in the muscle car. Script fixes: scene 1 is NIGHT; b_8 reads "From his neon-green tuner … his partner's matte-black muscle car"; b_12 puts Mara on "the hood of Kael's neon-green tuner". Scene 2 panels 1–4 and 6 were rewritten to name the right vehicle. All three scenes were re-staged and titled with sluglines (EXT. COASTAL HIGHWAY - NIGHT, EXT. CLIFFSIDE BRIDGE - CONTINUOUS, EXT. BRIDGE FAR SIDE - CONTINUOUS). Staging had set scene 2 to late afternoon and scene 3 to pre-dawn; both are now night, continuous.
42. Reference sheets: Kael, Mara, Kael's tuner, the partner's muscle car and the armored truck are project assets (folder "Redline cast", bound to the script), each with a generated sheet. Every panel is cast with the subjects actually in its frame, so the frame's reference images are its cast first, then the continuity frames.
43. All 13 previs panels re-blocked with the right vehicles. One panel had inherited "kael_muscle_car" from an older layout because panels were laid out in parallel; "Previs all panels" now runs one panel at a time by default (`previsAllPanels.ts`, test checks the order).
44. All 13 frames redrawn in order (ChatGPT), keeping the old frames as takes. Review on a contact sheet: night, rain and moon hold across the film; the tuner, muscle car and armored truck keep one design; Kael and Mara keep one face and wardrobe; every frame shows its beat. One frame was wrong: scene 2 panel 1, an establishing shot, showed Mara on the tuner's roof beside the engine before the rescue. Cause: every panel's prompt carried the scene's whole spatial layout and its end state, so early panels drew later events. Fix in `storyboardFramePrompt.ts`: the start state goes only to the scene's first panel, the end state only to its last, and the layout is labelled as whole-scene orientation. Test added. The scene 2 layout also said the cable was attached from the start, though the harpoon fires in panel 2; that sentence was reworded. Panel 1 redrawn twice; the final take is right (harpoon armed, not fired; collapse ahead).
45. Stale planning nodes can be cleared. A script change marks every scene, storyboard and previs node stale, and only shots had a way back. New `POST /api/projects/:id/nodes/:nodeId/resolve-stale` (scene, storyboard, previs only; 422 for others). It re-checks asset drift afterwards, so a node whose bound assets changed stays stale. The stale dialog shows "Mark up to date" for those nodes. All 19 rebuilt nodes in Redline Atonement are marked up to date, and the storyboards are renamed from "New Storyboard". The endpoint was exercised against the live server; the dialog was typechecked but not clicked in the app.
46. Tests now: server 273, client 50; both typecheck clean.

47. Sketch frames are now actually black-and-white. Every frame so far, from Gemini and ChatGPT alike, was full colour: the style lead asked for a monochrome wash once, while the look, lighting and asset lines named sodium orange, teal and neon green in detail. The sketch lead now says black-and-white graphite and grey wash, greyscale only. A closing rendering rule, kept outside the length cap, says the colours above describe light and props and are drawn as values, with at most one small accent. The negative prompt adds full-colour painting and photorealistic render. Cinematic frames are unchanged. Test added.
48. Fully cast panels now see the previous frame. With 4 cast sheets a panel used every reference slot and got no continuity frame, so story state the sheets can't show was lost. In scene 3 panel 3 the tuner became a four-door sedan, Kael leaned out of the muscle car, and the engine strapped to the tuner's hood vanished. When an earlier frame exists, one slot is now kept for the nearest one. The staleness hash uses the uncapped cast, so it doesn't change when earlier frames appear. Test added.
49. All 13 frames redrawn in monochrome, in film order (contact sheet: `redline-frames-mono.jpg`). Pencil and grey wash throughout; the same vehicles, faces, night and rain; every frame matches its beat; the engine stays on the tuner's hood across scene 3. Scene 3 panel 3 took three draws before item 48, then all of scene 3 was redrawn with it. Colour frames are kept as takes.
50. Tests now: server 275, client 50; both typecheck clean. Items 44 and 47 change every frame's prompt hash, so "Frames for missing" would redraw existing frames in every project.

## Remaining improvement scope (not done)
- The AI-suggested mood card shares a still with the preset closest to it.

---

# Sparrow run: "Urban Airspace" (project AtkF2wwz)

Brief: a day in the life of a house sparrow in a city, filmed bird's-eye and head-mounted. The run went through the whole flow (idea → sharpen → script → 4 scenes → 12 storyboard panels → 12 previs layouts → 12 frames). The main judging criterion was previs quality: movement and shapes. Contact sheet of every previs panel (4 samples each, film order): `sparrow-previs-contact.jpg`.

## Findings in the flow (not fixed)
- Sharpen questions take ~15 s each. That's the price of being adaptive (item 40).
- Mood and look thumbnails show a person at a window, which doesn't fit a sparrow documentary (genre plate mismatch).
- The Review step says mood "Not specified" even though an AI pick was shown.
- Got one 422 "Couldn't save" on PATCH right after the project was created. No data was lost.
- Story nodes overlap on the canvas. "Add all scenes" can only be reached by dragging a connection onto empty canvas. The script's "Scene" chip creates one scene with no storyboard. Scene titles stay "New Scene".
- The script opens in "late afternoon", but the idea says dawn to dusk.
- The storyboard HUD shows "Frames ready / Previs ready" for drafted panels that haven't been saved.
- The timeline lists scene 4's panels first.
- One frame (scene 3 panel 2) failed with a Gemini 503. The batch finished without telling anyone; the error is only stored on the panel as `frameError`. A retry with the same provider worked.
- The previs cache key misses whenever a layout is regenerated, so every regeneration is a fresh LLM layout (~30 s).

## Changes
1. The idea's camera concept now reaches storyboards and previs. `filmCameraApproach()` pulls the camera language out of the idea (POV, bird's-eye, head-mounted …). The storyboard planner and the previs prompt both receive it. The planner prompt adds real animal scale and speed (a sparrow is 15 cm and flies 8–12 m/s).
2. New `bird` and `building` object kinds. Bird sizes are checked for plausibility, with a per-species fallback (sparrow, chick, pigeon, gull, hawk, eagle). Tall boxes named like buildings become buildings, with window grids.
3. Bird flight: a centripetal Catmull-Rom path through the marks. Pitch and bank are computed from the path (bank = atan(v·turn rate / g)). Yaw blends from facing to heading.
4. Bird model (client): body, head, beak, tail, hinged ellipsoid wings and legs. The wing pose follows speed and pitch: bounding flight for small birds, gliding for large ones, wings tucked in a dive, folded when perched. A perched bird now stands on its legs, nose-up, with the tail angled down. Before, it lay flat with a plank-like tail.
5. Head-mounted POV mount (`pov`). The camera rides the wearer's head, pitching and banking with it. The gaze turns toward a second subject in front of the wearer. A larger pursuer closing in from behind turns the head back over the shoulder, up to ~150° (fixes 3-2 "Talon Dodge", where the hawk was never seen). The wearer is hidden. Small props it carries (a crust in the beak) are hidden while carried. Of several named movers, the one that travels furthest wears the camera (4-2 had put the camera on a chick bobbing in the nest).
6. Overhead fixes:
   - "Overhead" in a note only counts as an overhead shot when it is camera language ("dark overhead shadow" is not one).
   - The sparrow the action is about outranks background traffic as the subject.
   - The overhead camera frames from the top of the action. It used to frame from the middle of the path, so in 1-1, where the sparrow dives 8 m off the ledge, the lens sat below the parapet looking at the street.
   - Walls and buildings named alongside the movers never set the framing (3-1 used to frame a 12 m coping).
   - Overhead tracking, chase and drone-dive moves now follow the subject. Before, every overhead was forced to `follow:false`, so 1-3's dive camera never went down into the canyon.
   - Tracked overheads are sized by shot: 30 body lengths wide, 8 medium, 5 close. A wide following overhead opens up toward the other subjects (the hawk), up to 2× that width.
   - The smoothing window narrows at the ends of the shot so the camera doesn't lag.
7. An anchored pull-out aims at where the subject lands, not where it entered (3-3 used to hold an empty wall).
8. The visibility search gives a small bonus for keeping secondary subjects in frame (not for whip pans).
9. Settle pass in layout normalization: a bird or small prop that sinks into the surface under it is lifted to stand on top (birds stand on their legs). The 7 stored layouts that needed it were re-normalized without a new LLM call.
10. Outdoor scenes (with buildings or roads) get a sky-toned backdrop instead of the black studio void, which made hawks and sparrows against the sky invisible.
11. Buildings skip their procedural roof parapet when the layout already dresses that roof. It hid the nest in 4-3, where the camera was buried in an invented parapet.
12. Adaptive near plane for small-subject viewfinders.
13. POV head clearance: the head stays `max(3 cm, 0.2 × wearer size)` outside every nearby prop or bird (4 passes, so backing out of a chick doesn't push it into the nest). A head that ends up fully inside an obstacle (a path flown through a vent) leaves through the nearest face. Before, it only backed off by the clearance distance, so anything thicker than that kept the lens inside. Each POV keyframe carries a `near` hint (0.4 × clearance), and the trajectory and viewport apply it. This fixed the chick clipping the near plane in 4-2.
14. Nests (props named nest/nests) render as an open bowl (shared Lathe geometry, double-sided) instead of a solid cylinder that hid the chicks. Birds sitting inside a nest are drawn tucked, with legs folded and no wing motion.
15. Settle on containers: a bird on a nest's rim is lifted onto it. Birds inside the cup footprint (chicks) stay where the layout put them.
16. Drone-dive zoom on a tracked overhead starts tighter (1.7 → 0.7 of the base distance instead of 2.6 → 0.7). 3-1's sparrow went from 2–8 px to 14–34 px at 1080p.
17. Storyboard frame prompts for POV panels (POV in the shot size, movement or label) now say to draw through the character's eyes, with the character out of frame and nothing from behind it. The S1P2 frame had drawn the nest and the vent from outside, copying the neighbouring panel through the continuity references. Redrawn (ChatGPT; Gemini/Antigravity fell back), it now matches the previs: coping on the left, canyon below.
18. Subject callouts (client, `previsMarkers.ts`). Each moving camera subject (bird, actor, vehicle) gets a screen-space ring while it is too small to read: full strength below 3.5% of frame height, gone above 6%. The lead is amber, the others (the hawk) red. The ring is never smaller than 2.4% of frame height, draws over geometry, and faces the camera. It is derived only from the camera and the subject's pose at t. The POV wearer and birds tucked in a nest get none. The viewfinder and the WebCodecs previs export both draw them. The export now also applies the POV near-plane hint, as the viewfinder does. Wide shots keep their framing: 2-1 must show the lanes and the canopies, so the fix doesn't shrink the frame or scale the bird.
19. Two-shot search for the visibility camera. With a secondary subject (not for whip pans), each candidate rig is also tried with the gaze turned 45% toward that subject, keeping focus on the lead. The orbit then reaches ±2.5 rad and the far side. Without a secondary subject the candidate set is unchanged; a container test caught a far-side camera hugging a truck wall. **Correction:** the earlier "3-3 geometric proof" was wrong. It only covered cameras aimed straight at the sparrow. A camera ~2 m south along the wall sees the sparrow and the hawk's exit 33° apart, which fits 35 mm. 3-3 now holds the sparrow landing at frame right with the hawk climbing away upper left (sparrow 158–272 px, hawk 33–96 px, in frame from 0.22 to the end).
20. POV standoff. A bird POV gazing at a static subject it has reached (its nest) eases the lens back along the gaze to at least 0.3 m, or 1.4 × the subject's size, then clears solids again. It is weighted by the gaze weight, so it stays continuous in t. 4-2's last beat now holds the whole cup with the chicks (nest 812 px, chicks ~300 px), where before the bowl wall filled the lens (1664 px).
21. Wide tracked overheads frame 20 body lengths, down from 30. For a 15 cm sparrow that's a ~4.6 m frame that still holds a lane, the canopy row and café tables. 2-1's sparrow went from 20 to 24–30 px, and 4-1's parent from 40 to 43–49 px.
22. Companion join on following overheads. When another subject closes within ~6–12 m horizontally of the lead (27–54 body lengths), the drone's focus height blends up to that subject's top and the frame shifts halfway toward it. Before, the lens sat 2–3 m above a hawk stooping beside the sparrow, so the hawk projected outside the frame. 3-1's hawk is now in frame from 0.375 to 0.875 (107–188 px); before, only at 0.5.
23. Two-shot scoring: the gaze-turn options are 30, 45 and 60%. A secondary subject that sits clear of the frame edge (inside 80%) scores extra. Wider two-shot distances (1.6× and 2.1×) were tried for 3-3 and reverted: they halved the sparrow (158–272 → 75–127 px) and only moved the hawk from y 0.94 to 0.90, because the spread is angular. In 3-3 the hawk climbing out the top of frame is the beat ("pulls up … into the upper canyon").
24. Layout prompt: a strike, snatch or near miss is staged at true distance, with the attacker within one or two of its own body lengths of the target at the moment of the strike. Before, the LLM passed the hawk 3–4 m from the sparrow. Regenerated 3-1 and 3-2 through the app (the prompt change gives them a fresh cache key). 3-2's hawk now passes 0.9 m from the sparrow's head and fills 59% of the frame height (636 px, was 237). 3-1's strike passes 0.7 m from the sparrow.
25. POV wearer: a mover named in the POV note ("head-mounted sparrow POV cam") outranks distance travelled. One regeneration put the camera on the hawk because it flew further; that layout was replaced.
26. Nest callout: a named nest holding chicks gets one ring, instead of three rings piled on the chicks (4-1, 1-1).
27. Tilted drone-dive opening. A wide overhead drone dive with a companion opens on a high tilted angle (about 31° down) from behind the lead's heading. It aims between the pair and starts 1.9× wider. Over the first 45% of the shot it pitches over to top-down and closes in. 3-1's hawk is now in frame from the first frame on the facade to 0.875 (43 → 198 px). The sparrow is 8–13 px (ringed) in the wide opening, then 14–34 px. See `sparrow-previs-3-1-dive.jpg`.
28. Tests: `previsBirdCamera.test.ts` has 18 tests (adds POV clearance and near hint, nest rim settle, the 3-3 two-shot, the nest standoff, the companion join, and the POV wearer named in the note). `previsMarkers.test.ts` has 3 tests. Also a POV prompt test, and client tests for the perched rig, the bare roof, and the nest bowl. Final runs: server 294 passed, client 56 passed, both typecheck clean.

## Previs review (final; subject px at 1080p, 9 samples per shot)
- 1-1 Rooftop establishing, top-down: vent, nest (35 px) and chicks (18 px) on the coping. The parent is 64 px on the ledge, shrinking to 21 px (ringed) as it drops into the canyon. It dives away from a static camera, as the beat says.
- 1-2 POV at the drop: coping edge, tilt over the drop, the canyon floor with traffic.
- 1-3 Steep dive, drone: rides the sparrow down the canyon (108 → 257 px), wings tucked.
- 2-1 Traffic & canopies: top-down track. The sparrow is 24–30 px against 4.5 m cars, weaving from lanes to canopies. Checked at full 1080p: it reads as a bird with spread wings.
- 2-2 Café crust snatch, POV: canopy, table, crust (11 → 324 px), then out over the street.
- 2-3 Exposed in the shadow: eye-level push-in on the sparrow (680–910 px) with its crumb (25–93 px) beside it.
- 3-1 Hawk peel-off, drone dive (regenerated): opens tilted down the canyon on both birds, with the hawk on the glass facade (red ring) and the sparrow below (amber ring). It then pitches to top-down as the hawk peels off, stoops to within 0.7 m of the sparrow and climbs away. Hawk in frame from 0 to 0.875 (43–198 px). The sparrow is 8–34 px and ringed throughout.
- 3-2 Talon dodge, POV (regenerated): the hawk is ringed while far off, then lunges past 0.9 m from the head, wings spread, filling 59% of the frame (636 px). See `sparrow-previs-3-1-3-2.jpg`; the 4-sample sheet misses the strike moment.
- 3-3 Brick shadow refuge: two-shot. The sparrow lands on the fire-escape landing at frame right (158–272 px). The hawk climbs away upper left (110 → 33 px) and is near the top edge by the end, as the beat has it.
- 4-1 Rooftop approach: wide track along the ledge. Parent 43–49 px (amber ring); the nest it heads for is 35–46 px with a red ring; the chicks inside are 13–17 px.
- 4-2 Delivering the crust, POV: hop along the ledge to the bowl nest, ending over the whole cup (nest 812 px, chicks ~300 px).
- 4-3 Humbled relief: the parent at the rim, then tucked in beside the chicks in the bowl.

## Frames review (all 12, against beat and previs) — `sparrow-frames-contact.jpg`
- Match: 1-1, 1-3, 2-1, 2-2 (POV, beak in frame), 2-3, 3-1, 3-3 (hawk upper left, sparrow on the sill), 4-1, 4-2 (POV, beak at the edge), 4-3.
- 1-2: mismatched (third-person nest view). Fixed by change 17 and a redraw.
- 3-2: matches the beat. After the regeneration, the previs strike (hawk at 59% of frame height) is close to the drawing.
- Scene 4's three frames carry a drawn paper border the others lack. It's a style drift, not a content error.

## Remaining scope (sparrow run)
- Bird sizes in the wide shots are true scale (2-1 sparrow 24–30 px beside 4.5 m cars, 3-1 8–34 px, 4-1 parent 43–49 px), with callouts. Making them bigger would mean a tighter shot than the panel's WS calls for.
- Fire escapes are solid slabs. Railings or grating would read better.
- Frame style drift: scene 4 frames have a drawn border.
- The previs layout cache misses on regeneration.
- The flow findings listed above.
