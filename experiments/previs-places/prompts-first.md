You are building a detailed 3D place for film previs. Read brief.md (the place), site.json (the cameras and required ids, fixed; `track` holds camera keys with eased motion between them) and KIT.md (shared parts and the format; the sources are kit.js and describe.js if you need exact behaviour). Do not edit those files.

Write exactly one file: world.json. It is a JSON scene description, read by describe.js. No code. The shared parts were made for other places, so most of this one needs your own shapes: use components, repeat, extrude, lathe and tube. You may write a throwaway script to produce the file, but world.json must stand alone and stay readable by zone.

You cannot render here and must not try. After you finish, we render the fixed views and give you the pictures, for at most 4 rounds in total. So build the whole place now, at real detail, not a sketch to fill in later.

How to work:
- Work out the layout in metres first, then build zone by zone. Follow the fixed positions and ids in the brief exactly. Every listed id must exist, once. Each top-level node is one zone that can later be replaced alone, so give every one an id and keep things that belong together in one zone.
- Spend most effort where the cameras go, closest first.
- Aim for many correct, specific, small things, each with thickness, joints and a reason to be there.
- Everything rests on or is attached to something. Avoid coplanar faces. Check facing directions against KIT.md.
- Set `environment` for the light in the brief. Put other lights only where a fixture is: at most 24 real lights in the place, at most 4 casting shadows.
- Budget for the whole place after saving: 1500 meshes, 2.5 million triangles, 40 MB. Saving merges pieces that share a material and repeats identical groups, so use few materials, and build repeated things as components placed with position, rotation and even scale.
- Before you finish, check the file against describe.js for unknown types, wrong argument names and wrong coordinates, and check that no camera in site.json starts or passes inside an object.

Finish with a short list of what you built and what you know is weak.
