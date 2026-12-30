import { useEffect, useRef, useState } from 'react';
import { missingSetWords, onMissingSets, type MissingSet } from '../../services/missingSets';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from '../ui';

/** Asks before 3D sets are made that the pressed button did not name. Mounted once, for every editor. */
export function MissingSetsDialog() {
  const [sets, setSets] = useState<MissingSet[] | null>(null);
  const answer = useRef<((make: boolean) => void) | null>(null);
  useEffect(() => onMissingSets((next) => {
    answer.current?.(false);
    setSets(next);
    return new Promise((resolve) => { answer.current = resolve; });
  }), []);
  const settle = (make: boolean) => {
    answer.current?.(make);
    answer.current = null;
    setSets(null);
  };
  if (!sets) return null;
  const { title, text, button } = missingSetWords(sets);
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) settle(false); }}>
      <AlertDialogContent>
        <div className="p-7">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel asChild><Button variant="secondary">Not now</Button></AlertDialogCancel>
          <Button variant="primary" onClick={() => settle(true)}>{button}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
