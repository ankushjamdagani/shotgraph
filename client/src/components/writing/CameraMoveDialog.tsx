import { useEffect, useRef, useState } from 'react';
import type { CamerasLeftBehind } from '../../../../server/src/domain/cameraMoves';
import { cameraMoveWords, onCameraMoveQuestion } from '../../services/cameraMoves';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from '../ui';

/** Asks before a shot moves away from the place its cameras were made for. Mounted once, for every editor. */
export function CameraMoveDialog() {
  const [left, setLeft] = useState<CamerasLeftBehind[] | null>(null);
  const answer = useRef<((move: boolean) => void) | null>(null);
  useEffect(() => onCameraMoveQuestion((next) => {
    answer.current?.(false);
    setLeft(next);
    return new Promise((resolve) => { answer.current = resolve; });
  }), []);
  const settle = (move: boolean) => {
    answer.current?.(move);
    answer.current = null;
    setLeft(null);
  };
  if (!left) return null;
  const { title, text, shots } = cameraMoveWords(left);
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) settle(false); }}>
      <AlertDialogContent>
        <div className="p-7">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
          {shots.length > 0 && (
            <ul className="mt-3 max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-text-secondary">
              {shots.map((shot, index) => <li key={index}>{shot}</li>)}
            </ul>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel asChild><Button variant="secondary">Leave it</Button></AlertDialogCancel>
          <Button variant="primary" onClick={() => settle(true)}>{title.startsWith('Move the shots') ? 'Move the shots' : 'Move the shot'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
