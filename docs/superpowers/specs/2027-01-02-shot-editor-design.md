# The shot editor

Design for the real app, **approved 2027-01-02** with the decisions in section 12. It is package B of the [walkthrough](../../walkthrough-floor-9.md).

- **Looks and behaviour:** the [prototype](../../prototypes/shot-editor/NOTES.md), settled step by step on 2027-01-02. Where this text and the prototype differ, this text counts; the differences are listed in section 9.
- **3D rules:** [One 3D set per location](2026-12-30-one-3d-set-design.md) stays valid, except where section 5 says otherwise.
- **Nothing lost:** section 11 gives every row of the [inventory](../../shot-view-inventory.md) its new place.

In the tables, **Work** says what the app needs: **ready** (only the new screen), **control** (stored and drawn today, but no control), **small**, **medium** or **large** (new behaviour or data).

## 1. What changes, in short

- Plan, Camera, Frame and Take stay four steps, and share one frame: a top bar, the picture, a panel, and one floating main button at the bottom right.
- **The panel shows only what is selected.**
- No list of shots, no "Next waiting", no film map, no warning icon.
- Camera is an open 3D set with handles, and the camera's picture in the corner. The dial, the six modes, the map and Fine control go.
- Frame can change a frame, not only make a new one.
- Take has a time axis, notes at a moment, and plays with the shots around it.

## 2. What all four steps share

```
┌ ‹  1. Lift car   1.2 Lifting Severed Handset ⌄   [Plan][Camera][Frame][Take]   ↶ ↷  Ask AI ┐
│                                                                    │                       │
│   the picture                                                      │  panel: what is       │
│                                                                    │  selected             │
│   under it: what belongs to the picture                            │                       │
│                                                                    │      ┌ main button ┐  │
└────────────────────────────────────────────────────────────────────┴───────────────────────┘
```

| Control | Place | Work |
|---|---|---|
| All shots | Back arrow. Also Escape, once nothing else is open | ready |
| Scene settings | Scene name. Holds place and time, starts with, ends with, weather, length, lamps, look changes, notes, versions of the scene | ready |
| Name of the shot | Click it to rename | ready |
| Arrow beside the name | Previous shot, Next shot, All shots, Rename, Add a shot after this, Add another angle, Duplicate, Delete. With several angles: choose one, Use in film. On a phone also Find | ready |
| Plan, Camera, Frame, Take | Top bar, a tick when done. A step opened too early says what is missing, with one button | ready |
| Undo, Redo | Top bar, for every step | small: redo is not in the shot view |
| Ask AI | Top bar | ready |
| Main button | Floating panel, bottom right, the same place in every step. A quiet second button may stand beside it | small |
| Model, cost and time | On the button that spends them; its arrow opens the list | ready |
| Words sent along | A bordered box in the panel, in Frame and Take. Each part links to where it can be changed | ready |
| Making, Cancel, Try again | In place of the picture, with the model's name, the time so far and "You can leave" | ready |
| Saving failed | A line under the top bar | ready |

**Warnings.** Nothing warns about what the picture shows. What is left stands as a sentence with its buttons at the end of the panel: the most urgent one, then "2 more". Only these stop an approval:

| Stops approval | Can wait |
|---|---|
| The camera is inside a wall or thing: Move it out | The plan changed: Update the camera, Keep |
| The camera is not in the 3D set: Place it in the set | The 3D set or the scene changed: Look at it, Keep |
| A moment lies after the end: Move it to the end | The set lacks something: Extend the set, Change the shot |
| The film look contradicts itself: Open the look, Approve anyway | A line needs more time: Make it 3.5 s, Keep |
| How it ends is wanted but not made: Make it, Leave it out | A frame or take is older than what it is made from: Make it again, Keep |
| A change reaches approved cameras: Every shot, Only this shot, Discard | Somebody has no place: Put them here, Leave them out |

**Keys.** They work when nobody is writing. Space plays. In the set: W moves, E turns, F goes to the selected thing, C swaps set and picture, 1 2 3 are corner, above and side. In the camera's large picture and while recording: W A S D, Q and E move the camera. In Take: `,` and `.` step one picture, N adds a note, 1 to 9 choose a take.

## 3. Plan

**It answers:** what does this shot show?

```
┌ script of this scene ┐ ┌ picture ─────────────┐  Who     Mara, Handset
│ lines, with a mark   │ │                      │  Size    Chest up
│ in the margin for    │ │                      │  Camera  Handheld
│ what each shot       │ └ Sketch 1 of 2   New… ┘  Length  2.75 s
│ covers               │   What happens   │ How it should look
└──────────────────────┘   …              │ …        [Other ways to film it] [Go to the camera]
```

| Control | Place | Work |
|---|---|---|
| Script of the scene | Narrow column, left. Only this scene | small |
| Lines this shot covers | Drag its first or last line, or use the arrow keys | small: `beatIds` exists, no control sets it |
| Open another shot | Click its mark in the margin | small |
| Picture | Middle. The sketch, else the frame, else the camera's picture, else a diagram labelled "Drawn from your plan" | ready |
| Which sketch | Under the picture, only with more than one | ready |
| New picture | On the picture: Make a sketch (model and cost), Draw it myself, Import. With a sketch also Compare | ready |
| Drawing pad | Over the picture: Thin, Thick, Undo, Clear, Trace the old sketch, Save, Cancel | ready |
| Who and what is in it | Beside the picture; the menu has the cast and things, and Somebody or something new | ready |
| Size | Menu with a picture for each: Detail, Very close, Close-up, Chest up, Medium, Wide, Very wide | small |
| Seen from | In the same menu: Straight on, Over the shoulder, Through their eyes | small: today these are sizes |
| Camera move | Menu of signs, the same list as in Camera. Shake is a tick in it | control |
| Length | Number | ready |
| Place | Menu with pictures: find, choose, new place | ready |
| What happens | Text | ready |
| How it should look | Text, today "Notes" | ready |
| Other ways to film it | Beside the main button. Three proposals with size, move and length, a field "Say what you want", Suggest again | medium: new request to a language model |
| Go to the camera | Main button. Go to the frame, if the shot needs no camera | ready |

**Gone from Plan:** lens (Camera), transition (Edit), look direction and direction of travel (read from the text, changed in Camera by turning or moving the person), "Two people" (the same as Medium), "Film picture" (that is what Frame is for). Old plans that hold these values keep them, and everything that reads them goes on working.

**The diagram** draws only what Plan has a field for. Its arrows for walking and looking and its sign for the cut go.

**The writer of shots** should leave the size out of "What happens", so that the text and the field cannot disagree.

## 4. Camera

**It answers:** from where, and how, do we see it?

```
┌ In the scene ──┐ ┌ set ─────────────────────── tools ┐ ┌ camera's picture ┐
│ Camera         │ │                                   │ │                  │
│ People         │ │   drag handles to move and turn   │ └ goes around … ⤢ ─┘
│ Things         │ │                                   │  Camera 1
│ Light          │ │                                   │  Framed on   Mara
│ Lift car       │ │                                   │  Shot size   Medium ◆
│   Right wall   │ │                                   │  Side        Front right
└ find  + ───────┘ └───────────────────────────────────┘  …
┌ |‹ ‹ ▶ › 0.8 s   ◆ add mark   Draw  Record ──────────┐
│ Camera ◆─────◆──────◆    Mara ◆───◆    Hello? ▬▬     │       [Try another] [Approve, go to the frame]
└──────────────────────────────────────────────────────┘
```

### 4a. List "In the scene"

| Control | Place | Work |
|---|---|---|
| Camera, people, things, light, every part of the set, in groups that fold | Column left of the set | medium: parts of the set are named in the data, but not offered |
| Select; go to it | Click; double click | small |
| Hide, show | Eye on the row | People and things: ready. Parts of the set: section 5 |
| Find | Top of the list | small |
| Add | Plus: somebody or something of the film; a person or thing only for this shot; Add something to the set (for every shot) | ready |
| Hide the list, show it | Button in its header; a button at the left edge brings it back | small |

### 4b. Tools of the set

Signs over the set: Move, Turn; From the corner, From above, From the side; Go to the selected thing; Put the camera where I look from; Names; Thirds; Open the 3D set. **Work:** medium. The handles and orbiting exist in Nodes (`PrevisViewport3D.tsx`), but not together with selecting, a second picture and parts of the set. Walls between the viewer and the scene fade in the set, never in the camera's picture.

### 4c. The camera's picture

| Control | Place | Work |
|---|---|---|
| Drag to go around, look around, slide | Three signs at its edge; they say what dragging does | small |
| Enlarge | Swaps it with the set | small |
| Compare, Full screen | Signs at its edge | ready |
| "…" | Start again from the plan, Start from the sketch, Take its pictures again, Take back the approval, Delete this camera, This shot needs no camera | ready |

### 4d. Panel, with the camera selected

One line for each field: name and value. A click opens its choices in place, in a thin border, as pictures of this very shot.

| Field | Choices | Work |
|---|---|---|
| Which camera | Camera 1 of 2; says which is approved | ready |
| Framed on | One of the people or things, or Everyone. Only with more than one | control |
| Viewpoint | Free camera, over a named shoulder, through named eyes | control |
| Shot size | Seven sizes; left, middle or right in the picture | control |
| Side | Eight sides | small: two corners lack left and right |
| Height | Low, Eye level, High, Overhead, beside the one it is framed on | ready |
| Place, Turn | Numbers; lean is with Turn | ready |
| Lens | Ruler 14 to 135 mm, a drawing of what it takes in, Zoom or Keep Mara's size | control |
| Background | Soft, A little soft, Sharp | ready |
| Movement | Signs in groups; pointing at one plays it in the picture. How far. Custom path, once it has one | small: three controls and the preview |
| Easing | Linear, Ease in, Ease out, Ease in and out, Sharp, Overshoot, Stop at marks; each with its curve | medium, section 6 |
| Shake | None, A little, A lot | small: merge the movement "handheld" into `shake` |
| Length | Seconds | ready |
| Not as planned: size. Update the plan | Quiet line. Shows what changes and the text, to check before saving | small |
| What the models are told | Folded, the words as measured | ready |

"Custom" stands where a value came from moving by hand, with what it is near. A diamond shows that a field changes during the shot; a click goes to the next mark. With a mark selected in the timeline the panel says "Mark 2 of 3, only this moment changes".

### 4e. Panel, with something else selected

| Selected | Fields | Work |
|---|---|---|
| Person | Name, Place, Turn (to somebody, or degrees), Posture, Counts for. For one added by hand: who it stands for, body | ready |
| Thing | Name, Place, Turn, Size, Counts for | ready |
| Part of the set | Place, Turn, Size, Counts for | large, section 5 |
| Mood of the light | Mood, Warmth, Shadows, Edges, Comes from, Counts for | ready |
| Sun | On or off, direction, height | ready |
| A lamp | On or off, Place, Brightness, Warmth, Counts for | large, section 5 |

Each has **Reset** in its head once something changed. **Counts for** is This shot or All shots here. People and light start with what they have today; parts of the set start with This shot.

### 4f. Timeline

| Control | Place | Work |
|---|---|---|
| To the start, mark before, Play, next mark, time | Bar above the rows | ready |
| Add or remove a mark | Same bar, for what is selected | ready |
| Draw, Record | Same bar, with the camera selected | ready |
| Add a moment, such as “She lifts the handset” | Same bar. Name it, drag it, delete it on its row, which shows once there is one | ready |
| Rows | Camera, everybody who moves, the spoken lines | small |
| Marks | Drag to change the time. A click on a row lights all its marks | small |
| End of the shot | Drag it; the plan's length shows beside it when they differ | small |

### 4g. Recording a move

The picture takes the window. Nothing else of the editor is in sight.

| Moment | Controls | Work |
|---|---|---|
| Before | Large red button, Cancel. Beside it: look at Mara or look freely; scene at full, half or quarter speed (half at first). The keys stand in the middle until the camera moves | medium |
| Recording | Counts down from three. Stop | ready |
| After | Plays in a loop. Steadiness: as recorded, steady, very steady. A strip of pictures. Use recording 2, Record another, Discard | medium |
| Correcting | Drag the picture at the wrong moment; it runs smoothly into the rest. Or record again from there | medium |
| Several recordings | Small numbered pictures, or keys 1 to 9. Using one drops the others | medium |
| It broke off | Use what there is, Discard | ready |

Recordings that are not used are never saved to the project.

### 4h. Before there is a camera

| State | Shown |
|---|---|
| The scene has no shots | Plan the shots |
| No place | Choose a place |
| Place without a 3D set | Make the 3D set, with model, cost and time. The camera is set up right after, without another press |
| Set, no camera | **Set up the camera**, Start from the sketch |
| In both | Set it up myself; This shot needs no camera |
| It needs none | Go to the frame; Set one up after all |
| 3D view failed | Try again |

All of this is ready, except the camera following the set by itself (small).

## 5. Changing the set from a shot

This replaces the 3D rule of 30 December that a set changes only from its location.

**This shot** lays a list of changes over the set: for a part, its place, turn, size, or that it is hidden. It belongs to the camera, as people and light do, and is frozen with the approval. The set itself does not change. Everything that reads the set must read it with these changes: the picture, the check for a camera in a wall (in the browser and on approval), recheck after a new set version, the pictures and clips for the models, and setting up a new camera. That is why there should be one function, "the set as this camera sees it", and no second way.

**All shots here** is a new version of the set, by the rules that exist: every approved camera in it asks for a look.

What checking the code showed:

- **Rough sets** are simple shapes with their own names. Move, turn, resize and hide all work.
- **Detailed sets** keep the id of each object when they are built, so moving, turning and hiding should work. Resizing may stretch. This must be tried on a real detailed set first.
- **Lamps:** a rough set has no lamps at all, only a sentence about its light. Only detailed sets have lamps that shine. So "every lamp is an element", as in the prototype, first needs the planning of sets to name its lamps, and old sets to be made again.
- If a new version of the set no longer has a part that a shot changed, that change is dropped and the camera asks for a look.

**Decided:** planning a set names its lamps, each with place, brightness and warmth, so every lamp is an element with an eye of its own. This shot and All shots here are both built.

## 6. What is new in the data

| Data | For | Note |
|---|---|---|
| Changes to parts of the set, on the camera | 4e, section 5 | Frozen with the approval; part of the approval's fingerprint |
| Easing for each mark of a camera path, and for a ready move | 4d | Today one of `linear` and `smooth` for the whole path. Drawn from the time only, as everywhere |
| Seen from, apart from the size, in the plan | Plan | Over the shoulder and point of view no longer count as sizes |
| Shake in the plan | Plan, Camera | `handheld` becomes a still camera with a little shake |
| Left or right for the two corner sides | Camera | |
| What a frame was changed from, and its notes | Frame | Beside `madeFrom`, so that freshness still works |
| Notes and Leave out of a take | Take | Part of the `TakeRequest`; new rows in `TAKE_ROWS` |
| Small pictures of a take | Take | Made once when it arrives |

The project is not released, so old values are converted once and no old path is kept.

**Words for the models, two corrections:**
- The size in the prompt must be measured, as height and movement are. Today a camera moved closer by hand still sends the old size.
- The height in the prompt is the tilt of the camera; the field is its height beside the person. Both must follow one rule.

## 7. Frame

**It answers:** does this look like the film?

Under the picture: name, Compare, Download. Below it the frames of **How it starts** and of **How it ends**, each list closed by a tile **New frame**.

| Control | Place | Work |
|---|---|---|
| Choose a frame | Lists under the picture | ready |
| How it ends: set, leave out | Second list | ready |
| Compare | A line to drag over the picture. With the camera first, then other frames and the sketch | small |
| Download | Under the picture | ready |
| **A frame is selected:** notes on the picture | Click a spot on the picture, write | medium |
| Words for the whole picture, Change it | Panel, with model and cost on the button | medium: no route sends a frame to be changed |
| How it was made | Panel: pictures, model, time, Words sent along, Report for support | ready |
| **New frame is selected:** What should be different, Leave out | Panel | ready |
| Made from | Panel: the pictures, what had no room, Add, and the shot before | ready, the shot before: small |
| The surroundings may vary: Detail the set | In Made from, at the place | ready |
| How many: 1, 2, 4 | Panel | small: one job each, the cost counts for each |
| Import | Panel | ready |
| Make the frame | Main button | ready |
| Approve frame 1, go to the take | Main button, with a frame selected. Covers both lists | ready |

Changing a frame sends the frame itself as the first picture, with what to change and the request to keep the rest. Notes go along as numbers drawn on a copy of it, and in words. Only models that take pictures offer it.

**How it ends** also gets the picture of how it starts, so clothes and walls stay the same.

## 8. Take

**It answers:** is this the take for the film?

Under the picture: play, one picture back or on, time, sound, full screen, Compare, and **Play with 1.1 and 1.3**. Below it the time axis, the moments, the take's pictures, notes and spoken lines, all on the same seconds. Then the takes, closed by **New take**.

| Control | Place | Work |
|---|---|---|
| Play, step, sound, full screen | Under the picture | ready |
| Time axis; click or drag to go there | Above the track | small |
| The take's pictures as a track | Under the axis | small |
| A moment: drag it to where it happens in this take | On the axis. The camera's own moment stays | small: replaces "The moment is here" |
| Spoken lines | Under the track | small |
| Compare | A line to drag: with a take, the frame or the camera. Hear the other | small |
| Play with the shots around it | 1.5 s of the shot before, the take, 1.5 s of the next, on repeat. Uses their chosen takes, else their frames | medium |
| Choose a take | Small pictures | ready |
| Download, Archive | Beside the take's name | ready |
| Archived takes: Restore, Delete | Behind "2 archived" at the end of the row | ready |
| **A take is selected:** Note at 0.8 s | Panel; shows on the track | small |
| For the whole take, Make another take | Panel. Makes a new one from the frame, and says so | small |
| How it was made | Panel: frame, camera's move, model, length, Use the seed again, Words sent along, Report for support | ready |
| **New take is selected:** What should be different, Keep these words for later takes | Panel | ready |
| Leave out | Panel | small |
| Made from, Choose another frame | Panel | ready |
| Spoken in it | Panel: this shot's lines, ticked | small |
| Length, How many | Panel. Says how long the model films and how much of it is used | small |
| Import, Code animation | Panel, as links | ready |
| Make the take | Main button, with model, cost and time | ready |
| It got lost while it was sent | In place of the picture: Look again, It is not there, make it | ready |
| Use take 1, go to shot 1.3 | Main button. Also puts it in the cut | small |

**No video model connected:** the step says so and links to the settings, in place of an empty list. The board says it too, before anybody works through three steps (7.1 of the walkthrough).

Before the first paid take, the limits of Kling, Higgsfield and Veo in `capabilities.ts` must be checked; they are marked as unverified. Only you start real takes.

## 9. Where this differs from the prototype

| Prototype | Here | Why |
|---|---|---|
| Moments only show in Take, and cannot be added anywhere | Added in the timeline of Camera | They belong to the camera and are frozen with its approval, so Take would be too late |
| Plan without a picture is empty | Shows the frame, the camera's picture or the diagram | There is always something to look at, at no cost |
| Plan offers Handheld as a move | A tick, Shake | The same as in Camera |
| Compare and Full screen in the "…" of the camera | Signs on the picture | The same as in Frame and Take |
| Open the 3D set and Add to the set in two places | Once: in the tools, and in the list's plus | One place for each thing |
| No thumbs anywhere | They stay, under the picture | They collect the examples that models are tested with (`evalDataset.ts`) |

## 10. Phone, Nodes, and how it is built

**Phone.** Same steps, one column: picture, its bar, lists, panel, main button at the bottom. Camera shows the camera's picture large; the set and the list are sheets. People and things are moved in the set from above. Parts of the set are not changed on a phone. Recording by turning the phone stays.

**Nodes** keeps its own camera panel. Both share the camera's draft, so Nodes must show and keep what is new, even where it has no control for it.

**In the code**
- `RoomLayout` keeps the idea of slots, for both wide and phone, with new ones. The steps never place anything over the picture by themselves.
- The camera's draft, its saving and approval (`useCameraDraft`, `useCameraActions`) stay. Dial, modes, map and Fine control are deleted when their replacement works, in the same slice.
- The set and the camera's picture are drawn by one renderer in two areas, not by two 3D views. A heavy set is drawn twice per picture, so its speed is measured in the first Camera slice, before the rest is built on it.
- The pictures of the choices are drawn when a field opens, one after the other, and kept until the shot changes.

**Order.** Each slice works by itself, replaces what it makes unnecessary, and is shown to you before the next.

| # | Slice | Size |
|---|---|---|
| 1 | Shared frame, and Plan. **Built** | medium |
| 2 | Plan: Other ways to film it. **Built** | small |
| 3 | Frame: panel by selection, lists, Compare, How many, Change it. **Built** | medium |
| 4 | Take: time axis, notes, New take, Play with the shots around it | medium |
| 5 | Camera: set, picture, list, tools and panel with what the app stores today. Measure the speed first | large |
| 6 | Camera: timeline, easing, Update the plan, corrected words for the models | medium |
| 7 | Camera: recording | medium |
| 8 | Camera: parts of the set, for this shot and for all shots here | large |
| 9 | Camera: separate lamps, from the planning of the set to the panel | large |

Until slice 5 the Camera step keeps today's controls inside the new frame.

**Tests.** Rules (the set as a camera sees it, easing, the words, which warning comes first) get unit tests. The browser tests of the shot room, camera, plan and frame, take and phone are rewritten with their slice. Pictures and videos come from the mock providers.

## 11. Every row of the inventory

"Same" means the same action, in the new place given above.

| Rows | Where |
|---|---|
| T1, T3, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17 | Section 2, top bar |
| T4 | Section 2, scene settings |
| T2, T18, T19 | Gone. Other shots: section 2 and the script in Plan |
| T20, T21 | 4h, and section 2 |
| S1, S2, S3, S4, S5, S7, S8, S9 | Section 2, scene settings |
| S6 | Leaves the shot view: Edit, and the scene's card |
| P1, P2, P3, P4, P5, P6, P7, P9, P12 | Section 3 |
| P8 | Camera, Lens |
| P10 | Gone as a field; changed in Camera by turning or moving the person |
| P11 | Transition: Edit. Picture shape: the film's settings |
| P13, P15, P16, P17, P18, P22 | Section 3, picture |
| P14 | Gone: one kind of sketch |
| P19 | 4c and 4h, Start from the sketch |
| P20, F14, K22 | Stay under the picture (section 9) |
| P21, F15, F13 | How it was made, in the panel. Download under the picture |
| P23 | Gone: a sketch never outdates anything. Updating the plan says that the sketch is older |
| P24, P25 | Section 2, warnings; 4d, Update the plan |
| P26 | Section 3, main button |
| W1, W2, W4, W5, W6, W7, W8 | 4h |
| W3 | Gone: happens by itself |
| C1, C2, C3, C4, C5, C6, C11, C12, C13, C15 | 4d |
| C7, C8 | 4c, and the keys in section 2 |
| C9, C10 | 4b, From above and From the side |
| C14 | The film's settings |
| C16 | 4b, Names and Thirds |
| M1, M2, M3, M4, M5, M9, M14 | 4d |
| M6, M7, M8, M10 | 4g |
| M11, M12, M13, M17 | 4f and 4d, a mark selected |
| M15, M16 | 4f Draw, and the handles in the set |
| M18 | 4c |
| M19 | 4f. Take shows them and says where they really happen |
| O1, O2, O14, O15 | 4a |
| O3, O6, O7, O8, O9, O10, O11, O16, O17 | 4e, and the handles in the set |
| O4, O5, O13 | 4f |
| O12 | Gone |
| O18, L10 | Section 2, warnings |
| O19 | 4a, the eye; section 5 |
| L1, L2, L3, L4, L5, L6, L7, L8, L9 | 4e |
| L11 | Gone: no lights of one's own |
| V1, V2 | 4d; Try another beside the main button |
| V3, V4, V10, V11 | 4c |
| V5, V7 | 4b |
| V6, V8, V9 | Stay with the 3D set itself |
| V12, V13, V14 | Main button; section 2; 4h |
| N1, N3, N5, N6, N8, N9, N10, N11 | Section 2, warnings |
| N2 | 4h |
| N4 | Gone: the picture shows it |
| N7 | 4d, Which camera, with Compare in 4c |
| F1, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12, F20, F21, F22 | Section 7 |
| F16 | Gone: choose another frame, or Undo |
| F17, F18, F19 | Section 2, warnings |
| K1 | Gone: change it in Plan |
| K2, K3, K4, K5, K6, K7, K8, K9, K10, K11, K13, K14, K15, K16, K17, K18, K20, K21, K24 | Section 8 |
| K12 | Section 8. Rename is gone |
| K19 | Same window, opened from New take |
| K23 | Section 2, warnings |
| H1 | Gone with the list of shots; the arrow beside the name has them |
| H2 | In the menu beside the name |
| H3 | Section 10, the set from above |
| H4, H5 | 4g, on a phone |

## 12. Decided on 2027-01-02

1. **Order:** Camera comes last. Plan, Frame and Take first.
2. **Lamps:** sets get separate lamps. Planning a set names them, and each is an element of its own in Camera. Old sets need not be kept.
3. **Thumbs up and down stay**, on sketches, frames and takes, as today.
4. **Parts of the set** may be changed from a shot, for this shot or for all shots here. The rule of 30 December no longer counts, and existing projects need no care.
5. **Changing a frame** is built without a trial: picture models do this well.

**Who does what:** agy and Codex build and review, never both on the same job; Claude reviews at the end of each step. How, and the state of the work: [handover](../../handover/README.md).
