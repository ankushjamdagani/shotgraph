# Generation budgets and recovery

Story generation defaults to 180 seconds, script and previs 3D layout to 300 seconds, and complete Motion source generation to 600 seconds. Set `STUDIO_STORY_TIMEOUT_MS`, `STUDIO_SCRIPT_TIMEOUT_MS`, `STUDIO_PREVIS_TIMEOUT_MS` or `STUDIO_MOTION_TIMEOUT_MS` to change these budgets (1,000–1,800,000 milliseconds). A provider-specific value overrides the task value, for example `STUDIO_MOTION_CODEX_CLI_TIMEOUT_MS`, `STUDIO_MOTION_ANTIGRAVITY_CLI_TIMEOUT_MS`, or `STUDIO_STORY_OLLAMA_TIMEOUT_MS`.

Motion generation remains an asynchronous cancellable job. Retry uses the same saved plan and reuses a completed cached result when those inputs match. A CLI killed by a timeout cannot resume mid-process; its next attempt starts again. A completed generation can be reattached after a later failure without repeating the provider call. Changing the plan, Motion direction, engine or model creates a different cache entry. Generate from Shot requests a fresh result; Retry generation can reuse a completed result. Existing sources and outputs are preserved on failure.

Story failures return a request ID, provider, elapsed time, and a category (`TIMEOUT`, `INVALID_JSON`, `SCHEMA_REJECTED`, or `PROVIDER_FAILURE`). Motion exposes equivalent failure details under its job ID. Ordinary errors never include CLI arguments or serialized production prompts. Engine readiness only checks connectivity; it does not guarantee generation latency or valid output.

The original birthday wizard failures were not attributed conclusively. The previous 60-second story limit was a hypothesis; structured diagnostics now make new failures attributable. Motion's two original 120-second failures were confirmed timeouts.

Generated web Motion is compiled and sampled at the start, midpoint and last frame before caching or attachment. A failed check returns `SOURCE_INVALID` and preserves the previous source/output. These samples do not guarantee that every frame or external dependency will render; use Render output to verify the complete composition. Remotion source receives the existing preparation/compilation check. Validation has a separate 30-second browser deadline.
