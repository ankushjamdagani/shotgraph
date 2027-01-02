# Prototype: shot editor (throwaway)

Question: how should somebody set up the camera of a shot? Answers package B of `docs/walkthrough-floor-9.md`.

Run it: `python3 -m http.server 5760 --directory docs/prototypes/shot-editor`, then open `http://127.0.0.1:5760/`. `#3.1` opens that shot.

`data.js` and `frame.jpg` are copied once from the Floor 9 project. Nothing is saved.

- Round 1 compared A "Build the set" with B "Compose the picture". **Chosen, 2027-01-02: A, with the camera's picture in the corner.** The timeline with marks is liked and stays.
- Round 2: Plan is a step again, icon bar, full-width film strip, redesigned right panel.
- Round 3, open for review: every row of `docs/shot-view-inventory.md` has its place, the Take step is there, and rare states are under "Show a state". Models are acted out: pictures, costs and times are examples.

## Plan step

The user did not like the look of round 3. Sections are refined one at a time, starting with Plan. Look follows `client/DESIGN.md` and the Idea page: large plain text, and sand-coloured words that open a menu.

Compared A "Storyboard" (the film as a row of pictures) with B "Lined script" (the script with a line in the margin for what each shot covers). **Chosen, 2027-01-02: B.** A is removed.

**Layout:** the script took too much room, so it is a narrow column that shows only the scene of the open shot. The picture leads, its fields stand beside it, and the two texts share a row underneath.

**Actions are in a floating panel at the bottom right:** "Other ways to film it" and "Go to the camera". Below the texts, long texts pushed them out of view; the header was tried and refused, the user wants them at the bottom. The texts scroll under the panel. Warnings stand under the fields. To be the same in Camera, Frame and Take.

**The list of shots and scenes is gone from the shot view, in all four steps.** Ways to another shot: its line in the script (Plan), the menu beside the shot's name (previous, next, all shots), and the back arrow to the board.

Plan answers one question: what does this shot show?
- **What happens** (today "What we see") and **How it should look** (today "Notes"): two labelled texts.
- In it, size, camera move, length, place, a picture.
- Actions: other ways to film it, new picture (sketch, draw, import, compare), go to the camera.

Open for review:
- **Size** holds seven sizes with a thumbnail each. "Over the shoulder" and "Point of view" are no sizes but where the camera looks from, so they are a second choice, "Seen from". In the app each of them means Medium (`shotFraming` in `storyboard.ts`); separated, they work with any size. "Two people" is gone: it frames exactly like Medium, and who is in it says the rest.
- **One kind of picture, the sketch.** The second style, "Film picture" in the app, is left out: a picture that looks like the film belongs to Frame, where it follows the camera.

Gone from Plan:
- Lens, and the exact angle: Camera step.
- Looks at, direction of movement: the app uses them to place people and to check cuts (`previs/camera.ts`, `cutContinuity.ts`). They are to be read from the text and changed in Camera by turning or moving the person.
- Transition: Edit. Spoken lines: they come from the script lines the shot covers.

Open: "What happens" often names the size itself ("Medium close-up inside…"), so changing Size can contradict it. The writer of shots should leave framing out of it.

## Camera step: A, in the set (chosen 2027-01-02)

The set fills the page, the camera's picture is at the top right, and below it are words that open menus. Each option is a picture of this very shot with that one thing changed. B, set and picture side by side, was refused and is removed.

### Fields, checked against the app's code (2027-01-02)

"Ready": the app stores it, draws it and has a control. "Control missing": the app stores and draws it, only the control is missing. "New": has to be built.

| Field | Decision | In the app |
|---|---|---|
| Size | Stays. **Added: Detail**, close on a thing | Ready; Detail: control missing |
| Where somebody is in the picture: left, middle, right | **Added**, in Size | Control missing |
| Side | Stays, eight sides | Six are ready. A corner at the front or back does not say left or right: small change |
| Show both | **Added**, in Side, with more than one person or thing | Control missing (up to four subjects are stored) |
| Over the shoulder, through their eyes | Stays | Ready with two people. With one person looking at a thing: small change |
| Height | Stays | Ready |
| Lens | **Redone**: a ruler from 14 to 135 mm with the usual lenses on it, a drawing of what it takes in, and "Zoom" or "Keep Mara's size" when it changes | Lens: ready. Keep the size: control missing |
| Background | **Reduced** to Soft, A little soft, Sharp. With 24 mm or wider it is always sharp | Ready. The words for a model know only "shallow" and "deep", and never promise a soft background up to 24 mm |
| Movement | **Redone**: signs in groups (camera moves, camera turns, lens) in place of pictures of the end. Pointing at one plays it in the camera's picture, a click keeps it. Quick zoom, Dolly zoom, Whip turn added | Stored and drawn; three controls and the preview are missing |
| Shake | Was "Handheld" in Movement. **Now a field of its own**: None, A little, A lot, because it goes with any movement | The app has both: `handheld` as a movement and a separate `shake`. One of them should go |
| Draw, record, smoother, speed | Stay | Ready |
| Length | **Added** as a word; it was only the end of the timeline | Ready |
| Mood, warmth, shadows, sun, edges, what it comes from | Stay, but **not with the camera**: they show when Mood or Sun is selected in the list | Ready |
| Lamps | **Changed again**: every lamp is an element with an eye, brightness, warmth and place. No "as built, on, off" for all | One setting for all exists. One lamp alone: new, large |
| Lights of one's own | **Removed** | Does not exist and would be large |
| Apply to: the whole move, or only this moment | **Removed as a field**, nobody knew what it meant. A change counts for the whole move; click a mark of the camera in the timeline and it counts for that mark, which the panel says | One point of a path: ready. The whole move of a path at once: new, medium |
| Exact numbers, lean | Stay, behind one link | Ready |
| Film camera | Removed, belongs to the film | Ready there |
| Delete this camera | **Added**, in the "…" menu | Route exists |
| Camera steps in front of a wall, lens gets wider | Stays | New, medium. Today the app only refuses the approval |
| Hide any part of the set in this shot | Only by the eye in the list; no "Take out" or "Put back" elsewhere | New, medium |
| Place, size and turn of every part of the set | **Added**, for walls and things alike, with "Counts for" (this shot is the default) and a way back | New, large, see below |
| Update the plan | **Added**, when the camera differs from it | New, small: no route does it from the camera today |
| Options as pictures | Stays | New, medium |
| Handles in the set beside the camera's picture | Stays, it is the design | New, large |

**Left out on purpose, though the app can store it:** a camera fixed to a vehicle (show it only when the shot has one), and somebody coming into view at a given second (the planning model sets it). **Left out and not in the app:** choosing what is sharp, or shifting it during the shot.

**List "In the scene"** (asked for 2027-01-02): a column left of the set with the camera, people, things, light and every part of the set, in groups that fold. Click selects, double click goes there, the eye hides or shows, Find searches. Its own header has the button that hides the list; the toolbar brings it back. On a phone it is a sheet. The app already names every object of a set; taking parts out for one shot is new there.

**No warning for what the picture shows:** "out of the picture" is gone, in the panel and in the timeline. Nothing is offered either when a wall is in between (2027-01-02): the picture shows it, and the eye in the list hides the wall. Only a camera inside a wall still stops the approval.

**A camera that differs from the plan**, as the app works today: the frame, the take, the length in the cut, and the checks of cuts and dialogue use the approved camera. The plan, its sketch and the other cameras stay as they are. But the plan's text goes word for word into the prompts of frame and take (`storyboardFramePrompt.ts` "Action beat", `shotBundleBuilder.ts`), so "Medium close-up ..." in the text contradicts a wide camera. Open: let the user bring the plan in line, and say "Plan: chest up" quietly, not in amber.

**The panel shows only the selected element** (2027-01-02). Camera: picture and movement. Person or thing: how it stands and moves. Light: its own light. Part of the set: place, size, turn. Only a question that has to be answered before approving may show with something else selected.

**Placing parts of the set, in the app:** today the set owns everything fixed, and a shot stores only people and what they bring. "This shot" needs a list of changes per shot that is laid over the set (the picture, the wall checks and the approval must all read it). "All shots here" means a new version of the set, and every approved camera in it then asks for a look. Worth checking first: a detailed set is one built file per part, so moving is easy and resizing may look stretched.

**Update the plan** shows what changes (size, lens, movement, length), and the plan's text with its word for the size rewritten, to be checked and edited before saving. Other cameras stay. A sketch made before then counts as older. The prototype does not yet ask for a new approval when something is moved after approving; the app should.

### Third look (2027-01-02)

- **Properties, two designs: A chosen, B removed** (see the fourth look). Both showed the same fields in the same order for every element: place, turn, size, what is its own, what it counts for, and "Reset" in the head once something changed. **A, words**: one line per field, a click opens its menu with pictures. **B, controls**: everything in the panel, a list plus a slider per field. B needs no menus but is about twice as high as the panel for the camera, so it scrolls.
- A lamp and the sun have no size; a lamp has no turn, as it shines all around. A person has no size: that belongs to the cast. Things got one.
- **Diamond** beside a field that changes during the shot: full on a mark, hollow between marks; a click goes to the next mark. No marks in menus. The row of the selected element is lit in the timeline.
- **Bar above the timeline**: to the start, mark before, play, next mark, time; add or remove a mark; with the camera on a mark, "Whole move" or "This mark"; with the camera selected, draw, record, smooth. The rows are only names and marks.
- **Toolbar of the set** has every action as a sign, no "…" menu. "Add something to the set" is in the list's plus menu. The hidden list comes back with a button at the left edge.

### Fourth look (2027-01-02)

- **Movement with icons and a preview on hover: liked as it is.**
- **Properties: A, words, chosen over B, controls.** Three ways to lay out A, same fields and menus (A3 chosen, see the fifth look): **A1 list** (as chosen), **A2 two columns** (name above value, whole camera in sight without scrolling), **A3 opens in place** (choices unfold under the line, the set stays uncovered, the panel gets long).
- **Framed on** is a field of its own, shown once there is more than one person or thing: one of them, or Everyone. Shot size, side and height are measured from it. It replaces "Mara is", "Around" and "Show both". Everyone: middle of all, and in front or behind are the two sides of the line between the first two.
- **Viewpoint** is a field of its own: Free camera, over a named person's shoulder, through a named person's eyes. The app has this already (`viewpointSubject`). With a viewpoint, side and height are away: the person decides them. Moved away by hand, it is a free camera again.
- **Only named choices plus "Custom"**: no sliders for size, side and height. Custom says what it is near, or the angle, and comes from moving the camera.
- **Height** is relative to who it is framed on; the menu says how high eye level is in metres.
- **Easing**, Smooth or Linear, was "Speed".
- **What the models are told** shows the words for the video model, measured from the camera.

**To fix in the app with this:**
- Shot size in the prompt is the one chosen (`shotType`), not measured. A camera dragged closer by hand still sends the old size. Height and movement along a path are measured (`cameraWords.ts`).
- Height in the prompt is the tilt of the camera (over 4° up is "Low Angle"), not its height beside the person, so it can disagree with the field. Use one rule for both.

### Fifth look (2027-01-02)

- **A3, opens in place, is chosen**; A1, A2 and the switch are gone. The options of a field open in a panel with a thin border.
- **Easing is a field of its own** with a curve per choice, drawn from the sum that moves the camera, and played on hover like the moves: Linear, Ease in, Ease out, Ease in and out, Sharp, Overshoot, and Stop at marks for three marks or more. On a mark it counts until the next one. A path with more marks is a curve and does not stop on its way unless asked to.
- **"Whole move / This mark" was not understood, so the switch is gone.** What is selected is what changes: a mark clicked in the timeline says "Mark 2 of 3, only this moment changes" in the panel; the camera's row lights all its marks.
- **Smooth is gone** from the bar (it took shaking out of a drawn or recorded path). It is "Steadiness" on a recording now: as recorded, steady (5 marks), very steady (3).
- **Recording in steps:** Record only opens the camera's view to move around in; the big red button counts down from three and records; then the recording plays in a loop, to use, record again or discard. It ends with the shot.
- **Help to get a move right:** the camera can keep looking at its subject, so one hand moves it; the scene plays at half or quarter speed while recording (half to begin with); the camera glides and stops at walls; keys W A S D Q E are also buttons to hold. **Save view** is a way without recording: save two or more views, and the move goes through them.

**For the app:** its camera path knows only `linear` and `smooth` (`CameraPath.easing`), for the whole path. The other curves, and an easing per mark, need a change to `cameraPath` and its sampling. The video model is told none of this in words; only a clip of the move carries it.

### Record view (2027-01-02)

First three designs (dock under the picture, viewfinder with sticks, tabs for two ways) were all turned down: "none of the variant is good". All three put many controls on or under a small picture.

Second three: **1, just the button, was chosen**; map and filmstrip are removed. In all of them the picture takes the window, the rest of the editor is away, and where the camera looks, scene speed and steadiness wait behind "Options". Saving views one by one is gone: marks on the timeline already do that.

- **1, just the button:** the picture, the red button, Cancel and Options. The picture itself is dragged.
- **2, map:** the set from above beside the picture. The camera is dragged over it, its way is drawn as it goes. Height is a slider.
- **3, filmstrip:** filming fills a strip of pictures. Afterwards a click on a picture goes there, and the red button films again from that point; what comes before stays.

Then, for all three ("don't hide the fields", "keys as an overlay in the centre", "easily update the recorded movement"):

- **No Options menu.** Where the camera looks and how fast the scene plays stand beside the red button; after recording, Steadiness and what a correction changes.
- **Keys** stand in the middle of the picture until the camera moves or recording starts. "Keys" or ? brings them back. On a phone they are the finger moves.
- **Correcting a recording**, the same in all three, with the strip of pictures below:
  1. Drag the picture (or use the keys, the map, the height) at the moment that is wrong, also while it plays. It pauses, the move bends there and runs smoothly into the rest (about 0.3 of the length on each side), or the whole move shifts.
  2. Pick a moment, press red, record, stop when it is right again. What comes before and after stays; the new part runs into the old one.
  3. Undo takes back each step, a new recording included. Escape never throws a recording away, only Discard does.
- "A correction changes" was not understood and is removed: dragging always corrects the moment one is at. The whole move can be shifted in the editor after it is used.
- **Several recordings** of one move ("record multiple takes and keep one"): "Record another" adds one, pictures with numbers (or the keys 1 to 9) switch, each keeps its own corrections, steadiness and undo. Paused, switching stays at the same moment, to compare. "Use recording 2" keeps that one; the others are gone. They are called recordings because a Take is the finished video in this app.

**What a video model gets:** the camera goes as words (height, size, lens, background, movement). Only a model that takes a clip of the move follows a path exactly. The menu of Movement says so.

**Gone or moved earlier:** Moments (only in Take), the warning button (one warning in words, "2 more" for others). Compare, full screen and the approval's menu are under "…" below the picture; names, thirds and "camera from this view" under "…" of the set.

## Frame step

One question: does this look like the film? A frame is the first picture of the shot. The video model starts from it, so what is wrong here is wrong in every take.

Compared A "On the picture" with B "Contact sheet" (all frames side by side). **Chosen, 2027-01-02: A.** B is removed. `?frame=a` opens the step.

**The panel belongs to what is selected in the lists under the picture:**
- A frame: change it (notes on the picture, words for the whole picture), then how it was made: pictures, model, words sent.
- **New frame**, the last tile of each list, which stays in view when the list scrolls: what should be different, leave out, made from, how many, words sent. The picture shows the camera's view, and the floating button makes the frame.

**Words sent along** opens in the panel, for both. It is no longer inside Made from, which is only for choosing pictures.

**Fields, checked against the code** (`FrameStep.tsx`, `framePictures.ts`, `storyboardFramePrompt.ts`):

| Today | Now | Why |
|---|---|---|
| What should be different? | Split: **Change frame 1**, and the **New frame** tile | Today it always makes a new picture from scratch; the frame on screen is never sent |
| Leave out | Only when making a new one | Goes into the list of things to avoid |
| Made from, See all | **Made from**: pictures, and what had no room | Two ways to the same thing |
| What the model gets | **Words sent along**, in the panel | Something to read, not a choice of pictures |
| What this frame was sent, How it was made, Report for support | **How it was made**, in the panel of the frame | The same |
| Compare, side by side | One line to drag over the picture; the camera comes first | The usual question is whether the frame follows the camera |
| Model list | On the button, with cost and time | As in the other steps |
| How it starts, How it ends | Same | |
| Import, Download | Same | |
| Thumbs up and down | Gone | Approving a frame already says which is good |
| Take back approval | Gone | Choosing another frame or Undo does it |
| Note "the set is rough", Detail the set | In Made from, under The place | Belongs to the place, not to this frame |
| | New: **How many**, 1, 2 or 4 | Today one at a time |
| | New: notes on the picture | |

**What the app needs for it**
- Changing a frame: send the frame itself as the first picture with its own instruction. Today no route does this. Only for models that take pictures (`imageToImage`); the local ComfyUI text model cannot.
- Notes on the picture: no provider here has a mask. Send a copy with the numbers drawn on it, or say the place in words. Has to be tried with a real model first; it may also change things nobody asked for.
- How it ends is made from the camera's end view only. Nothing sends it the first frame, so clothes and walls can differ between the two. The prototype sends "How it starts" along.
- With a camera, a frame does not get the shot before either (`camera ?? earlierFrame`). "Shot before" in Made from adds it.
- At most 4 pictures go along (`MAX_REFERENCE_IMAGES`), so each one added pushes another out. The menu shows which.
- Several at once: one job each, so one can fail alone. Costs count for each.
- Light comes from the approved camera, so the hint no longer suggests writing light and mood as a first thing.

## Take step

One question: is this the take for the film? A take is made by a video model from the approved frame. It costs the most and lasts the longest of all steps.

Compared A "Watch and note" with B "Side by side in time" (every take a row on the same seconds). **Chosen, 2027-01-02: A.** B is removed. `?take=a` opens the step with three example takes.

One take large, below it a time axis and its pictures as one track, then the takes as small pictures. Comparing is a line over the picture. The panel belongs to what is selected.
- A take: notes at a moment, words for the whole take, "Make another take"; then how it was made. Download and Archive stand beside its name.
- **New take:** what should be different, leave out, made from, lines spoken in it, length, how many, words sent.

Nobody makes a video in the prototype. A take is the 3D move of the camera, shown a little earlier or later and in another colour.

**Fields, checked against the code** (`TakeStep.tsx`, `AskForTake.tsx`, `takeRequest.ts`, `videoAdapters/capabilities.ts`):

| Today | Now | Why |
|---|---|---|
| What happens? | Gone; the plan's words show under Words sent along, with a link to Plan | It is added to the plan, so the same thing was written in two places |
| What should be different? | In New take, and as notes on a take | |
| Words for every take | A tick: **Keep these words for later takes** | One field instead of two |
| Timed into this take: all lines of the scene | **Spoken in it**: only this shot's lines, ticked | Point 7.6 of the walkthrough |
| Made from, See all, What the model gets | **Made from** and **Words sent along**, in the panel | As in Frame |
| Picture it starts from | **Choose another frame** goes to Frame | The approved frame decides |
| Model list | On the button, with cost and time | As in the other steps |
| Seed | Under How it was made: **Use it again** | A number means nothing before there is a take |
| Take list, play, single pictures, sound, full screen | Same | |
| "The moment is here" button | Drag the moment's mark | Edit already lines a take up by it |
| Compare | Same, with takes, the camera and the frame | |
| Use take, Put it in the cut | One button: **Use take 2, go to shot 1.3** | Two words for one wish |
| Import, Code animation | Links in New take | Other ways to get a take |
| Archive, Restore, Delete, Download | Same; delete only once archived | |
| Rename | Gone | A take is known by its number and what was asked |
| Thumbs up and down | Gone | Using a take already says which is good |
| "Does not start on the frame" | Gone | Compare with the frame shows it |
| | New: **notes at a moment** | |
| | New: **Play with 1.1 and 1.3**: 1.5 s of the shot before, the take, 1.5 s of the next shot | A take is judged by how it cuts |
| | New: **Leave out** for a take, **How many** | |

**What the app needs for it**
- No model here can change a take. Notes are sent as words ("At 0.8 s: …") with a new take from the frame. How well models keep to such times has to be tried with real takes, which only the user starts.
- Leave out: today a take only gets the look's list. It needs its own words. Higgsfield has no field for it.
- How many: one job each, and the cost counts for each.
- Play with the shots before and after: play the cut around this shot without opening Edit.
- The pictures on the track: small pictures of every take, made once when it arrives.
- Kling and Higgsfield drop their camera setting when there is an end frame, so the move is only in the words. Only ComfyUI takes the move as a clip. The tile says which.
- The limits of Kling, Higgsfield and Veo are marked UNVERIFIED in `capabilities.ts`. Check them before the first paid take.
- Models film longer than the shot (half a second before and after), so the panel names both lengths.
