import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ShotGenerationBrief } from '../../../../../../server/src/services/shotGenerationBrief';
import { apiJson } from '../../../../services/api';
import type { FilmProject, VersionNode } from '../../../../types';
import { useHudDraft } from '../../../canvas/graph/HudDraftContext';

// The words for the next take only. They are kept here and not in the project, and outlive the room: a take may
// be done while another shot is open.
interface Note { text: string; /** What went with a take that is on its way. */ sent?: { text: string; jobId: string } }
const notes = new Map<string, Note>();
const listeners = new Set<() => void>();
const change = (shotId: string, note?: Note) => {
  if (note) notes.set(shotId, note); else notes.delete(shotId);
  listeners.forEach((listener) => listener());
};
const listen = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A take is saved under the id of its job. */
export const takeOfJob = (jobId: string) => `node_comfy_${jobId}`;

export function useTakeNote(shotId: string, nodes: FilmProject['nodes']) {
  const note = useSyncExternalStore(listen, () => notes.get(shotId));
  const sent = note?.sent;
  const arrived = Boolean(sent && nodes[takeOfJob(sent.jobId)]);
  useEffect(() => {
    const now = notes.get(shotId);
    // What was typed meanwhile is for the take after it.
    if (arrived && now) change(shotId, now.text === now.sent?.text ? undefined : { text: now.text });
  }, [arrived, shotId]);
  return {
    note: note?.text ?? '',
    setNote: (text: string) => change(shotId, { ...notes.get(shotId), text }),
    noteSent: (text: string, jobId: string) => { const now = notes.get(shotId); if (now) change(shotId, { ...now, sent: { text, jobId } }); },
  };
}

/** The words and sounds that go with every take of a shot, saved as they are typed. */
export function useLastingWords(project: FilmProject, node: VersionNode, onUpdateProject: (project: FilmProject) => void) {
  const [brief, setBrief] = useState<ShotGenerationBrief>();
  const [draft, setDraft] = useState<{ extraDirection: string; performanceBeatIds: string[] }>();
  const [error, setError] = useState('');
  const url = `/api/projects/${project.id}/nodes/${node.id}/shot-brief`;
  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ brief: ShotGenerationBrief }>(url, { signal: controller.signal, errorToast: false })
      .then((result) => { if (!controller.signal.aborted) setBrief(result.brief); })
      .catch(() => {});
    return () => controller.abort();
  }, [url, project.revision]);

  const fields = draft ?? { extraDirection: node.extraDirection ?? '', performanceBeatIds: node.shotPerformanceBeatIds ?? [] };
  const sounds = brief?.performance ?? [];
  const gone = brief ? fields.performanceBeatIds.filter((id) => !sounds.some((sound) => sound.id === id)) : [];
  const save = async () => {
    if (!draft) return true;
    const sent = draft;
    setError('');
    try {
      const known = brief ?? (await apiJson<{ brief: ShotGenerationBrief }>(url)).brief;
      const result = await apiJson<{ project: FilmProject; brief: ShotGenerationBrief }>(url, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        // What left the script since is dropped, or nothing could be saved any more.
        body: JSON.stringify({ ...sent, performanceBeatIds: sent.performanceBeatIds.filter((id) => known.performance.some((sound) => sound.id === id)) }),
      });
      setBrief(result.brief);
      onUpdateProject(result.project);
      // Typing goes on while a save runs; anything newer than what was sent is kept.
      setDraft((current) => (current === sent ? undefined : current));
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The words could not be saved.');
      return false;
    }
  };
  useHudDraft(Boolean(draft), save, { valid: true, signature: draft && `${node.id}:${JSON.stringify(draft)}`, reviewOnClose: true });
  return {
    words: fields.extraDirection,
    setWords: (extraDirection: string) => setDraft({ ...fields, extraDirection }),
    planned: brief?.action,
    people: brief?.assets ?? [],
    sounds: sounds.map((sound) => ({ ...sound, on: fields.performanceBeatIds.includes(sound.id) })),
    toggle: (id: string, on: boolean) => setDraft({ ...fields, performanceBeatIds: on ? [...fields.performanceBeatIds, id] : fields.performanceBeatIds.filter((entry) => entry !== id) }),
    /** How many were timed in and are no longer in the script. */
    gone: gone.length,
    error, retry: save,
  };
}
export type LastingWords = ReturnType<typeof useLastingWords>;
