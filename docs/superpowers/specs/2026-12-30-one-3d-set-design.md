# One 3D set per location

Status: **built**, 2026-12-31, in the order of the [roadmap](../plans/2026-12-30-shots-and-3d-set-roadmap.md). Where this differs from `flow-redesign.md` or `linear-direction-and-shot-room.md`, this document wins.

**Tried with real models and decided on 2026-12-31** ([numbers](../plans/2026-12-30-p9-model-tests.md)):

- **Dropped: the location's picture for the 3D set.** Over four locations with two pairs each, sets made after the picture won four pairs and lost four, and most pairs looked alike. They needed about as many attempts. Only rough sets were compared, so whether the picture helps the materials of a detailed set was not tried.
- **Kept: "Use this framing"**, by the narrowest margin (see [Sketches](#sketches)).

**Known limits:** a camera that waits for a set does not go on by itself after the server was restarted. A camera inside a car that films somebody always sits about 0.75 m in front of their face.

The screens come from the canvas [Shots, from plan to take](https://claude.ai/artifact/6F1vxTVrE9GcQLEdzbH24b). This document decides how the 3D, the data and the rules behind them work. "Changes to the canvas" lists where the two differ.

**The rule:** a location has one 3D set, and every shot there is filmed inside it. A shot never invents its own scenery.

## Why

Before this work, two planners invented the same space:

| Planner | Makes | Code |
|---|---|---|
| 3D place | Boxes for a whole location, checked by code, then an optional detailed build | `placePlan/`, `placeBuild/` |
| Shot layout | A rough set, people and a camera, separately for each shot | `generatePrevisLayout` in `previsBatch.ts` |

They met only through "Stage in …" inside a shot. "Set up cameras" used the second planner even when the location had a 3D place.

## The flow

1. Idea, Story, Treatment, Script.
2. **Location and cast pictures.** What each place looks like.
3. **Plan shots.** Text, with a diagram drawn from it and an optional sketch.
4. **3D set** for each location, made from its description and all shots planned there.
5. For each shot: **Camera, Frame, Take**.
6. Edit.

The look comes before the shots, so they are planned for a real place. The 3D layout comes after them, so the set has the doors, distances and sightlines they need.

The set is not a step of a shot. It is made and opened from its location. Detail can be added at any time after step 4.

## Who owns what

| Owner | Holds |
|---|---|
| **Location** | Its pictures and its 3D set |
| **3D set** | Everything fixed: ground, roads, buildings, walls, doors, fixed furniture. It has versions, each rough or detailed |
| **Scene, per location** | Light, and where people and movable props start |
| **Shot** | Its plan, and one or more cameras |
| **Camera** | The camera itself, people, animals, vehicles, the props it moves, and its own light if it has one |
| **Approved camera** | A frozen copy of all of the above, with the set's version |

Two locations can share one set, as they can today.

**Every set has a plan:** the list of its objects with position, size, turn, whether they are solid, and what they are. Cameras are planned and checked against it, so it is kept in step with every version, detailed ones included. A 3D place without a plan (one posted straight to the API) cannot hold cameras until it is planned.

The Previs record stays in the data, because variants, light per location and undo depend on it. It stops holding fixed scenery.

## Making the set

**Input:** the descriptions of its locations, the script scenes and planned shots there, and the film's look. The locations' pictures are not used: a test showed no gain.

- The planner keeps placing a **test camera** for every planned shot. Test cameras prove that the shots can be filmed there and give the detailed build its views. They are not the shots' own cameras.
- The rough set is plain boxes. **Add detail** builds the same layout properly.

**When it is made:** only after a button that names it. Planning allows six attempts of up to ten minutes each, so looking around must never start it. It runs in the background, and the user can leave or cancel.

- From the location: "Make the 3D set".
- From a shot's Camera, when its location has none: "Make the 3D set of Ferry cabin". The shot's camera follows by itself.
- From "Set up cameras" on a scene: "Makes the 3D set of Harbour Street, then 6 cameras".

**When it fails:** the shots at that location wait, with the reason and Retry. Shots at other locations go on. Nothing falls back to invented scenery.

**Without a set:** "Set it up myself" opens Camera on a plain floor, so a failed set never stops the user. The camera and the frames made from it say "No set yet". Once the set exists, that camera must be placed in it and approved again. It never counts as "still fits", because its positions belong to no set.

### Shots planned later

A new shot gets a camera in the existing set. The set does not change by itself.

If the shot needs something the set lacks, its camera shows "Needs a pier, which this set does not have", with two choices:

- **Extend the set.** Adds objects. Code rejects an extension that moves, resizes or removes an existing one. The app lists the approved cameras it could affect first.
- **Change the shot.**

**Change the set** remains for deliberate redesign. It can move things and says how many approved cameras it affects.

## Camera

**Opening Camera** sets up the shot by itself when its location has a set and the shot has no camera yet. Only opening it on purpose does this. Passing through with Next or the filmstrip starts nothing. "Set up cameras" on a scene does the same for all its shots.

One planning call per shot places people, animals, vehicles, movable props and the camera. It replaced the scenery part of the old shot layout and kept the rest: vehicles, birds, mounted cameras, POV, the camera solver and all manual editing.

**It receives:**

- The set's objects with position, size, turn and whether they are solid.
- The shot's plan, and people's positions at the end of the previous shot there.
- The set's test camera for this shot, if there is one, as a suggestion. While the shot is still what the set was planned from, and the test camera works as well, code uses it as it is. "Use this framing" leaves it out.

It receives a sketch only through "Use this framing" (see [Sketches](#sketches)).

**It may not add fixed things.** The kind of object alone does not say whose it is, so each item says what it is attached to, and code applies these rules:

- Buildings, roads, bridges and barriers are always the set's.
- Walls and doors are the set's, unless attached to a vehicle in the shot (a cockpit, a train carriage).
- Tables, chairs and props may be the shot's. One that stands where the set already has the same thing is dropped.

What is dropped is recorded as "missing from the set", unless the set already has it. Doors in the set do not open in 3D in this version. The shot's words carry that to the frame and take.

**Code then checks the solved move against the set:**

- The camera is never inside something solid.
- Feet stand on a surface, and nobody walks through a wall.
- The main person is visible, unless the plan asks for something to hide them.

A person the plan gives no place is left out, and the camera asks: "Tomas has no place yet", with a suggested spot or Leave him out.

One retry gets the list of problems. What is left is shown on the camera picture:

- **Must be fixed before approval:** the camera is inside something solid. Today's checks that block approval stay.
- **Warning only:** feet, walls and a hidden person. The user may approve anyway.

**Shots without a location** use the same plain floor, with a link to choose a place.

**Shots that need no camera** are those marked so, and static Inserts and extreme close-ups. One rule decides this, for new and existing shots alike, before locations are grouped and sets are made. They never cause a set to be made. Setting up a camera for one by hand brings it back in.

**Movable props are drawn inside a set**, and the vehicle or head that carries the camera is hidden there too. `hideSet` is gone.

### Several cameras per shot

A shot can have several cameras to choose from ("Camera 2 of 3"). Before, a second one meant branching the Previs of the whole scene.

- `PrevisShot` holds a list of cameras and the id of the one in use. Each camera has its own id, location, set version, people and props, marks, length, light if it has its own, and approval.
- At most one camera of a shot is approved. Approving another takes the approval from the first.
- Every frame and take records the camera it came from. One made from another camera than the approved one is shown as older, with Make it again or Keep it. It is never deleted.
- Making a camera again adds a new one. It never overwrites.
- Previs variants stay, for a different version of the whole scene.
- Undo treats adding, choosing and approving a camera as one step each.

**When the plan changes** after a camera is made, the app says what changed and offers **Update the camera**, which adds a new one, or **Keep camera 2**, which also keeps its approval.

**When Where changes** from one location to another and the shot has a camera somebody worked on or approved, the app asks first. The old camera stays in the list, marked with its old place, and cannot be used for the new one. If the shot moves back, it can be used again after the usual recheck. A camera made while the shot had no location can be used anywhere, without a question.

### Light

Light belongs to the scene at that location, so night in one scene never changes day in another. The Light control always says what it changes:

- **All shots here** is the default. It says how many approved cameras it affects, because light is part of what was approved. Cameras with their own light do not change.
- **Only this shot** is stored on the camera. All other light is kept per place.

## Sketches

| Picture | Role | Made by |
|---|---|---|
| **Diagram** | Default for every shot, follows its fields | Code, instant, free |
| **AI sketch** | On request, for a shot the diagram cannot explain | Image model |
| **Draw or Import** | For a framing the user already has in mind | The user |

The diagram shows until there is a sketch, labelled "Diagram", with Make a sketch, Draw and Import beside it. It is not a sketch version: it is not counted in "Sketch 1 of 2", cannot be rated and is not draggable.

**A sketch is only for comparing.** Compare puts it beside the camera or the frame. It never moves a camera that is there, never changes the set and is never sent as a frame or a take's start image. Making, changing or picking a sketch never outdates an approval.

**"Use this framing"** on a sketch makes a new camera from it. It works for drawn and imported sketches too, is a button that says why when it cannot be used (no 3D set yet, for example), never runs by itself and never replaces a camera. Its model must take pictures, which today means Codex. It was kept after a test with ten shots, where seven cameras were closer to the sketch than those made without it. Three of the seven were won only in a second look that was not fully blind.

## Frame and take

At most four pictures go to a frame. They are filled in this order until there is no room:

1. The camera picture.
2. The location's picture. Static Inserts and extreme close-ups skip it.
3. Up to two pictures the user picked. A picked picture of the location or of a person in the shot replaces the app's own picture of them, so nobody is sent twice.
4. The main person or thing in the shot.
5. A second person.
6. The style picture.

A shot without a camera gives the first slot to an earlier frame, the nearest one at the same place if there is one, so the story's state carries over. The style is always in the words as well. Two picked pictures can push out people, but never the place.

"Made from" and "What the model gets" list exactly what is sent, one entry per picture, and name what had no room. Picking a picture shows what it pushes out.

Say these beside the button, before anything is made:

- **Rough set:** "The set is rough, so surroundings may vary between shots." No extra approval is needed.
- **No set yet:** "Made without a 3D set, so surroundings may not match other shots."
- **Model takes one picture** (ComfyUI workflows today): "This model only sees the camera picture, not the people or the place."

A shot with no camera makes its frame from the plan and the pictures above, not from its sketch.

## When a set changes

A new version, rough or detailed, never replaces a camera or a frame. The app rechecks every approved camera there and shows one list:

- **Still fits:** "Keep all 5" keeps their approval.
- **Blocked or changed:** each opens its camera, with the reason.
- **Made without a set:** each must be placed and approved again.

A detailed build is checked against its real geometry, not only the planned boxes, because added detail can block a view.

Extending a detailed set builds only the new parts, from the latest saved version, and keeps the saved files of the others. This is new work: rebuilding a part today cannot add one and does not update the plan. Both must happen together here.

## Words and screens

In Linear, **3D set** replaces 3D place, previs, blocking, staging and rehearsal. The step is **Camera**. Buttons say Make, never Generate. Each slice uses these words for whatever it touches, so nothing is renamed twice.

| Screen | Change |
|---|---|
| Location | Picture first, then its 3D set: Rough or Detailed, Look around, Add detail, Change |
| Scene | "Set up cameras" names the sets it will make |
| Shot: Plan, Camera, Frame, Take | As on the canvas, with the changes below |
| Node canvas | Same data and rules. The Previs card keeps its name for now |

### Changes to the canvas

Done on the canvas page "With one 3D set per place". The phone screens follow in phase 8.

| Screen | Change |
|---|---|
| Plan | The diagram takes the place of the empty "Want a sketch?", and is added to "Every Plan control" |
| Camera, setting up | Drop "The cabin and its things": the set is there already |
| Camera, new states | No set, with its button; set being made; set failed; "No set yet" on a plain floor; rough set; set has changed |
| Camera, missing thing | "Needs a pier, which this set does not have": Extend the set or Change the shot |
| Camera, checks | What blocks Approve, and what only warns, beside the button |
| Camera, "…" menu | "Change the 3D place" becomes "Open the 3D set", which shows it over the shot |
| Light | "Change for: All shots here / Only this shot", as People has |
| No camera needed | "The frame is made from the plan", without "and its sketch" |
| Frame | One entry per picture sent, what had no room, and the notes above |
| After a set change | The list of cameras that still fit and those that do not |

**Removed:** "Stage in …", "Stage all", "Leave the 3D place", "Suggest set" and its route, "Hide the set in this shot", and editing walls or buildings from inside a shot.

**What is lost:** moving a wall by hand for one shot. The replacement is Change the set.

## Build order

Each slice works on its own and is checked before the next. No migration: old projects may stop opening.

| # | Slice | Result |
|---|---|---|
| 1 | **Use the set that exists** | "Set up cameras" places shots in their location's 3D place with the plan's cameras. It leaves custom and approved cameras alone. Shots it cannot place are left without a camera and say why, on the board and in the node workspace; today a skipped shot looks done and its reason is lost. Locations without a set work as before until slice 4 |
| 2 | **Several cameras per shot** | The list of cameras, Update or Keep when the plan changes, and asking when Where changes. Sketch changes no longer outdate an approval |
| 3 | **Cameras inside the set** | The shot call gets the set's objects and returns no scenery. Checks against the set. Props drawn in the set, `hideSet` gone. Later shots work. Camera sets itself up on opening. The canvas's Camera screens, with light per shot |
| 4 | **Always a set** | Made after its button, with all its states and the plain floor. Scenery planning per shot is removed, with its buttons and route |
| 5 | **Plan and Frame** | The canvas's Plan and Frame screens, the diagram, the order of pictures and the notes beside the button |
| 6 | **Safe changes** | Recheck of cameras and one list of what is affected. Extending a rough set first, then a detailed one |
| 7 | **Tests with real models** | The location's picture for the set: dropped. "Use this framing" for the camera: kept |

Slice 1 copies the plan's cameras into the shots, as "Stage in …" does today. Slice 3 replaces that.

Before slice 4 removes the old way, sets are tried on a small room, a street, a car interior and open land.

The Take and phone screens need no 3D work of their own. They are built from the canvas after slice 5.

## Testing

- **Unit:** fixed things are dropped from a shot's answer; a camera inside a wall cannot be approved, a hidden person only warns; a car's interior survives and a street does not; an extension that moves an object is refused; a new sketch leaves an approval alone; approving camera 2 takes it from camera 1 and marks its frames older; light for one shot leaves the others alone; the location's picture survives two picked pictures.
- **E2E with fake models:** a film with a set gets cameras inside it; a location without one asks for a set first; opening Camera sets up a shot once, and passing through starts nothing; a plain-floor camera must be approved again once the set exists; a failed set holds back only its own shots; a shot added later uses the same set; a new set version lists the cameras that fit and those that do not.
- **By eye:** one interior, one street with a moving car, one shot with a held prop, in both workspaces.
- **Real models:** sets with and without the location's picture, and cameras with and without a sketch, were compared in slice 7.
- No real video is made. Only the user starts that.

## Out of scope

- Building 3D from a photo or a generated frame. One view does not show the rest of the place.
- Code animations (Motion) and the Blender export.
- A draggable diagram.
- Renaming the Previs record or its card on the node canvas.
