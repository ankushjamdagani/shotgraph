import { Button } from '../../../ui/button';
import { toast } from '../../../../services/toastService';

export function WordsSent({ rows, copy, open }: {
  rows: { name: string; text: string; from?: string }[]; copy: string; open?: (name: string) => void;
}) {
  return <details className="rounded-lg border border-control px-3 text-sm">
    <summary className="cursor-pointer py-2 font-medium">Words sent along</summary>
    <dl className="space-y-3 border-t border-subtle py-3">
      {rows.map(({ name, text, from }) => <div key={name}>
        <dt className="text-xs text-text-secondary">{name}{from && <button className="ml-3 underline" onClick={() => open?.(from)}>{from}</button>}</dt>
        <dd className="whitespace-pre-wrap break-words">{text}</dd>
      </div>)}
    </dl>
    <Button size="sm" variant="quiet" onClick={() => void navigator.clipboard.writeText(copy).then(() => toast.success('Copied')).catch(() => toast.error('Could not copy the words.'))}>Copy</Button>
  </details>;
}
