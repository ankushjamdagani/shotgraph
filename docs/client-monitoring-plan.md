> Status: implemented and verified against local GlitchTip (2026-12-09).

# Client monitoring with self-hosted GlitchTip

## Context
Server work is traced (local JSONL + Langfuse). The browser is not monitored: `StudioErrorBoundary`
(`client/src/components/common/StudioErrorBoundary.tsx:31`) only writes to the console, and uncaught errors,
promise rejections and failed API calls vanish. User chose self-hosted GlitchTip (Sentry-SDK compatible) so
error data stays on the machine, matching hashes-mode privacy.

Already in place that this reuses:
- Server returns `x-trace-id` on every traced request (`server/src/observability/fastifyTracing.ts`, CORS exposes
  it in `server/src/index.ts:147`); client keeps it in `ApiError.traceId` and `lastTraceId()`
  (`client/src/services/api.ts:17-29`). So a client error can link to its server trace without browser trace headers.
- `traceHref` in `client/src/components/ui/generation-feedback.tsx` builds the Open trace URL.

## Work (one commit each)

### 1. GlitchTip service
- `docker/glitchtip/docker-compose.yml` from the official sample (`glitchtip.com/assets/compose.sample.yml`):
  `postgres:18`, `valkey/valkey:9`, `glitchtip/glitchtip:6` with `SERVER_ROLE=all_in_one` (no separate worker).
  Host port 3400 (Langfuse is on 3300); ~512 MB RAM.
- `docker/glitchtip/.env` (gitignored, never committed) with `SECRET_KEY`, `DATABASE_URL`, `GLITCHTIP_DOMAIN`,
  `DEFAULT_FROM_EMAIL`, `EMAIL_URL=consolemail://`, `GLITCHTIP_RETENTION_DAYS=180` (matches trace retention);
  commit `.env.example` only. After the first account: `ENABLE_USER_REGISTRATION=false`.
- Docs: start, create org/project, copy DSN.

### 2. Client SDK (off unless configured)
- Add `@sentry/react`. `client/src/monitoring.ts` → `initMonitoring()` called first in `client/src/main.tsx`;
  no-op when `VITE_GLITCHTIP_DSN` is unset (tests and fresh clones send nothing).
- Options: `release` = git sha injected via Vite `define`; `environment` = dev/prod; `sendDefaultPii: false`;
  no session replay (GlitchTip doesn't document it).
- **`tracePropagationTargets: []`** — required. A `traceparent` header makes the server trace every GET
  (`shouldTrace`, `fastifyTracing.ts:31`), so 700 ms polls would flood trace folders.
- Capture points:
  - `StudioErrorBoundary.componentDidCatch` → `captureException` with component stack.
  - Global errors and unhandled rejections via the SDK's default integrations.
  - `apiFetch`/stream errors (`api.ts:96-100`, `:180`): capture only network failures and HTTP 5xx, not 4xx
    validation errors. Tag `studio.trace_id`, add context `{traceId, traceUrl: traceHref(id)}`, `studio.action`.
  - Every event tagged with `lastTraceId()` and current project id.
- Scrubbing in `beforeSend`/`beforeBreadcrumb` (`monitoring.ts`): drop request/response bodies, truncate any
  string over 200 chars in extras/breadcrumbs, drop console breadcrumb args (they can hold prompts),
  strip query strings from URLs. Unit-tested.

### 3. Source maps
- Vite `build.sourcemap: 'hidden'`; upload on release build with `@sentry/vite-plugin` pointed at the GlitchTip
  URL and an auth token from env. GlitchTip docs mention sourcemap storage but not this plugin: verify first;
  fallback `sentry-cli sourcemaps upload`. Skip upload when no token (local dev).

### 4. Docs
- `docs/observability.md`: "Client errors" section — setup, what's captured, what's scrubbed, jumping from a
  GlitchTip event to the Langfuse trace.

## Out of scope
Server-side Sentry SDK (server errors already traced in Langfuse); session replay; browser performance
tracing (possible later with `tracesSampleRate`, still with propagation disabled); alerts.

## Execution
One round: agy implements + writes tests (brief = this doc + no commits, no secrets in commits, follow
`AGENTS.md`, run `npm test` + both typechecks); one reviewer (Claude); Claude runs tests and e2e before commit.

## Verification
- Unit (client): scrubber removes long strings, bodies, console args, query strings; API capture filter
  (5xx/network yes, 4xx no) attaches trace id; `initMonitoring` no-op without DSN.
- E2E: set a test DSN, intercept the envelope POST with `page.route`, trigger a render error and a mocked 500:
  envelopes carry `studio.trace_id`, contain no prompt text; no envelope without DSN; polling GETs carry no
  `traceparent`.
- Manual: `docker compose up` in `docker/glitchtip`, throw in the app, event appears in GlitchTip with readable
  stack (source maps) and a working Langfuse trace link.
- `npm test`, both typechecks, lint, full `npx playwright test`.
