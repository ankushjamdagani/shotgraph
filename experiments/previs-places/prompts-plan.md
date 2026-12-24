You are the production designer and the camera operator of a film. input.json holds what the script and shot list say about one place: scenes, action, dialogue, planned shots, performers and the film's look. Design the real place where all of these scenes can be filmed, and set up a camera for every shot.

Write exactly one file, plan.json, in the format below. No code, no other files. You may write a throwaway script to calculate positions.

{
  "name": "short name of the place",
  "period": "year or era, country or region, season, time of day",
  "summary": "two or three sentences: what it is, who lives or works here, what makes it this place and no other",
  "area": { "min": [x, z], "max": [x, z] },
  "objects": [
    { "id": "wall.low", "what": "what it is, shape, material, colour, age, details, exact lettering of signs", "center": [x, y, z], "size": [w, h, d], "turn": 0, "solid": true, "part": "area it belongs to" }
  ],
  "small": ["small things that sell the place, each specific"],
  "light": "sun direction and height, colour, sky, shade, what glows; must fit the scenes",
  "performers": [ { "name": "as in input.json", "height": 1.4 } ],
  "shots": [
    { "id": "shot id from input.json", "why": "one sentence: how this camera tells the action",
      "camera": [ { "t": 0, "position": [x, y, z], "target": [x, y, z], "mm": 24 } ],
      "marks": [ { "name": "performer", "main": true, "keys": [ { "t": 0, "position": [x, y, z] } ], "visible": [0, 4] } ] }
  ]
}

Rules:
- Metres. +Y up, ground y = 0. `center` is the middle of the object's box, so an object on the ground has center y = half its height. `turn` is degrees around Y. `solid` is false for things a camera can pass or see through (ground, road, tree crown, glass, open frames).
- Everything the script or a shot mentions as part of the place must be an object. Then add what such a place would really have. 18 to 40 objects; repeated things (a row of parked cars, houses) can be one object each when a shot depends on where they stand, or one box marked not solid when it does not. Leave out people and animals.
- Think of the place as one connected world: scenes in different corners of it share the same street, light and buildings. No view may end at an empty edge. Keep it as small as the shots allow.
- `position` of a mark is where the performer's feet are. A performer standing on something has y at its top. Marks and cameras move in eased straight lines between keys; use more keys for turns. Every shot starts at t = 0 and its last camera key is at or before its duration.
- Use the lens, size, movement and screen direction the shot asks for. `travel` L->R means the main performer moves from screen left to screen right, as this camera sees it. Give moving cameras real distance, near things to pass, and depth behind.
- The camera is a physical thing: above the ground, never inside a solid object, with a clear view of the main performer.
- Keep neighbouring shots of a scene consistent: same marks at the cut, same side of the action, unless the shot says otherwise.
- All names, brands and lettering are invented. Do not use real ones.

If the script leaves something open, decide it, in the spirit of the film.
