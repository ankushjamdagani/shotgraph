# Auto-arrange proposal

Arrange the ownership hierarchy left to right from Idea to Story to Script, then through Scenes, Shots and Takes. Give each Script draft its own open horizontal band. Place each Scene beside its ordered subtree, with its Shots in scene order and each Shot's Takes grouped directly beside it. Group Shot-owned Motion Takes alongside Video Takes. Place independent Motion downstream of its editable source Takes, and Video downstream of its rendered sources.

1. Build the hierarchy from ownership. Use scene and shot order from the active cut where available, then use saved ownership order for unplaced items. Preserve sibling order across repeated runs. Within a shot, place the selected Take first, followed by alternates in their existing order.
2. Size rows and columns from measured cards, including user-resized widths. Use each subtree's total height to reserve space before placing the next scene or draft. Align connector sides and leave enough room between columns for labels and bends.
3. Place each Video near its Script, with room to route its membership edges along the outside of the branch. Put shared assets and creative direction above their consumers. Keep a single position for each shared node and minimize crossing of reference edges without reshuffling ownership order.
4. Arrange Selected uses nearby anchors and treats unselected cards and sticky notes as obstacles. Arrange All keeps sticky notes fixed. Keep zoom and selection stable and commit one undoable layout change.

Review a fixture with two drafts, two Videos, repeated scene names, mixed card widths, unplaced shots and references shared across both drafts. Check for collisions, wires through cards, legible branch order, minimal movement on a second run, and exact Undo. A selection-only run must preserve every unselected position.

## Related canvas decisions for review

- Keep **Fit Canvas** for the whole project and add a focused view for the current Script draft when needed. Prefer placing new Videos near their Script so the whole-project fit stays usable on small branches.
- Show a clear unset state on Script and Shot cards until a screenplay excerpt or camera direction exists. If an editor has a default, label the value as a default and expose the actual saved value separately once chosen.
- Start with a compact timeline when there is no playable coverage. Expand preview and transport when a scene can play, and keep the left canvas toolbar as the single home for zoom and fit controls.

## Implemented placement

The canvas assigns measured-width columns in processing order and packs each ownership subtree into its own vertical band. Parents center against the height of their children. Scene and shot positions use the active cut's order where available. Videos occupy the final editorial column. For a partial selection, layout starts near those cards and treats every unselected card and note as a fixed obstacle. Auto-arrange keeps the viewport in place and stores one undoable change. Reference-edge routing is a separate improvement.
