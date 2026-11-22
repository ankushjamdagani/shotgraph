# Director graph behavior review

The table captures the baseline and approved changes from the parity review. Storybook demonstrates the shared controls under **Graph / Node card** and **Graph / Auto-arrange** with sample data. See the rollout notes below for live behavior.

| Area | Current project canvas | Planned behavior and integration gap |
| --- | --- | --- |
| Node content and editing | Selection commonly opens the floating HUD. Existing HUDs contain stage-specific editing, media, and generation controls. | Cards show useful read-only content at rest. Clicking the card selects it and traces its scene. Header Edit opens a floating HUD beside the card. Preserve each existing editor action and add Save / Discard / Stay for unsaved edits when switching. |
| Pinning | Pins individual HUDs so multiple panels can stay visible. | Header Pin pins the HUD. Multiple pinned HUDs remain available for comparison. Opening another HUD leaves pinned HUDs and their unsaved drafts open. Show Save / Discard / Stay when a dirty HUD would close. |
| Drag, resize and navigation | Drag and resize update the project. Canvas supports pan, zoom, fit, minimap, selection tools, and stage shortcuts. | Keep drag and resize persistence and navigation. Use the header drag handle and type-specific default widths for nodes without saved widths. Use Find node in place of the stage shortcut that jumps to the first match. Center and select the result, trace its scene, and keep open HUDs. Preserve scene tracing and show each node’s type, title and scene code at overview zoom. |
| Node creation and menus | Canvas menu and toolbar offer stage-based additions. Some children can grow from a connector drop. Node menu has rename, variants, stale resync and deletion. | Empty-canvas Add node offers independent types. Create children from the parent’s Add action or a valid connector drop. Node menus retain applicable management actions. Bulk delete deduplicates descendants and reviews placements and references. Offer graph-only deletion or move eligible project-owned media to Trash. Preserve shared files and list remaining users. Keep custom color tags beside titles and edit them from the node menu. Confirm equivalent keyboard access and preserve existing sticky-note, color-tag and settings actions. |
| Versions and duplication | Individual runners and HUDs support variants. Script branching already copies branch content. Variant handling and active selection differ by stage. | Put **Select version** and **Create variant** in a consistent position. A Script variant offers screenplay-only or whole-branch copy. Duplicate starts an independent item. A Working Cut variant asks whether to copy the active cut or start empty. It has independent scene order and membership, selected takes, trims and cut-wide layers while sharing Scenes, Shots and source files. Define the remaining node-specific version semantics before enabling them. Preserve shared media files and independent placement data in copies. |
| Story and draft selection | Active Script drives the review dock and Working Cut. Onboarding choices feed project creation and direction. | Keep all onboarding Story alternatives as nodes. Selecting a Story with no Script opens an empty timeline with Add script. Draft selection updates the dock and timeline with Undo. Returning to a Script opens its original cut. Name the active cut in the Shot picker and Scene HUD. Verify selection and reload behavior. |
| Scene, Shot and Take | Scene editor can order shot placements, set trims and select video and 3D takes. Take selection uses the active Working Cut. The Scene picker and server do not consistently enforce take ownership. | Route selection through the Scene placement in the active Working Cut. A new take is an available alternate. It never replaces an existing selection automatically. Apply a compatible Take with Undo and open the Scene HUD when trimming is needed. Reusing a source in another Shot creates a Take for that Shot. Enforce ownership in the UI and API. Use the same cut-scoped selection across supported media flows. |
| Connections | Canvas can add typed wires and reject some incompatible connections and cycles. Ownership and generated links coexist. | Identify ownership, reference, and cut membership separately. Clicking links shows endpoints and valid actions. Reconnecting a Shot reviews impact across cuts, removes its old placements on confirmation, and leaves it unplaced in the destination. Cut membership links stay visible and open the timeline. Preserve edge rules and validate replacement on the server. |
| Mood, Look and Asset references | Existing Taste, style and asset tools supply creative inputs. Generation inherits onboarding and local direction values. | Multiple Mood and Visual Look nodes each carry one selection. A Script can reference one of each or inherit the project default. Changes to shared choices flow through their edges. Preserve historical takes and flag affected placements in every cut. Review upstream changes before updating the planned prompt or explicitly generating a new Take. |
| Playback, timeline and delivery | Dock supplies working-cut playback and branch switching, source review, scene ordering, and delivery entry points. Scene and Cut editors provide timed placement and layer controls. | Keep existing media, trim, audio, effects and export paths. Add reorder access for both shots and scenes in the timeline. Pause and reset playback when switching cuts. Review delivery separately by format. Block a format with missing coverage and require confirmation to export with outdated Takes. |
| AI generation and progress | Configurable language engines, ComfyUI workflows and resumable media jobs are available where supported. | Retain import, model settings, workflow selection, cache and retry behavior. Add a preflight review, a reuse option, and a project-wide Jobs panel alongside node progress. If a provider cannot cancel a started run, show that it is still running and keep its completed result as an alternate. |
| Layout | Auto-align assigns fixed columns by stage and stacks nodes without considering branch ownership or measured size. | Auto-arrange groups by branch in open rows, uses measured dimensions and member order, and offers layout Undo. With a selection, arrange only selected graph nodes and keep the rest fixed. With no selection, arrange all graph nodes and leave sticky notes in place. Integrate with persisted positions and preserve zoom, selection and graph data. |

## Integration gate

Exercise a saved project with two script branches and current-format projects. Verify existing source editing, selection, transport, imports, generation, undo where offered, both delivery formats, and reload. Check destructive and stale-input cases explicitly. Storybook coverage alone does not establish live parity.

## Bottom timeline panel

The timeline lives below the canvas and shows the active Script and Working Cut. Put timeline controls in that panel: cut and preview-mode selection, transport and scrubbing, time display and timeline zoom, scene and shot ordering, placement trims and take replacement, and timed audio and effects. Keep the graph focused on creative nodes, references, and quick actions that can jump to the relevant timeline placement. The delivery review remains accessible from the Working Cut and timeline.

Each pinned HUD binds to its node and, for placement editing, the cut it opened on. Switching cuts leaves that editor and its unsaved draft intact. Label placement editors with their cut name. Derive stale placement warnings from the selected Take and its recorded inputs so every affected cut shows the same warning.

## Implementation order

1. Review the Storybook graph components in Film Lab. Resolve the remaining copy and selection rules for node variants, and demonstrate resize, persistent pinned HUDs, and Auto-arrange for the whole graph and for a selection.
2. Validate cut-scoped scene, shot, take, trim, and layer ownership before saving. Exercise round-trip edits in two variants using the current project format.
3. Connect the approved components to project state. Validate ownership and references on the server, preserve existing editor actions, and route the Scene HUD, take picker, playback, and delivery through the active cut. Test the failure and undo paths before adopting the new canvas on the project page.

## Rollout

The live graph uses the shared header controls and action rail. Working Cuts are always available. The timeline reads and edits cut-scoped placements, and each Script receives an original Working Cut. Validation rejects invalid references before saving. Older project formats, scene-level take selection, and migration staging are unsupported.

Browser fixtures exercise automatic Working Cut creation, independent placements, cut switching and reload, pinned editors, shared media, shot reparenting, and delivery coverage. Live provider behavior depends on the configured workflow. ComfyUI cancellation keeps tracking a run when the provider cannot safely stop it.

## Card controls follow-up

The right-edge plus opens child creation. The card body provides the drag surface. The header holds Configure, Pin, and a menu for secondary actions, including versions. Connection dots appear for actionable ports. Existing wires may use hidden anchors to preserve their routing.

Idea and Script cards expose the language engine. Shot and Asset cards expose the ComfyUI workflow that runs their media generation. Previs uses the selected language engine to generate an editable primitive layout and the existing take workflow to save it. The current video backend accepts configured ComfyUI workflows.

The existing Auto-arrange action is available while the revised strategy is reviewed. [Auto-arrange proposal](graph-auto-arrange.md)

## Canvas interaction follow-up

A node has one configuration editor, opened with Configure or a double-click. Unsaved edits retain the close review. Primary actions and version selection are on the right rail. Secondary management actions are under More actions on that rail. The plus is the child-creation port and supports both clicking and dragging.

Creating a variant preserves the current selection and active script/cut. Selecting a version is explicit. New children use the parent or connector drop point, independent nodes use the canvas menu location, and duplicates and variants are placed near their sources. The canvas toolbar manages fit and zoom, search highlights the graph, and the minimap can be dragged directly.
