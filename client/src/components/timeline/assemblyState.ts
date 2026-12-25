import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useSoleSound } from '../../services/soleSound';
import type { AssemblyDocument } from './productionAssembly';

/** The edited cut. A drag may be called off; everything else is taken back with the project's own undo. */
export function useAssemblyDraft({ initial, document: controlledDocument, scope, onChange, onEditing, onScope }: {
  initial: AssemblyDocument;
  document?: AssemblyDocument;
  /** Changes when the cut was replaced from outside. */
  scope?: string;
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
    if (next === docRef.current) return;
    docRef.current = next;
    if (!controlledDocument) setLocalDoc(next);
    onChange?.(next);
  };
  const beforeGesture = useRef<AssemblyDocument | undefined>(undefined);
  const beginGesture = () => {
    beforeGesture.current ??= docRef.current;
    onEditing?.(true);
  };
  const endGesture = () => {
    beforeGesture.current = undefined;
    onEditing?.(false);
  };
  const cancelGesture = () => {
    if (beforeGesture.current) setDoc(beforeGesture.current);
    endGesture();
  };
  const lastScope = useRef(scope);
  useEffect(() => {
    if (lastScope.current === scope) return;
    lastScope.current = scope;
    beforeGesture.current = undefined;
    onScope?.(doc);
  }, [scope]);
  return { doc, setDoc, docRef, beginGesture, endGesture, cancelGesture };
}

/** Where the film is and whether it runs. Only one thing on the page makes sound at a time. */
export function usePlayback() {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  useSoleSound(playing, () => setPlaying(false));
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
