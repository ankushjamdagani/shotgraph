**Validation: Yes, both the diagnosis and proposed fix are fully supported.**

### 1. Root Cause Validated
* **Split-State Divergence:** `TimelineEditorWorkspace` updates parent `view` via `addMain`, persisting the 5s/150-frame clip to the graph and export pipeline.
* **Child Stale State:** `AssemblyWorkspace` captures `initial` into local `useState(initialDoc)` without prop synchronization. Because `key={node.id+":"+epoch}` only increments on external project syncs, `AssemblyWorkspace` does not remount on `addMain`. It remains locked on its initial empty state (0s, no shots, Play disabled) until a reload remounts it with persisted data.

### 2. Fix Strategy Validated
* **Single Source of Truth:** Transition `AssemblyWorkspace` to a controlled model (`doc={view}`) or introduce explicit external synchronization guarded by document revision IDs to prevent clobbering active edits/undo stacks.
* **Test Coverage:** Add regression tests ensuring `addMain`, Add scene, and layer additions immediately reflect duration, visible shots, and playback capability without requiring a reload.

### 3. Pipeline vs. UI Distinction Validated
* **Backend/Render Pipeline Succeeded:** DaVinci bundle export succeeded (HTTP 200, 5s, 1 clip, 150 frames @ 30fps; prepare/MP4 export passed). There are zero provider or render errors.
* **Pure Client Bug:** The issue is strictly isolated to parent–child React state desynchronization within the workspace UI.
