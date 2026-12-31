import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

export interface NoteProps { title: string; children?: ReactNode; actions?: ReactNode; alert?: boolean; /** Good news, or only to know. */ calm?: boolean }

/** Something about this shot that asks for a decision. What can wait goes into `Warnings`, not into the panel. */
export function Note({ title, children, actions, alert, calm }: NoteProps) {
  return (
    <section role={alert ? 'alert' : 'note'} className={`space-y-2 rounded-lg border p-3 ${calm ? 'border-subtle' : alert ? 'border-danger/60' : 'border-warning/60'}`}>
      <h3 className="flex items-start gap-2 text-sm font-semibold">{!calm && <TriangleAlert aria-hidden className={`mt-0.5 size-4 shrink-0 ${alert ? 'text-danger' : 'text-warning'}`} />}{title}</h3>
      {children && <div className="text-xs leading-relaxed text-text-secondary">{children}</div>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}
