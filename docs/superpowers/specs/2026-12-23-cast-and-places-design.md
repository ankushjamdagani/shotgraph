# Cast and places in Linear: design

Mockups: the "Column" row of the "Whole experience" page on the design canvas, plus two additions: looks scene by scene (from "Shelf") and faces beside scene headings (from "Inside the page").

"Cast" below means every asset: people, places, props and products.

## Decisions

1. **Not a section of the page.** Cast lives in a column on the right edge, available at every step.
2. **No folders.** Kind, scene and tags group assets.
3. **Tags and other names are separate.** `tags` groups; the user makes them. `aliases` ("Also called") holds other names and is the only one used to match text to an asset. No migration: projects are throwaway.
4. **A scene's cast follows its script.** Today assets are bound once, when the Scene node is created, so anyone written in later never reaches its frames. Script-derived cast is computed when read, not stored.
5. **One resolver.** The client's copy of asset inheritance is replaced by the server's.
6. **Linked wherever named**, without making script lines hard to edit.

## Who is in a scene

In order, later entries winning:

1. Bindings on the Story, then the Script (as today).
2. Derived from the script scene: its location, its speakers, and names or aliases in its action lines, the scene's practicals and its entering and exiting state. Dialogue is left out: people talk about those who are absent.
3. Bindings on the Scene. A binding with `variantId` fixes that look for the scene.

`excludedAssetIds` removes any of these, so "remove from this scene" sticks when the script still names them.

A name matches as a whole word. A one-word character name must start with a capital ("Will", not "will"). Everything else ignores case. The longest name wins where names overlap. A name shared by two assets matches neither.

## Who is in a shot

`ShotPlan.subjectAssetIds`: absent means everyone in the scene. A list means exactly those people and props, in order, the first being the lead. An empty list means only the place. Until now an empty list also meant everyone, so "nobody" could not be said.

- The shot's place is always in it and never in the list. Today, naming one person drops the location's picture.
- The same rule applies to sketches, final frames, takes and what the shot is missing. Today only sketches follow it.
- Adding someone to one shot who is not in the scene adds them to the scene, and first writes out the list of the other "everyone" shots, so they do not change.
- Removing someone from a scene also removes them from its shots' lists. Someone who speaks can be removed from the picture and keeps their lines and voice.

## Approved shots

An approved shot follows the current cast and looks. When either changes, including a new picture for the same look, it asks for approval again ("The cast or a look changed.") instead of quietly generating the old look. What was approved stays on record.

## Scene versions, kept scenes and splits

A change in Linear affects the version of the scene Linear shows. A scene kept after its script scene is deleted, and both halves of a split scene, keep the cast they had.

## The column

- 76px wide, right edge, below the header and above the film strip. It takes width from the page instead of covering it. Hidden below 1024px, where the header button opens the same panel over the page.
- Top: "Scene 3" while a scene is current, otherwise "Film". Clicking it lists the scenes and "Whole film".
- The current scene is the open shot room's scene, otherwise the last scene selected in the script or strip. Idea, Treatment, Story and Edit show the whole film.
- One face each, people first, then places, then props, name below in 12px, cut with an ellipsis. No picture: initials. A small dot marks something missing; the card says what.
- What does not fit scrolls. The bottom button, always visible, shows the total and opens the full list.
- Selecting a face dims the shots without that asset on the film stage and strip. Escape or a second click clears it.

## The card (360px, opens left of the column)

Name, number of shots, tags. "What should change?" with **Try**, which makes a new look from the current picture. A look with no picture yet has **Make picture** instead, which fills it wherever it is used. The looks as pictures. Then one sentence, "Mara looks like this **from scene 3 on**", where the bold part is a menu: only in scene 3, from scene 3 on, in every scene. **Use this look** applies it and says how many shots it touches. **Edit everything** opens the editor. In a scene the card also has "Remove from scene 3".

Text in "What should change?" stays while you look at someone else, the list or the editor. Only closing the panel or a successful Try clears it.

## The full list (480px panel, same place)

Search over names, other names and tags. Kind filter, tag filter (several tags: any of them), sort by name or by most used. Under a filter, "Add all to scene 3" (absent when showing the whole film). "Add" creates an asset. Selecting several allows tag, add to scene and delete. Unused assets say "Not used yet".

It replaces the folder library in both Linear and Nodes. In Nodes, cards can still be dragged onto a node.

## The editor (640px panel, same place)

- Looks, each with the scenes that use it.
- **Scene by scene:** a row for each scene the asset is in, with the look it has there. Changing a row offers "and later scenes".
- Pictures, description, voice (characters), also called, tags, and "Used in", where each shot opens its shot room.
- Image provider, ratio, crop and generation settings stay in the existing asset studio, opened by "Image settings".
- Tags are added by typing; existing tags are suggested. A tag exists while something has it.

## Links

| Where | What |
|---|---|
| Scene heading in the script rail and on stage cards | Up to four faces, then "+2". Each opens its card |
| Speaker in the script | A small face beside the name opens the card |
| Names in action lines | Dotted underline while the line stays ordinary editable text. The caret inside a name rings that face in the column; Ctrl/Cmd+click opens the card |
| Read-only script text on stage cards | Names are buttons |
| Shot room, "In this shot" | Faces with a check, replacing name chips. "Add someone else" opens the full list |

Typing an "Also called" name as a speaker or place links to that asset instead of offering to create one. Shot pictures do not get faces: they already show them.

## Limits shown

A storyboard frame takes at most 4 reference pictures and a final frame at most 2 from cast and places. The shot room says "Up to 4 pictures guide a sketch, 2 a final frame" once a shot has more than 2 people, places and props with pictures.

## Renaming

Speakers and headings already follow. On rename the editor offers "Also change "Mara" in 6 action lines and 3 shots" (on by default). It rewrites action lines, scene objectives, shot action and notes, practicals and entering and exiting state, keeping capitals (MARA). Another asset called "Mara Vale" is left alone. Dialogue is never rewritten. If the old name still appears afterwards, it becomes an "Also called" name, unless another asset uses it. If the script has an unfinished change, the rename waits for it to be resolved.

## Deleting

- Speaks a line, is a scene's location, or is a shot's place: refused, with the list, as today.
- Only listed in shots or used as a shot's reference: today this silently leaves broken references. It now asks first, then removes it from those shots.

## Out of scope

Merging two assets, replacing one asset with another, tag colours, renaming a tag everywhere, sharing assets between projects, dragging a face onto a shot.
