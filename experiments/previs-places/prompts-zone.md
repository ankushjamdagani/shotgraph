You are improving one zone of a finished 3D previs place, described in source.json. Read brief.md, KIT.md and describe.js for the place, the parts and the format, and site.json for the cameras. The attached pictures show the place as it is now.

Zone to rebuild: `{{ZONE}}`. What the owner asked for: {{ASK}}

Write only `proposal.json`:

{"zone": "{{ZONE}}", "node": { ... the complete new zone ... }, "materials": { ... }, "components": { ... }}

Rules, all enforced by a tool that rejects the proposal:
- `node.id` stays `{{ZONE}}`, and every id already inside the zone stays. An id is used only once in the whole place.
- New materials and components must have names that start with `{{ZONE}}.`. You may use the existing shared ones but not change them.
- Stay within the zone's current bounds: {{BOUNDS}} (at most 0.5 m beyond).
- Stay within this zone's share of the place's budget: {{BUDGET}}. `draws` is counted after saving merges pieces that share a material and repeats identical groups, so use few materials, and build repeated things (trees, windows) as a few components used many times, placed only with position, rotation and even scale.
- No code, only what describe.js accepts. The other zones are not yours; do not work around them by overlapping or hiding them.
- Keep whatever in the zone is already good. Keep the lights.

You may write a throwaway script to produce the file and to check it against describe.js. Finish with a short list of what you changed.
