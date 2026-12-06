### B14 Review: Supported

* **Diagnosis:** Fully supported by runtime code evidence. While `arePortsCompatible` confirms matching `media` type signatures, the full graph validator (`isGraphConnectionValid`) delegates to `graphPorts.allowsReference`, which restricts inputs to footage or media overlays. This whitelist actively excludes `source.motion`. The browser Add menu and placement chooser omissions directly reflect these validator constraints without relying on browser drag interactions.
* **Proposed Fix:** Sound and properly scoped. Whitelisting rendered Motion masters in `allowsReference`—gated on verified media existence and render freshness—aligns the validator with the documented workflow. Ensuring the backend generates the appropriate timeline placement/feed edge (rather than a reference edge) preserves graph semantics. The export-and-reimport workaround remains a practical temporary mitigation.

---

### B08 Review: Supported

* **Evidence:** Conclusive proof of unhooked demo scaffolding. Hardcoding genre-specific scenes (`EXTERIOR`, `BIOMETRIC`, `BULKHEAD`), static durations, synthetic 100% pipeline coverage, and a detached local timer for "Play Sequence" inside an arbitrary single-scene project demonstrates `VideoFloatingHud` is isolated from the underlying runtime.
* **Proposed Fix:** Accurate and necessary. The HUD should function as a pure consumer of live project state:
  1. Derive the scene ribbon from actual timeline/sequence models.
  2. Bind readiness/coverage indicators directly to the preflight validation engine.
  3. Tie the "Play Sequence" action to the shared player/transport controller rather than independent interval timers.
