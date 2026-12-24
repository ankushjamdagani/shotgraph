import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { startAudition } from '../../services/audioAudition';
import type { AssemblyDocument } from './productionAssembly';

/** The edited cut with its undo history. A drag is one step in it, however many changes it made. */
export function useAssemblyHistory({ initial, document: controlledDocument, scope, canEdit, onChange, onEditing, onScope }: {
  initial: AssemblyDocument;
  document?: AssemblyDocument;
  /** Changes when the cut was replaced from outside, which starts a new history. */
  scope?: string;
  canEdit: boolean;
  onChange?: (doc: AssemblyDocument) => void;
  onEditing?: (editing: boolean) => void;
  onScope?: (doc: AssemblyDocument) => void;
}) {
  const [localDoc, setLocalDoc] = useState<AssemblyDocument>(initial);
  const doc = controlledDocument ?? localDoc;
  // Set as soon as it changes, not on the next render: a drag can end before its last move is drawn.
  const docRef = useRef(doc);
  docRef.current = doc;
  const setDoc: Dispatch<SetStateAction<AssemblyDocument>> = action => {
    const next = typeof action === 'function' ? action(docRef.current) : action;
    docRef.current = next;
    if (controlledDocument) onChange?.(next); else setLocalDoc(next);
  };
  const [, updateHistory] = useState(0);
  const history = useRef<AssemblyDocument[]>([]),
    future = useRef<AssemblyDocument[]>([]);
  const gesture = useRef(false),
    pendingSnapshot = useRef<AssemblyDocument | undefined>(undefined);
  const change = (next: AssemblyDocument) => {
    if (next === docRef.current) return;
    if (!pendingSnapshot.current) pendingSnapshot.current = docRef.current;
    setDoc(next);
  };
  const beginGesture = () => {
    pendingSnapshot.current ??= docRef.current;
    gesture.current = true;
    onEditing?.(true);
  };
  const endGesture = () => {
    gesture.current = false;
    if (pendingSnapshot.current && pendingSnapshot.current !== docRef.current) {
      history.current.push(pendingSnapshot.current);
      future.current = [];
      pendingSnapshot.current = undefined;
      lastNotified.current = docRef.current;
      updateHistory((n) => n + 1);
    }
    onChange?.(docRef.current);
    onEditing?.(false);
  };
  const cancelGesture = () => {
    const previous = pendingSnapshot.current;
    pendingSnapshot.current = undefined;
    gesture.current = false;
    if (previous) {
      lastNotified.current = previous;
      setDoc(previous);
    }
    onEditing?.(false);
  };
  const undo = (redo = false) => {
    const from = redo ? future : history,
      to = redo ? history : future;
    const next = from.current.pop();
    if (!next) return;
    to.current.push(docRef.current);
    pendingSnapshot.current = undefined;
    lastNotified.current = next;
    setDoc(next);
    onChange?.(next);
  };
  const lastNotified = useRef(doc);
  const lastScope = useRef(scope);
  useEffect(() => {
    if (lastScope.current !== scope) {
      lastScope.current = scope;
      lastNotified.current = doc;
      pendingSnapshot.current = undefined;
      history.current = [];
      future.current = [];
      onScope?.(doc);
      updateHistory((count) => count + 1);
      return;
    }
    if (doc === lastNotified.current || !canEdit) {
      lastNotified.current = doc;
      return;
    }
    const before = lastNotified.current;
    onChange?.(doc);
    const timeout = window.setTimeout(() => {
      // The end of a drag already recorded it.
      if (lastNotified.current === doc) return;
      if (!gesture.current) {
        history.current.push(pendingSnapshot.current ?? before);
        future.current = [];
        pendingSnapshot.current = undefined;
      }
      lastNotified.current = doc;
      updateHistory((n) => n + 1);
    }, 150);
    return () => clearTimeout(timeout);
  }, [doc, onChange, scope, canEdit]);
  return { doc, setDoc, docRef, change, beginGesture, endGesture, cancelGesture, undo,
    canUndo: history.current.length > 0, canRedo: future.current.length > 0 };
}

/** Where the film is and whether it runs. Only one thing on the page makes sound at a time. */
export function usePlayback() {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const run = startAudition();
    const pause = () => setPlaying(false);
    run.signal.addEventListener('abort', pause, { once: true });
    return () => {
      run.signal.removeEventListener('abort', pause);
      run.abort();
    };
  }, [playing]);
  return { time, setTime, playing, setPlaying };
}

/** Moves the playhead while the film runs, inside `loop` when there is one. */
export function usePlaybackClock({ playing, buffering, total, loop, setTime, setPlaying }: {
  playing: boolean;
  buffering: boolean;
  total: number;
  loop?: { start: number; end: number };
  setTime: Dispatch<SetStateAction<number>>;
  setPlaying: (playing: boolean) => void;
}) {
  useEffect(() => {
    if (!playing || buffering) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - last) / 1000;
      last = now;
      setTime((t) => {
        const start = loop?.start ?? 0;
        if (t + delta >= (loop?.end ?? total)) {
          if (loop) return start;
          setPlaying(false);
          return total;
        }
        return t < start ? start : t + delta;
      });
    }, 33);
    return () => clearInterval(timer);
  }, [playing, buffering, loop?.start, loop?.end, total]);
}
