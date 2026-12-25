import { useCallback, useEffect, useRef, useState } from 'react';
import { toast as sonner } from 'sonner';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';
import type { ToolHistory } from '../writing/FloatingTools';
import type { ScriptDraftState } from '../writing/ScriptEditor';
import { isTextField, midSentence, undoShortcut, type UndoDirection } from './undoKeys';

type Steps = Partial<Record<UndoDirection, { id: string; label: string }>>;

/** Undo and redo of this tab's saved edits. `busy` while one runs: nothing may be typed over the project it brings. */
export function useProjectUndo(deps: {
  project: FilmProject;
  /** Off where another undo is in charge, such as the cut's. */
  enabled: boolean;
  /** Saves every open editor; false when one could not be saved. */
  flush: () => Promise<boolean>;
  scriptDraftState: () => ScriptDraftState;
  onUpdate: (project: FilmProject) => void;
}): { history?: ToolHistory; busy: boolean } {
  const { project, enabled } = deps;
  const latest = useRef(deps);
  latest.current = deps;
  const url = `/api/projects/${encodeURIComponent(project.id)}/undo`;
  const [steps, setSteps] = useState<Steps>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    apiJson<{ history: Steps }>(url).then(({ history }) => { if (active) setSteps(history); }).catch(() => {});
    return () => { active = false; };
  }, [url, project.revision]);

  const run = useCallback(async (direction: UndoDirection) => {
    if (running.current) return;
    running.current = true;
    const focused = document.activeElement;
    setBusy(true);
    try {
      if (!(await latest.current.flush())) return void toast.warning('Finish or fix your open edits first.');
      // What was just saved is the last action now.
      const { history } = await apiJson<{ history: Steps }>(url);
      // A draft that cannot be saved yet would later be saved over the undone script.
      if (latest.current.scriptDraftState() !== 'saved') return void toast.warning('Finish the change in the script first.');
      const step = history[direction];
      if (!step) return setSteps(history);
      const result = await apiJson<{ project: FilmProject; history: Steps }>(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases: true,
        body: JSON.stringify({ direction, stepId: step.id }),
      });
      latest.current.onUpdate(result.project);
      setSteps(result.history);
      // At the foot of the page it would cover the buttons, which are often pressed again.
      sonner.info(`${direction === 'undo' ? 'Undid' : 'Redid'}: ${midSentence(step.label)}`, { id: 'project-undo', position: 'top-center', duration: 3000 });
    } catch (error) {
      toast.warning(error instanceof Error ? error.message : 'Nothing was changed.');
    } finally {
      running.current = false;
      setBusy(false);
      // The page is inert meanwhile, which drops the focus.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && focused instanceof HTMLElement) focused.focus({ preventScroll: true });
      });
    }
  }, [url]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = undoShortcut(event, isTextField(event.target));
      if (!direction || document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]')) return;
      event.preventDefault();
      void run(direction);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, run]);

  const tool = (direction: UndoDirection) => {
    const step = steps[direction];
    return step && { label: midSentence(step.label), run: () => void run(direction) };
  };
  return { history: enabled ? { undo: tool('undo'), redo: tool('redo') } : undefined, busy };
}
