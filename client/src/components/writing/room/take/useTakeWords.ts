import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TakeNote } from '../../../../../../server/src/services/projectService';
import type { ShotGenerationBrief } from '../../../../../../server/src/services/shotGenerationBrief';
import { apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { afterSave, saveShotBrief, storedBrief, type BriefDraft, type BriefFields } from '../../../../services/shotBrief';
import type { FilmProject, VersionNode } from '../../../../types';
import { useHudDraft } from '../../../canvas/graph/HudDraftContext';
import {
  addTakeNote,
  afterSaveNotes,
  removeTakeNote,
  resolveChangeTakeArrival,
  resolveNewTakeArrival,
  updateTakeNote,
  type ChangeTakeDraft,
  type NewTakeDraft,
  type TakeNotesDraft,
} from './takeDrafts';

const newDrafts = new Map<string, NewTakeDraft>();
const changeDrafts = new Map<string, ChangeTakeDraft>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const listen = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A take is saved under the id of its job. */
export const takeOfJob = (jobId: string) => `node_comfy_${jobId}`;

const EMPTY_NEW: NewTakeDraft = { text: '', leaveOut: '' };
const EMPTY_CHANGE: ChangeTakeDraft = { text: '' };

function writeNewDraft(shotId: string, patch: Partial<NewTakeDraft>) {
  const next = { ...(newDrafts.get(shotId) ?? EMPTY_NEW), ...patch };
  if (!next.text && !next.leaveOut && next.keep === undefined && !next.sent) newDrafts.delete(shotId);
  else newDrafts.set(shotId, next);
  notify();
}

function writeChangeDraft(takeId: string, patch: Partial<ChangeTakeDraft>) {
  const next = { ...(changeDrafts.get(takeId) ?? EMPTY_CHANGE), ...patch };
  if (!next.text && !next.sent) changeDrafts.delete(takeId);
  else changeDrafts.set(takeId, next);
  notify();
}

/** Drafts for New take (note, leaveOut, keep), kept outside React per shot. */
export function useNewTakeDraft(shotId: string, nodes: FilmProject['nodes']) {
  const draft = useSyncExternalStore(listen, () => newDrafts.get(shotId)) ?? EMPTY_NEW;
  useEffect(() => {
    const current = newDrafts.get(shotId);
    if (!current?.sent) return;
    const arrived = new Set(current.sent.jobIds.filter((id) => Boolean(nodes[takeOfJob(id)])));
    if (!arrived.size) return;
    const next = resolveNewTakeArrival(current, arrived);
    if (next !== current) {
      if (!next.text && !next.leaveOut && next.keep === undefined && !next.sent) newDrafts.delete(shotId);
      else newDrafts.set(shotId, next);
      notify();
    }
  }, [nodes, shotId]);
  return {
    note: draft.text,
    leaveOut: draft.leaveOut,
    keep: draft.keep,
    setNote: (text: string) => writeNewDraft(shotId, { text }),
    setLeaveOut: (leaveOut: string) => writeNewDraft(shotId, { leaveOut }),
    setKeep: (keep: boolean) => writeNewDraft(shotId, { keep }),
    noteSent: (text: string, leaveOut: string, jobIds: string[]) => writeNewDraft(shotId, { sent: { text, leaveOut, jobIds } }),
  };
}

/** Draft for "For the whole take" on a selected take, kept outside React per take. */
export function useChangeTakeDraft(takeId: string, nodes: FilmProject['nodes']) {
  const draft = useSyncExternalStore(listen, () => changeDrafts.get(takeId)) ?? EMPTY_CHANGE;
  useEffect(() => {
    if (!takeId) return;
    const current = changeDrafts.get(takeId);
    if (!current?.sent) return;
    const arrived = new Set(current.sent.jobIds.filter((id) => Boolean(nodes[takeOfJob(id)])));
    if (!arrived.size) return;
    const next = resolveChangeTakeArrival(current, arrived);
    if (next !== current) {
      if (!next.text && !next.sent) changeDrafts.delete(takeId);
      else changeDrafts.set(takeId, next);
      notify();
    }
  }, [nodes, takeId]);
  return {
    text: draft.text,
    setText: (text: string) => { if (takeId) writeChangeDraft(takeId, { text }); },
    sentChange: (text: string, jobIds: string[]) => { if (takeId) writeChangeDraft(takeId, { sent: { text, jobIds } }); },
  };
}

/** The same words were sent once more, so now they wait for these takes. */
export function wordsSentAgain(shotId: string, after: string | undefined, jobIds: string[]) {
  const change = after ? changeDrafts.get(after) : undefined, fresh = newDrafts.get(shotId);
  if (after) { if (change?.sent) writeChangeDraft(after, { sent: { ...change.sent, jobIds } }); }
  else if (fresh?.sent) writeNewDraft(shotId, { sent: { ...fresh.sent, jobIds } });
}

/** Notes on a take, saved as they are typed. Those of a take somebody just left are still saved. */
export function useTakeNotes(project: FilmProject, take: VersionNode | undefined, onUpdateProject: (project: FilmProject) => void) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, TakeNotesDraft>>>({});
  const [error, setError] = useState('');
  const stored = take?.takeNotes ?? [];
  const draft = take && drafts[take.id];
  const notes = draft?.notes ?? stored;
  const edit = (next: TakeNote[]) => {
    if (take) setDrafts((now) => ({ ...now, [take.id]: { notes: next, base: now[take.id]?.base ?? JSON.stringify(stored) } }));
  };
  const save = async (over?: unknown): Promise<boolean> => {
    setError('');
    try {
      for (const [takeId, sent] of Object.entries(drafts)) {
        const stands = (at: FilmProject) => Boolean(at.nodes[takeId]) && (over === true || JSON.stringify(at.nodes[takeId].takeNotes ?? []) === sent.base);
        let saved = project;
        // Notes of a take that was deleted have no place any more.
        if (project.nodes[takeId]) {
          if (!stands(project)) throw new Error('These notes were changed somewhere else. Retry to save yours over them.');
          saved = (await rebasedWrite(project.id, (_revision, rebases) =>
            apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${takeId}`, {
              method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ takeNotes: sent.notes }), errorToast: false, rebases,
            }), stands)).project;
          onUpdateProject(saved);
        }
        setDrafts((now) => {
          const { [takeId]: current, ...others } = now;
          const left = afterSaveNotes(current, sent, saved.nodes[takeId]?.takeNotes);
          return left ? { ...others, [takeId]: left } : others;
        });
      }
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The notes could not be saved.');
      return false;
    }
  };
  const dirty = Object.keys(drafts).length > 0;
  useHudDraft(dirty, save, { valid: true, rebases: true, signature: dirty ? JSON.stringify(drafts) : undefined, reviewOnClose: true });

  const durationSec = Number(take?.artifacts.metadata?.durationSec);
  const maxSec = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined;
  return {
    notes,
    addNote: (atSec: number) => {
      const id = crypto.randomUUID();
      edit(addTakeNote(notes, atSec, id, maxSec));
      return id;
    },
    updateNote: (id: string, text: string) => edit(updateTakeNote(notes, id, text)),
    removeNote: (id: string) => edit(removeTakeNote(notes, id)),
    error,
    retry: () => void save(true),
  };
}

/** The words and sounds that go with every take of a shot, saved as they are typed. */
export function useLastingWords(project: FilmProject, node: VersionNode, onUpdateProject: (project: FilmProject) => void) {
  const [brief, setBrief] = useState<ShotGenerationBrief>();
  const [draft, setDraft] = useState<BriefDraft>();
  const [error, setError] = useState('');
  const url = `/api/projects/${project.id}/nodes/${node.id}/shot-brief`;
  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ brief: ShotGenerationBrief }>(url, { signal: controller.signal, errorToast: false })
      .then((result) => { if (!controller.signal.aborted) setBrief(result.brief); })
      .catch(() => {});
    return () => controller.abort();
  }, [url, project.revision]);

  const fields: BriefFields = draft ?? {
    extraDirection: node.extraDirection ?? '',
    performanceBeatIds: node.shotPerformanceBeatIds,
  };
  // What happens in the shot is in its plan already, so only what is heard is offered.
  const sounds = (brief?.performance ?? []).filter(({ inShot, on, kind }) => on || (inShot && kind !== 'action' && kind !== 'silence'));
  const edit = (next: BriefFields) => setDraft({ ...next, base: draft?.base ?? storedBrief(node) });
  const save = async (over?: unknown) => {
    if (!draft) return true;
    const sent = draft;
    setError('');
    try {
      const known = brief ?? (await apiJson<{ brief: ShotGenerationBrief }>(url)).brief;
      // Only send performanceBeatIds when a line was ticked or unticked, leaving plan defaults alone otherwise.
      const performanceBeatIds = sent.performanceBeatIds === undefined
        ? undefined
        : sent.performanceBeatIds.filter((id) => known.performance.some((sound) => sound.id === id));
      const result = await saveShotBrief(project, node, { ...sent, performanceBeatIds }, over === true);
      setBrief(result.brief);
      onUpdateProject(result.project);
      // Typing goes on while a save runs; anything newer than what was sent is kept.
      setDraft((current) => afterSave(current, sent, result.project.nodes[node.id]));
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The words could not be saved.');
      return false;
    }
  };
  useHudDraft(Boolean(draft), save, { valid: true, rebases: true, signature: draft && `${node.id}:${JSON.stringify(draft)}`, reviewOnClose: true });
  return {
    words: fields.extraDirection,
    setWords: (extraDirection: string) => edit({ ...fields, extraDirection }),
    planned: brief?.action,
    people: brief?.assets ?? [],
    sounds: sounds.map((sound) => ({
      ...sound,
      on: fields.performanceBeatIds !== undefined ? fields.performanceBeatIds.includes(sound.id) : sound.on,
    })),
    toggle: (id: string, on: boolean) => {
      const current = fields.performanceBeatIds ?? (brief?.performance.filter((b) => b.on).map((b) => b.id) ?? node.shotPerformanceBeatIds ?? []);
      edit({ ...fields, performanceBeatIds: on ? [...current, id] : current.filter((entry) => entry !== id) });
    },
    gone: brief && fields.performanceBeatIds ? fields.performanceBeatIds.filter((id) => !brief.performance.some((sound) => sound.id === id)).length : 0,
    error,
    retry: () => save(true),
  };
}
export type LastingWords = ReturnType<typeof useLastingWords>;
