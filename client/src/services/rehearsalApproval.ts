// Approving a rehearsal: the server approves it (or refuses with spec issues), then the client renders the previs
// start and end frames and uploads them, so keyframes are drawn over the approved composition.
import { approvedCameraOf } from '../../../server/src/domain/shotCameras';
import type { PrevisSpecIssue } from '../../../server/src/services/previsLayout';
import type { FilmProject } from '../types';

export type ApiFetchLike = (url: string, init?: RequestInit & { errorToast?: boolean; rebases?: boolean }) => Promise<Response>;

export interface CapturedFrames { startBase64: string; endBase64?: string }

export class SpecMismatchError extends Error {
  constructor(message: string, readonly reasons: string[], readonly issues: PrevisSpecIssue[]) { super(message); }
}

export interface ApproveInput {
  apiFetch: ApiFetchLike;
  projectId: string;
  previsId: string;
  /** The shot plan whose rehearsal is approved. */
  planId: string;
  /** Without it the one in use is approved. */
  cameraId?: string;
  /** Renders the approved rehearsal's start (t = 0) and end (t = duration) frames. Called only after approval succeeds. */
  existing?: { project: FilmProject; shotId: string };
  capture: (project: FilmProject) => Promise<CapturedFrames>;
}

const json = { 'Content-Type': 'application/json' };

/** Approve (creating or updating the shot's Shot), capture, upload. Returns the project with the frames set, and the Shot id. */
export async function approveRehearsalWithFrames({ apiFetch, projectId, previsId, planId, cameraId = 'in-use', capture, existing }: ApproveInput): Promise<{ project: FilmProject; shotId: string }> {
  const approved = existing ?? await (async () => {
    const approve = await apiFetch(`/api/projects/${projectId}/nodes/${previsId}/shots/${encodeURIComponent(planId)}/cameras/${cameraId}/approve`, { method: 'POST', errorToast: false });
    const approved = await approve.json();
    if (!approve.ok) {
      const reasons: string[] = Array.isArray(approved.reasons) ? approved.reasons : [];
      if (reasons.length) throw new SpecMismatchError(approved.error || 'The previs does not match the shot plan spec.', reasons, approved.issues ?? []);
      throw new Error(approved.error || 'Could not approve the rehearsal.');
    }
    return approved;
  })();
  const rehearsal = approvedCameraOf(approved.project, (approved.project as FilmProject).nodes[previsId], planId)?.approvedRehearsal;
  if (!rehearsal) throw new Error('The approved rehearsal is missing.');
  const frames = await capture(approved.project);
  const upload = await apiFetch(`/api/projects/${projectId}/nodes/${previsId}/shots/${encodeURIComponent(planId)}/rehearsal-frames`, {
    method: 'POST', errorToast: false, headers: json,
    body: JSON.stringify({ rehearsalId: rehearsal.id, ...frames }),
  });
  const uploaded = await upload.json();
  if (!upload.ok) throw new Error(uploaded.error || 'The rehearsal was approved but its frames could not be saved.');
  return { project: uploaded.project, shotId: approved.shotId };
}
