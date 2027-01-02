# Every action and field of the shot view

Read from the code of the real app on 2027-01-02. Belongs to package B of [walkthrough-floor-9.md](walkthrough-floor-9.md) and to the [prototype](prototypes/shot-editor/NOTES.md).

- **Now** says how the real app shows it, and when.
- **Goes to** is the place in the new editor. Sections and removals were agreed on 2027-01-02.
- **Proto** says how round 3 of the prototype has it:
  - **yes**: it can be used. What a model makes is acted out with example pictures.
  - **shown**: it has its place, but only says what the app would do, or changes nothing in the picture.
  - **state**: choose it under "Show a state" in the bar at the top.
  - **elsewhere**: it moves out of the shot view. **dropped**: it goes away.

Sections of the new editor: **Top bar**, **Icon bar** (over the set), **Timeline**, **Panel** (the list "In this shot" and, under it, the fields of whatever is selected), **Strip** (all shots), **More** (the "…" menu), **Problems** (the one warning icon). Plan, Camera, Frame and Take stay the four steps.

## 1. Around the steps

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| T1 | All shots (back to the board) | Button, header left. Also Escape | Top bar, same | shown |
| T2 | Open a scene or shot on the film map | Bars above the header, not on a phone | Drop: the strip now shows the whole film | dropped |
| T3 | Scene name, opens the scene's settings | Button with arrow, panel under the header (section 2) | Top bar, same | yes |
| T4 | Version of the scene, or of its Previs | Pill beside the scene name, only in Plan and Camera | More of the scene. Rarely used and easy to mix up with camera versions | yes |
| T5 | Previous shot, next shot | Arrows in the header, and the arrow keys | Strip, arrows at its ends. Keys stay | yes |
| T6 | Shot name, opens its menu | Number and name with arrow, header middle | Top bar, same | yes |
| T7 | Rename the shot | Title menu, then a text field | Click the name itself | yes |
| T8 | Add a shot after | Title menu | Strip, a plus between two shots, and the title menu | yes |
| T9 | Add an alternate angle (by kind) | Title menu, submenu | Title menu, same | yes |
| T10 | Duplicate the shot | Title menu | Title menu, same | yes |
| T11 | Delete the shot | Title menu, asks first. Off for the only shot | Title menu, same | yes |
| T12 | Choose between angles, "Use in film" | Title menu, only with several angles | Title menu, and a small count on the card in the strip | yes |
| T13 | Plan, Camera, Frame, Take | Tabs, header right. Tick, amber dot or dimmed with a reason | Top bar, same, with the ticks | yes |
| T14 | Undo | "…" of Camera and "…" of the sketch; a second Undo only for the path, in Fine control | Top bar, one Undo for every step | yes |
| T15 | Redo | Not in the shot view | Top bar | yes |
| T16 | Ask AI | Icon, header right | Top bar, same | shown |
| T17 | Save state: Retry, Use the saved version, Keep mine | Line under the header, only when a save failed | Top bar, same. Package A already calms it | state |
| T18 | Shots of this scene | Small pictures at the foot, name only as tooltip | Strip, full width, whole film, names on the cards | yes |
| T19 | "Next waiting" card | Under the main button in every step | Drop, as you asked. The strip marks what waits | dropped |
| T20 | Plan the shots | Only for a scene without shots | Same | shown |
| T21 | Make its frame, Set up the camera | Only when Frame or Take is opened too early | Same place, one sentence and one button | yes |

## 2. The scene's settings (opened from the scene name)
These belong to the scene, not to the shot. Proposal: they stay behind the scene name.

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| S1 | Place and time, Edit in script, open the place | Read-only, with links | Same | shown |
| S2 | Starts with, Use from previous scene | Text area and a button | Same | yes |
| S3 | Ends with | Text area | Same | yes |
| S4 | Weather | Text field | Same | yes |
| S5 | Lamps (add, remove) | Chips | Same. Lamps of the set are also lights in the Panel, so link the two | yes |
| S6 | Sound: add, name, generate, choose a take, play, type, loop, gain, fades, trims, rename, delete | Folded list with its own editor | Edit step and the scene card. Too much for a shot | elsewhere |
| S7 | Target length | Number | Same | yes |
| S8 | Look changes: Change the look, one row per part, remove | Folded fields | Same | yes |
| S9 | Notes | Text area | Same | yes |

## 3. Plan

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| P1 | What we see | Text area, 2000 letters | Panel, first field | yes |
| P2 | In this shot: tick people and things | Rows with picture, link and checkbox | Panel, same list as in Camera, so a person is added in one place | yes |
| P3 | Add a person or thing | Button under the rows | Panel, plus beside "In this shot" | yes |
| P4 | Where: find, choose, new place | Search field with pictures | Panel, second field | yes |
| P5 | Shot type | List: sizes, and also over the shoulder, point of view, detail, two people | Panel, as Size. Over the shoulder and point of view become Side | yes |
| P6 | Seconds | Number with − and + | Panel, and the end of the Timeline can be dragged | yes |
| P7 | Notes | Text area, optional | Panel, folded | yes |
| P8 | Lens (planned) | **No field.** It only shows up in "the plan changed" | Panel, a field | yes |
| P9 | Camera move (planned) | **No field**, as above | Panel, a field | yes |
| P10 | Look, where they look, direction of travel (planned) | **No fields**, as above. They still steer the camera | Panel, folded "More for the camera" | yes |
| P11 | Transition, picture shape (planned) | **No fields**. Set by the AI or for the whole scene | Transition to Edit, shape to the film's settings | elsewhere |
| P12 | Lines from the script | Read-only, under the picture | Same | yes |
| P13 | Make a sketch, Make another, model and cost | Button on the picture | Panel, group Sketch | yes |
| P14 | Sketch or film picture, as style | Hidden in the sketch's "…" menu | Beside Make a sketch | yes |
| P15 | Draw: Thin, Thick, Undo, Clear, Trace the old sketch, Save, Cancel | Bar on the picture | Panel, group Sketch. The pad keeps its own bar | yes |
| P16 | Import a sketch | Button on the picture | Panel, group Sketch | shown |
| P17 | Previous, next sketch | "Sketch 2 of 3" on the picture | Same | yes |
| P18 | Compare with a camera or sketch | Button on the picture, then two pictures side by side | One Compare for all steps, on the picture | yes |
| P19 | Use this framing | AI button on the picture, makes a new camera | Camera step, as "Start from the sketch" | yes |
| P20 | Rate the sketch | Thumbs under the picture | Same | yes |
| P21 | How it was made | "…" of the sketch | More | shown |
| P22 | Cancel, Try again | While making, or after a failure | Same | state |
| P23 | Old sketch after a plan change | Note beside the version | Problems | yes |
| P24 | The camera shows the old plan: Update, Keep | Warning icon | Problems. Each changed field also shows "Plan: 50 mm", one press takes it | yes |
| P25 | A line needs more time: Make it N seconds, Keep | Warning icon | Problems, and a mark on the Timeline | yes |
| P26 | Go to the camera, or Go to the frame | Main button | Same | yes |

## 4. Camera

**Settled 2027-01-02: design A, in the set.** The fields were checked against the code; decisions and what the app can already do are in `prototypes/shot-editor/NOTES.md`, "Camera step". Where a row below differs, the notes count: lights of one's own are dropped, each lamp of the set is an element of its own (L4, L11), the film camera (C14) belongs to the film, moments (M19) are only in Take.

### 4a. Before there is a camera

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| W1 | Set up the camera | Button over the picture | Same | yes |
| W2 | Make the 3D set of the place, model and cost | Button over the picture, when there is none | Same | yes |
| W3 | Then set up this camera | While the set is being made | Drop: do it by itself | dropped |
| W4 | Choose a place | When the shot has none | Same | yes |
| W5 | Set it up myself | Second button, on a plain floor | Same | yes |
| W6 | No camera needed | Quiet button under the main one | More | yes |
| W7 | Set one up after all | For a shot without a camera | Same | yes |
| W8 | Cancel, Try again | While making, or after a failure | Same | state |

### 4b. Framing
Today this is spread over six modes and Fine control. Proposal: no modes. Select the camera and all of it is in the Panel; drag it in the set for the rest.

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| C1 | Size (Very close to Very wide) | Mode "How close", slider on the picture | Panel, Size slider with the plan marked | yes |
| C2 | Lens (24, 35, 50, 85 mm) | Chips in "How close", and again as a longer list in Fine control | Panel, Lens, with Custom | yes |
| C3 | Goes around whom | Chips in "Which side", with more than one thing in the shot | Panel, "Keeps in view" | yes |
| C4 | Side: right, in front, front corner, left, back corner, behind | Mode "Which side", slider | Panel, Side | yes |
| C5 | Over the shoulder, someone's eyes | Last stops of the same slider | Panel, Side | yes |
| C6 | Height (Low, Eye level, High, Overhead) | Mode "How high", slider | Panel, Height | yes |
| C7 | Drag the picture to look around | On the picture, always | Icon bar: Look around, Go around, Slide | yes |
| C8 | Move with arrow keys, W A S D, Q and E, Shift | On the picture, only said in a hint | Same keys while the camera's picture is large. In the set, W and E mean Move and Turn: **clash to settle** | yes |
| C9 | Drag the camera on the map | Map in the panel, in every mode | Drag it in the set itself. The map becomes the view from above, for finding and selecting | yes |
| C10 | Camera seen from the side | Small drawing in "How high" | Icon bar, view from the side | yes |
| C11 | Exact place: sideways, height, forward | Fine control | Panel, X Y Z | yes |
| C12 | Exact turn and tilt | Fine control | Panel, under X Y Z, or drag the point it looks at | yes |
| C13 | Lean | Fine control | Panel, folded "More" | yes |
| C14 | Film camera | Fine control | Panel, folded "More" | yes |
| C15 | Background blur | Fine control | Panel. It changes the picture much, so not folded | shown |
| C16 | Show names, show thirds | Switches in Fine control | Icon bar, one View button | yes |

### 4c. Movement and time

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| M1 | Ready move: still, push in, pull back, turn, look up or down, rise, sink, go around, follow, handheld | Chips in "Movement" | Panel, Movement. Always there, with "Custom path" once the camera has its own | yes |
| M2 | How far: a little, some, a lot | Chips, for moves that have a distance | Panel, under Movement | yes |
| M3 | Handheld | One of the moves, so never together with another | Panel, its own switch. **New: needs work in the real camera** | yes |
| M4 | Use a simple move | Link in three places | Panel: choose any ready move | yes |
| M5 | Seconds of this camera | Number in "Movement". Separate from the plan's Seconds | Timeline, its end. **Show when it differs from the plan** | yes |
| M6 | Record a move, Record again | Round button on the picture | Timeline, a red button on the camera's row | yes |
| M7 | Stop and keep it, Stop and throw away | While recording | Same | yes |
| M8 | Recording interrupted: Use it, Throw it away | Warning icon | Problems | state |
| M9 | In words | Read-only text about the path | Panel, under Movement | yes |
| M10 | Make it smoother | Button in "Movement", and "Smoother" in Fine control | Panel, once, only for a custom path | yes |
| M11 | Points on the path: go to, add, take out | Chips of seconds in Fine control | Timeline marks. Add and remove there | yes |
| M12 | Time and lens of one point | Numbers in Fine control | Drag the mark. Lens in the Panel, with "counts for" | yes |
| M13 | A change counts for the whole move, or only here | Does not exist | Panel | yes |
| M14 | Speed between points: steady, slows down | List in Fine control | Panel, for a custom path | yes |
| M15 | Draw the path from above, It looks at | Fine control, seen from above | Icon bar, Draw path, for the camera only | yes |
| M16 | Move a point, move where it looks | Fine control, seen from above | Drag it in the set | yes |
| M17 | Play, pause, to the start, to the end, time | Bar under the picture | Timeline. Start and end as Home and End keys | yes |
| M18 | Full screen | Bar under the picture | Icon bar, last | yes |
| M19 | Moments to hit: add, name, delete | Folded in Fine control | Timeline, a row of its own. The take step uses these marks too | yes |

### 4d. People and things
Today there are four ways: chips, steps on the picture, the map, and "in numbers" in Fine control. Proposal: select the person in the set or the list, one set of fields.

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| O1 | Choose who or what | Chips in "People", a list in Fine control, or the map | Click it in the set or the list | yes |
| O2 | Find in a long list | Fine control, over six things | Panel, over the list | yes |
| O3 | Put them somewhere | Drag on the map | Move handle in the set | yes |
| O4 | Steps: choose, add, take out | Stops on the picture | Timeline marks | yes |
| O5 | When a step is done | Number | Drag the mark | yes |
| O6 | Walks, stands, sits, crouches, kneels, lies | Chips | Panel, Posture. Walking comes from two marks in different places | yes |
| O7 | Looks at somebody, or nobody | Chips | Panel, Turns to | yes |
| O8 | Exact place of each step | Numbers in Fine control | Panel, X Y Z | yes |
| O9 | Name | Text in Fine control | Panel, click the name | yes |
| O10 | Represents (which person or thing of the film) | List in Fine control | Panel, only for one added by hand | yes |
| O11 | Body: person, four legs | List in Fine control | Panel, folded "More" | shown |
| O12 | Named positions: add, name, X Y Z, remove | Folded in Fine control | Drop, or ask who uses it | dropped |
| O13 | Start mark, end mark, destination | Folded in Fine control, for things without steps | Timeline marks, the same as for people | yes |
| O14 | Add a person, add a thing | In "People" and again in Fine control | Panel, plus beside the list: person, thing, light | yes |
| O15 | Take somebody out | In "People", and "Remove" in Fine control | Panel, in the list row, with Put back | yes |
| O16 | Use the scene's position, or the previous one | Button in Fine control | Panel, "Reset" | yes |
| O17 | Only this shot, or all shots here | Chips, checkbox and text, in two places | Panel, "Counts for" | yes |
| O18 | This changes N approved cameras: Every shot, Only this shot, Discard | Beside the main button | Same | yes |
| O19 | Take a wall out for this shot | Does not exist | Panel and the alert in the set | yes |

### 4e. Light

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| L1 | Mood: Studio, Golden hour, Night, Daylight, Overcast | Mode "Light", slider on the picture | Panel, a row "Light" in the list that stands for the whole mood | yes |
| L2 | Warm to cool | Slider, for the whole shot | Panel, of the mood and of each light | yes |
| L3 | Soft to strong | Slider, for the whole shot | Panel, of the mood | yes |
| L4 | Lamps in the set: as built, on, off | Chips, all lamps at once | Panel, an eye on each light | yes |
| L5 | Sun: on, direction, height | Folded "Sun and shadows"; direction also on the map | Panel, when Sun is selected. Draggable in the set | yes |
| L6 | Shadow edges: soft, hard | Folded | Panel, with the sun | yes |
| L7 | What gives the light | Text, folded | Panel, folded. It only goes into the words for the model | yes |
| L8 | Use the default light | Folded | Panel, "Reset" | yes |
| L9 | Change for all shots here, or only this shot | Chips | Panel, "Counts for" | yes |
| L10 | Changes N approved cameras: Change them, Discard | In the panel | Beside the main button, the same as for people | yes |
| L11 | Lights of one's own: add, move, brightness, remove | Does not exist. The app has one mood per camera | Panel and set. **New: needs work in the real app** | yes |

### 4f. Versions, set and approval

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| V1 | Previous, next camera; "Camera 2 is approved" | "Camera 1 of 2" on the picture | Same | yes |
| V2 | Try another camera (a copy) | "…" menu | Beside the version, as a plus | yes |
| V3 | Start again from the plan | "…" menu | More | yes |
| V4 | Compare with the sketch, another camera or the shot before | Seventh mode | One Compare for all steps | yes |
| V5 | Open the 3D set | "…" menu and some warnings | More. Most of it is not needed once the editor shows the set itself | shown |
| V6 | In the 3D set: orbit, walk, fly, lens, height, frame, people, names | Own window | Drop from the shot view, stays with the place | elsewhere |
| V7 | In the 3D set: Use as shot camera, Add key here | Own window | Icon bar: "Camera from this view" | yes |
| V8 | In the 3D set: save, rename and delete views | Own window | Stays with the place | elsewhere |
| V9 | In the 3D set: lock or rebuild a part | Own window, detailed sets only | Stays with the place | elsewhere |
| V10 | Take its pictures again | "…" menu, when approved | More | shown |
| V11 | Take back approval | "…" menu | More | yes |
| V12 | Approve, go to the frame | Main button | Same | yes |
| V13 | Retry after a failed save, approval or move clip | Line beside the main button | Same | state |
| V14 | Try the 3D view again | On the picture, after a failure | Same | state |

### 4g. Warnings of the camera
All behind one icon today, each with its buttons. Proposal: the same list under Problems, and what has a place is also marked in the set or on the Timeline.

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| N1 | Not in the 3D set: Place it in the set | Must be fixed | Problems | yes |
| N2 | No set yet: Choose a place, Make the 3D set | Good to know | Problems | yes |
| N3 | In a wall or a thing: Move it out | Must be fixed | In the set, with the two ways out | yes |
| N4 | Somebody is out of the picture: Go to N s, Follow | Can wait | Problems, and a mark on the Timeline | yes |
| N5 | A moment after the end: Move to the end | Must be fixed | Timeline | yes |
| N6 | The plan changed: Update the camera, Keep | Can wait | Problems | yes |
| N7 | Camera N follows the new plan: Compare, Go back | Good to know | Problems | yes |
| N8 | The 3D set changed: Keep, Check, Update, Open the set | Can wait | Problems | state |
| N9 | The scene changed: Keep camera | Can wait | Problems | state |
| N10 | The set lacks something: Extend the set (what does it need?), Change the shot | Can wait | Problems. Also "Add to the set" in the list | state |
| N11 | Somebody has no place: Put them here, Leave them out | Can wait | In the list, on their row | state |

## 5. Frame

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| F1 | How it starts, How it ends | Two tabs on the picture | Same | yes |
| F2 | Set how it ends, Remove | Beside the tabs | Same | yes |
| F3 | Compare | Beside the tabs | One Compare for all steps | yes |
| F4 | Import | Beside the tabs | More | shown |
| F5 | Frame 1 of 3, list with pictures and words | On the picture | Same | yes |
| F6 | What should be different? | Text area. **It makes a new picture with these words**, it does not edit this one | Two groups: "Change this frame" keeps the rest, "Try another" starts anew. **Editing a frame is new: needs a model that can do it** | yes |
| F7 | Leave out | Text area, always open | Folded, with an example, such as "no text, no extra people" | yes |
| F8 | Made from: tiles, See all | Small pictures in the panel | Folded to one line, "Made from camera 1, Mara, lift car" | yes |
| F9 | Add a picture, Change the pictures (up to 2) | Button, opens a picker over the picture | In "Made from" | yes |
| F10 | Model and cost | List in the panel | On the button that makes it | yes |
| F11 | Make the frame, Make another | Main button, or second button | Same | yes |
| F12 | What the model gets, Copy all, exact words | Over the picture, from See all | Same | yes |
| F13 | What this frame was sent | "…" menu | More | yes |
| F14 | Rate the frame | Thumbs under the picture | Same | yes |
| F15 | Download, How it was made, Report for support | "…" menu | More | shown |
| F16 | Take back approval | "…" menu | More | yes |
| F17 | Old frame: Make it again, Keep | Warning icon | Problems | yes |
| F18 | The film look contradicts itself: Open the look, Approve anyway | Warning icon and main button | Problems | state |
| F19 | No end view yet: Go to the camera, Leave out the end frame | Warning icon and main button | Problems | yes |
| F20 | Cancel, Try again | While making, or after a failure | Same | state |
| F21 | Approve, go to the take (both frames together) | Main button | Same | yes |
| F22 | Detail the set | Not in the shot view | A card "Surroundings", once per place | shown |

## 6. Take

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| K1 | What happens? | Text area, sent with every take | Panel, first field | yes |
| K2 | What should be different? | Text area, only for the next take | Same wording as in Frame | yes |
| K3 | Words for every take: Add, Change, Done | Link under the field above | Panel, folded | yes |
| K4 | Timed into this take: lines, sounds, pauses | Checkboxes | Timeline, a row with the lines | yes |
| K5 | Made from: tiles, See all | Small pictures in the panel | Folded to one line, as in Frame | yes |
| K6 | Picture it starts from | List, only if the model allows another | In "Made from" | yes |
| K7 | Model, cost, how long it takes | List in the panel | On the button that makes it | yes |
| K8 | Seed, Clear | Number, only for some models | Panel, folded "More" | yes |
| K9 | Make the take, Make another take | Main or second button | Same | yes |
| K10 | Cancel, Try again, "It is not there, make it" | While making, or after a failure | Same | state |
| K11 | Take 2 of 3, list | On the picture | Same | yes |
| K12 | In the list: Use in the film, Rename, Download, Archive, Restore, Delete, show archived | Each row and its "…" menu | Same | yes |
| K13 | Play, pause, one frame back or on, time, sound, full screen | Bar under the picture | Timeline, the same one as in Camera | yes |
| K14 | Go to a moment | Names over the time | Timeline marks | yes |
| K15 | "The moment is here" | Button on the picture, only if moments were set | Timeline: drag the mark | yes |
| K16 | Compare with a take, the frame or the camera; Hear the other | Button on the picture | One Compare for all steps | yes |
| K17 | Import | Button on the picture | More | shown |
| K18 | Code animation, Open it, Make a take with a model instead | Button on the picture, then in the panel | More | shown |
| K19 | In the code animation: parameters, preview, render, Close | Own window | Same | shown |
| K20 | Put it in the cut | "…" menu | More | shown |
| K21 | What this take was sent, Download, Archive, How it was made, Report for support | "…" menu | More | shown |
| K22 | Rate the take | Thumbs under the picture | Same | yes |
| K23 | Old take: Make it again, Keep. Old frame: Go to the frame, Keep. Old camera: Go to the camera | Warning icon | Problems | yes |
| K24 | Use take N, go to the next shot | Main button | Same | yes |

## 7. Only on a phone

| No. | Action or field | Now | Goes to | Proto |
|---|---|---|---|---|
| H1 | Shots of the scene | Sheet, from the shot's name | Same | yes |
| H2 | Find | Title menu | Same | yes |
| H3 | From above | Button beside the modes; puts the map in place of the picture | The editor needs a phone form of its own | yes |
| H4 | Record with: Turn the phone, Fingers only | Two buttons under the record button, and a question the first time | Same | shown |
| H5 | Walk, Stop and keep it, Stop and throw away | Over the full-screen picture | Same | yes |

## What stands out

1. **The plan has hidden fields.** Planned lens, camera move, look, where they look and direction steer the camera, but the shot view has no field for them. The node workspace only shows them as text.
2. **The same thing in several places.** Lens twice, steps and places of people four ways, smoother twice, "Use a simple move" three times, adding a person twice, Compare in all four steps.
3. **Two lengths.** The plan and the camera each have Seconds, and nothing says so.
4. **The prototype promises things the app cannot do yet:** lights of one's own, Handheld together with another move, a change that counts only for one moment in this simple form, taking a wall out for one shot, and changing a frame while keeping the rest.
5. **Settled in round 3:** W and E mean Move and Turn in the set, and move the camera while its picture is large or a move is recorded. The length of the camera shows the plan's length beside it on the timeline when the two differ.
