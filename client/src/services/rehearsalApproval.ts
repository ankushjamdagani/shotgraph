// Approving a rehearsal: the server approves it (or refuses with spec issues), then the client renders the previs
// start and end frames and uploads them, so keyframes are drawn over the approved composition.
import type { PrevisSpecIssue } from '../../../server/src/services/previsLayout';
import type { FilmProject } from '../types';

export type ApiFetchLike = (url: string, init?: RequestInit & { errorToast?: boolean }) => Promise<Response>;

export interface CapturedFrames { startBase64: string; endBase64?: string }

export class SpecMismatchError extends Error {
  constructor(message: string, readonly reasons: string[], readonly issues: PrevisSpecIssue[]) { super(message); }
}

export interface ApproveInput {
  apiFetch: ApiFetchLike;
  projectId: string;
  previsId: string;
  /** Renders the approved rehearsal's start (t = 0) and end (t = duration) frames. Called only after approval succeeds. */
  capture: (project: FilmProject) => Promise<CapturedFrames>;
}

const json = { 'Content-Type': 'application/json' };

/** Approve, capture, upload. Returns the project with `approvedRehearsal.frames` set. */
export async function approveRehearsalWithFrames({ apiFetch, projectId, previsId, capture }: ApproveInput): Promise<FilmProject> {
  const approve = await apiFetch(`/api/projects/${projectId}/nodes/${previsId}/approve-rehearsal`, { method: 'POST', errorToast: false });
  const approved = await approve.json();
  if (!approve.ok) {
    const reasons: string[] = Array.isArray(approved.reasons) ? approved.reasons : [];
    if (reasons.length) throw new SpecMismatchError(approved.error || 'The previs does not match the shot plan spec.', reasons, approved.issues ?? []);
    throw new Error(approved.error || 'Could not approve the rehearsal.');
  }
  const rehearsal = (approved.project as FilmProject).nodes[previsId]?.approvedRehearsal;
  if (!rehearsal) throw new Error('The approved rehearsal is missing.');
  const frames = await capture(approved.project);
  const upload = await apiFetch(`/api/projects/${projectId}/nodes/${previsId}/rehearsal-frames`, {
    method: 'POST', errorToast: false, headers: json,
    body: JSON.stringify({ rehearsalId: rehearsal.id, ...frames }),
  });
  const uploaded = await upload.json();
  if (!upload.ok) throw new Error(uploaded.error || 'The rehearsal was approved but its frames could not be saved.');
  return uploaded.project;
}
