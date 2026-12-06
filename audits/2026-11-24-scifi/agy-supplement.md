**Reason & Fix Supported**: Yes. The 30.0s display occurs because `totalDuration` falls back to `scene.targetDurationSec` or `project.targetDurationSec` when no shot placements exist, masking the actual empty assembly (which the graph accurately reports as 0s). 

The proposed fix is fully supported:
1. Derive true export duration directly from `activeVideo` timeline frames and fps (yielding 0s when empty).
2. Clearly label project target duration as a separate reference field to eliminate confusion.
3. Keep the `NO_PLACEMENTS` preflight check to prevent exporting empty timelines.

**Mood Unmount Cleanup**: Acknowledged as redundant. The earlier recommendation to add an `AbortController` was unnecessary because `moodGeneration.current?.abort()` already cleanly handles cancellation in the unmount effect.

**ProviderMotion Status**: Confirmed as pending; no results are assumed or invented.
