# Node ownership and connections

Ownership describes where planning comes from and where a node belongs. Media/style connections describe use; they do not change ownership. Variants are siblings with the same owner.

| Node | Parent | Children |
| --- | --- | --- |
| Idea | Project root | Story |
| Story | Idea | Script |
| Script | Story | Scene |
| Scene | Script | Storyboard, Shot |
| Storyboard | Scene | Shot |
| Shot | Scene or Storyboard | Video Take, Motion Take, Previs |
| Take | Shot | None |
| Motion Take | Shot | None; feeds editable source to Motion |
| Motion | Project root | None; references an ordered sequence of Motion Takes |
| Previs | Shot | None |
| Video | Project root | None; references rendered Takes and Motion outputs through its timeline |
| Mood | Project root | None; connects to Script as a direction reference |
| Visual Look | Project root | None; connects to Script as a direction reference |
| Asset | Project root, or another Asset for generated image alternatives | None besides generated image alternatives; referenced by production nodes |
| Voice | Project root | Voice Take (`source.voice`); receives spoken dialogue from one explicit Script (`in_story`) context edge or manual text |
| Voice Take | Voice (`gen.voice`) | None; immutable generated speech WAV referenced by timeline sound lanes |
| Sound | Project root | None; generic imported audio source (`source.audio`) referenced by timeline layers |
| Effect | Project root | None; referenced by production/timeline connections |

The graph Add menu exposes root Asset, Voice, Sound, and Effect nodes. These auxiliary stages do not enforce a single production-spine parent; Voice controllers connect to one Script via an explicit context edge while owning their generated Voice Takes as children. Imported subject/style anchors may retain a taste-node parent. These are current implementation details, not extra required production hierarchy.

A Shot beneath a Storyboard retains the Scene identity. A Video can therefore derive Scene and Shot grouping from rendered Takes or the provenance retained by Motion outputs without a Script ownership edge. Rendering Motion updates that composition node rather than creating a Take. Motion Takes preserve the editable Shot-owned sources.
