# Node ownership and connections

Ownership describes where planning comes from and where a node belongs. Media/style connections describe use; they do not change ownership. Variants are siblings with the same owner.

| Node | Parent | Children |
| --- | --- | --- |
| Idea | Project root | Story |
| Story | Idea | Script |
| Script | Story | Scene |
| Scene | Script | Storyboard, Shot |
| Storyboard | Scene | Shot |
| Shot | Scene or Storyboard | Take, Motion, Previs |
| Take | Shot | None |
| Motion | Shot | None |
| Previs | Shot | None |
| Video | Project root | None; references rendered Takes and Motion outputs through its timeline |
| Mood | Project root | None; connects to Script as a direction reference |
| Visual Look | Project root | None; connects to Script as a direction reference |
| Asset | Project root, or another Asset for generated image alternatives | None besides generated image alternatives; referenced by production nodes |
| Sound | Project root | None; referenced by timeline layers |
| Effect | Project root | None; referenced by production/timeline connections |

The graph Add menu exposes root Asset, Sound, and Effect nodes. These auxiliary stages do not currently enforce a single ownership parent in the generic node API. Imported subject/style anchors may retain a taste-node parent. These are current implementation details, not extra required production hierarchy.

A Shot beneath a Storyboard retains the Scene identity. A Video can therefore derive Scene and Shot grouping from either rendered Take or Motion without a Script ownership edge. Rendering a Motion updates the same node rather than creating a Take.
