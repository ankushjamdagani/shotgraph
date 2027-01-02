import { invalidatePreflight } from './preflightCache';
import { toast } from './toastService';
import { projectSaveState } from './projectSaveState';
import { editSessionId } from './editSession';
import { captureApiFailure, isFullPayloadsEnabled } from '../monitoring';
import type { FilmProject } from '../types';
const revisions = new Map<string, number>();
export function projectRevision(projectId: string) { return revisions.get(projectId) ?? 0; }
const latest = new Map<string, FilmProject>();
/** The newest version the server sent, which may not be on screen yet. */
/** The newest version any answer has named; the project itself may not be here yet. */
export const knownRevision = (projectId: string) => revisions.get(projectId);
export function latestProject(projectId: string) { return latest.get(projectId); }
export function rememberProjectRevision(project: { id: string; revision?: number }) {
    if ('nodes' in project && (project.revision ?? 0) >= projectRevision(project.id)) latest.set(project.id, project as FilmProject);
    revisions.set(project.id, Math.max(projectRevision(project.id), project.revision ?? 0));
}
let tokenPromise: Promise<string> | null = null;
/**
 * Drop the cached token after the server rejects it (it mints a new one on every restart).
 * Fetching `/api/session` also sets the HttpOnly session cookie that media tags (`<img>`, `<video>`) load with.
 */
export function forgetSessionToken() { tokenPromise = null; }
export function sessionToken(): Promise<string> {
    return tokenPromise ||= fetch('/api/session').then(async (response) => {
        if (!response.ok) throw new Error('Studio service is unavailable');
        return (await response.json()).token;
    }).catch(error => { tokenPromise = null; throw error; });
}
/** `action` names the UI action (e.g. `storyboard.plan`) in the server trace; it defaults from the route. */
export type ApiRequestInit = RequestInit & {
    errorToast?: boolean;
    action?: string;
    /**
     * Makes the body when the write's turn comes, for one that replaces a whole list: writes queued before it may have
     * changed that list. `revision` is the version the body was made from.
     */
    prepare?: () => { body: string; revision: number };
    /** The caller answers a revision conflict itself by rebuilding its change, so the project is not marked as in conflict. */
    rebases?: boolean;
    /** Shared by the saves of one action, which are then undone together. */
    step?: string;
};
export class ApiError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly diagnostics?: unknown,
        readonly traceId?: string,
        readonly hasJsonBody = false,
        readonly body?: unknown,
    ) { super(message); }
}

/** A 409 that asks the user to decide (e.g. Script scene removal or guide-image limit), not a revision conflict. */
export function decisionRequired<T = unknown>(error: unknown): T[] | undefined {
    if (!(error instanceof ApiError) || error.status !== 409) return undefined;
    const needsDecision = (error.body as { needsDecision?: unknown } | undefined)?.needsDecision;
    return Array.isArray(needsDecision) ? needsDecision as T[] : undefined;
}

/** Trace id of a response: server header first, then the body. Open it under `<project>/.studio/runs` or Langfuse. */
export function responseTraceId(response: Response | undefined, data?: any): string | undefined {
    const id = response?.headers.get('x-trace-id') || data?.traceId || data?.diagnostics?.traceId;
    return typeof id === 'string' && id ? id : undefined;
}

let lastTrace: string | undefined;
/** Most recent trace id the server returned; handy for bug reports. */
export function lastTraceId() { return lastTrace; }
const capturedByApiFetch = new WeakSet<object>();

function defaultAction(url: string, body: any): string | undefined {
    if (url === '/api/skills/execute' && typeof body?.skillId === 'string') return `skill.${body.skillId}`;
    return undefined;
}

function projectIdFromRequest(url: string, body: unknown): string | undefined {
    const projectSegment = url.match(/^\/api\/projects\/([^/?]+)/)?.[1];
    if (projectSegment && !['create', 'open', 'pick-directory', 'default-location'].includes(projectSegment)) {
        return projectSegment;
    }
    const bodyProjectId = body && typeof body === 'object' ? (body as { projectId?: unknown }).projectId : undefined;
    return typeof bodyProjectId === 'string' && bodyProjectId ? bodyProjectId : undefined;
}

const RATINGS_ROUTE_RE = /^\/api\/projects\/[^/]+\/ratings(?:\/|$|\?)/;

/**
 * Calls that change nothing in the project before they answer: they ask a model, or start a job that saves its own
 * result. They wait for the saves before them, so they see what was just typed, but no save waits for them, and
 * stopping one loses nothing. Anything unknown counts as a save; `saveRoutes.test.ts` has every new route sorted.
 */
const ASKS = [
    /\/nodes\/[^/]+\/plans\/[^/]+\/ways$/,
    /\/writing\/(next-question|review-answers|story-part|screenplay|alternatives)$/,
    /\/ai\/writing-partner$/,
    /\/assets\/[^/]+\/draft-identity$/,
];
const JOB_STARTS = [
    /\/nodes\/[^/]+\/keyframes(\/change)?$/,
    /\/built-places$/,
    /\/built-places\/plan$/,
    /\/built-places\/[^/]+\/(build|parts\/[^/]+\/rebuild)$/,
    /\/shot-plan-batch$/,
    /\/take-batch$/,
    /\/motion\/export$/,
    /\/exports\/[^/]+\/reveal$/,
];
const isOneOf = (list: RegExp[], url: string) => /^\/api\/projects\/[^/]+\//.test(url) && list.some((route) => route.test(url));
export const waitsForSaves = (url: string) => isOneOf(ASKS, url) || isOneOf(JOB_STARTS, url);

/** Long-running jobs stay outside the authoring write queue. */
export function isAuthoringWrite(url: string, method: string) {
    if (['GET', 'HEAD'].includes(method)) return false;
    if (/^\/api\/tree\/(branch|active-cut)$/.test(url)) return true;
    if (!/^\/api\/projects\/[^/]+(?:\/|$)/.test(url)) return false;
    if (RATINGS_ROUTE_RE.test(url)) return false;
    if (method === 'POST' && waitsForSaves(url)) return false;
    // Gallery deletes re-check references in the project lock; an in-use 409 is not a save conflict.
    if (method === 'DELETE' && /\/generations$/.test(url)) return false;
    if (/\/timelines\/[^/]+\/(prepare|export|source-export|job)(?:\/|$)/.test(url)) return false;
    if (method === 'POST' && /\/scripts\/[^/]+\/(?:lines\/[^/]+\/voice|read)$/.test(url)) return false;
    // Storyboard frame renders are jobs: they never write the project, so they must not wait on or block authoring saves.
    if (/\/plans\/[^/]+\/frames$/.test(url) || /\/plan-frames\/batch$/.test(url)) return false;
    if (/\/move-clips\/(frames|encode)$/.test(url)) return false;
    // Asks what a frame would be made from. Writes nothing.
    if (/\/keyframes\/inputs$/.test(url)) return false;
    // Holds cameras against a 3D set. Its answers are no part of the project.
    if (/\/built-places\/[^/]+\/check-cameras$/.test(url)) return false;
    if (/\/jobs\/[^/]+\/cancel$/.test(url)) return false;
    if (/\/shot-video\/[^/]+\/(review|generate)$/.test(url)) return false;
    return !/\/(copy|restore|save-as|duplicate|remove|render-overlay|synthesize-[^/]+|workflows)(?:\/|$)/.test(url)
        && (!/\/comfy\/jobs(?:\/|$)/.test(url) || /\/attach$/.test(url));
}

/** The server refused to approve a camera or a frame, or to add a camera. That is an answer: no work is left unsaved. */
const refusedAnswer = (url: string, error: unknown) =>
    error instanceof ApiError && error.status === 422 && /\/(shots\/[^/]+\/cameras|cameras\/[^/]+\/approve|keyframe-approval)$/.test(url);

/** Same-origin transport. Ordinary writes execute in order against acknowledged revisions. */
export async function apiFetch(input: string, init: ApiRequestInit = {}): Promise<Response> {
    const { errorToast = true, action, prepare, rebases = false, step, ...requestInit } = init;
    const url = input;
    const method = (init.method ?? 'GET').toUpperCase();
    const mutation = !['GET', 'HEAD'].includes(method);
    let body: any;
    if (typeof init.body === 'string') {
        try { body = JSON.parse(init.body); } catch { /* Non-JSON bodies are unchanged. */ }
    }
    const projectId = projectIdFromRequest(url, body);
    const actionName = action ?? defaultAction(url, body);
    const tracked = Boolean(projectId && isAuthoringWrite(url, method));
    const state = tracked ? projectSaveState(projectId!) : undefined;
    const enqueuedRevision = projectId ? revisions.get(projectId) : undefined;
    const send = async () => {
        let sentRevision: string | null = null;
        let sentBody = requestInit.body;
        let responseData: unknown;
        try {
            if (state?.getSnapshot().status === 'conflict') throw new ApiError('Project changed elsewhere. Review the latest project before saving.', 409);
            const headers = new Headers(init.headers);
            headers.set('x-studio-token', await sessionToken());
            headers.set('x-studio-session', editSessionId());
            if (step) headers.set('x-studio-step', step);
            const prepared = prepare?.();
            if (prepared) headers.set('x-project-revision', String(prepared.revision));
            if (actionName && /^[\w.:-]{1,80}$/.test(actionName)) headers.set('x-studio-action', actionName);
            const revision = projectId ? revisions.get(projectId) : undefined;
            if (mutation && revision !== undefined && !RATINGS_ROUTE_RE.test(url) && !isOneOf(ASKS, url) && !/\/timelines\/[^/]+\/prepare$/.test(url) && !/\/move-clips\/(frames|encode)$/.test(url) && !headers.has('x-project-revision')) headers.set('x-project-revision', String(revision));
            sentRevision = headers.get('x-project-revision');
            // Rebase only the revision of a request queued behind our own writes.
            const requestBody = prepared ? prepared.body : tracked && !new Headers(init.headers).has('x-project-revision') && body && body.revision === enqueuedRevision && revision !== undefined
                ? JSON.stringify({ ...body, revision }) : requestInit.body;
            if (tracked && requestBody instanceof FormData && revision !== undefined && requestBody.get('revision') === String(enqueuedRevision)) {
                requestBody.set('revision', String(revision));
            }
            sentBody = requestBody;
            let response = await fetch(url, { ...requestInit, body: requestBody, headers });
            if (response.status === 401) {
                // The server mints a new token on every restart. The token check runs before any handler,
                // so a rejected request had no effect and can be replayed once with a fresh token.
                tokenPromise = null;
                headers.set('x-studio-token', await sessionToken());
                response = await fetch(url, { ...requestInit, body: requestBody, headers });
                if (response.status === 401) tokenPromise = null;
            }
            const contentType = response.headers.get('content-type') ?? '';
            const data = contentType.includes('application/json')
                ? await response.clone().json().catch(() => null) : null;
            responseData = data !== null
                ? data
                : (!response.ok && isFullPayloadsEnabled() && contentType.toLowerCase().startsWith('text/'))
                    ? await response.clone().text().catch(() => undefined)
                    : undefined;
            const traceId = responseTraceId(response, data);
            if (traceId) lastTrace = traceId;
            if (!response.ok || data?.success === false) {
                const message = data?.error || `Request failed (${response.status})`;
                throw new ApiError(message, response.status, data?.diagnostics, traceId, data !== null, data ?? undefined);
            }
            const project = data?.project || (data?.id && data?.nodes ? data : null);
            if (project) {
                rememberProjectRevision(project);
                if (state) state.acknowledge();
                if (mutation && typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('studio:project-saved', { detail: project }));
                }
            }
            return response;
        } catch (error) {
            const provider = error instanceof ApiError ? (error.diagnostics as { provider?: unknown } | undefined)?.provider : undefined;
            const engine = provider ?? body?.modelEngine;
            if (typeof engine === 'string' && !init.signal?.aborted) invalidatePreflight(engine);
            if (error && typeof error === 'object') capturedByApiFetch.add(error);
            captureApiFailure(error, {
                url,
                method,
                action: actionName,
                projectId,
                requestBody: typeof sentBody === 'string' ? sentBody : undefined,
                responseBody: responseData,
            });
            const message = error instanceof Error ? error.message : 'Changes could not be saved';
            // Nothing was saved and the caller asks the user; the project is not in conflict.
            if (decisionRequired(error)) throw error;
            if (rebases && error instanceof ApiError && error.status === 409 && !state?.getSnapshot().error) throw error;
            if (state && !refusedAnswer(url, error)) {
                const retryable = !(error instanceof ApiError) || error.status >= 500;
                const retry = retryable && (method === 'PATCH' || /^\/api\/projects\/[^/]+\/save$/.test(url)) && sentRevision !== null
                    ? async () => {
                        const headers = new Headers(init.headers);
                        headers.set('x-project-revision', sentRevision!);
                        await apiFetch(input, { ...init, prepare: undefined, headers, body: sentBody, errorToast: false });
                    } : undefined;
                state.fail(message, error instanceof ApiError && error.status === 409, retry);
            }
            if (mutation && errorToast) toast.error(message);
            // Never replace project state with a fresh GET after failure: drafts still belong to the user.
            throw error;
        }
    };
    if (state) return state.enqueue(send);
    if (projectId && method === 'POST' && waitsForSaves(url)) await projectSaveState(projectId).earlierWrites();
    return send();
}
export async function apiJson<T = any>(url: string, init?: ApiRequestInit): Promise<T> {
    return (await apiFetch(url, init)).json();
}

export interface SseStatusEvent {
    phase: 'starting' | 'generating' | 'parsing';
    message: string;
}

export async function postSse<T = any>(
    url: string,
    body: unknown,
    options: {
        signal?: AbortSignal;
        headers?: Record<string, string>;
        onStatus?: (status: SseStatusEvent) => void;
        onChunk?: (text: string) => void;
    } = {},
): Promise<T> {
    const requestBody = JSON.stringify(body);
    let sseErrorPayload: unknown;
    try {
        const response = await apiFetch(url, {
            errorToast: false,
            method: 'POST',
            signal: options.signal,
            headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
                ...options.headers,
            },
            body: requestBody,
        });

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('text/event-stream') || !response.body) {
            return await response.json();
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let donePayload: T | undefined;

        const handleFrame = (rawFrame: string) => {
            if (!rawFrame.trim()) return;
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of rawFrame.split(/\r?\n/)) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
            }
            if (!dataLines.length) return;
            const parsed = JSON.parse(dataLines.join('\n'));
            if (eventName === 'status') options.onStatus?.(parsed);
            else if (eventName === 'chunk' && typeof parsed?.text === 'string') options.onChunk?.(parsed.text);
            else if (eventName === 'error') {
                const traceId = parsed?.diagnostics?.traceId ?? responseTraceId(response);
                if (traceId) lastTrace = traceId;
                sseErrorPayload = parsed;
                throw new ApiError(parsed?.error || 'Request failed.', 502, parsed?.diagnostics, traceId, true);
            }
            else if (eventName === 'done') donePayload = parsed as T;
        };

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() ?? '';
            for (const part of parts) handleFrame(part);
        }
        if (buffer.trim()) handleFrame(buffer);
        if (donePayload === undefined) throw new Error('Stream ended before a final response arrived.');
        if ((donePayload as { success?: boolean } | null)?.success === false) {
            const engine = (body as { modelEngine?: string } | undefined)?.modelEngine;
            if (typeof engine === 'string') invalidatePreflight(engine);
        }
        return donePayload;
    } catch (error) {
        if (!(error && typeof error === 'object' && capturedByApiFetch.has(error))) {
            const provider = (sseErrorPayload as { diagnostics?: { provider?: unknown } } | undefined)?.diagnostics?.provider;
            const engine = provider ?? (body as { modelEngine?: string } | undefined)?.modelEngine;
            if (typeof engine === 'string' && !options.signal?.aborted) invalidatePreflight(engine);
            captureApiFailure(error, {
                url,
                method: 'POST',
                action: defaultAction(url, body),
                projectId: projectIdFromRequest(url, body),
                requestBody,
                responseBody: sseErrorPayload,
            });
        }
        throw error;
    }
}
