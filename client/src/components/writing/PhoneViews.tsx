import { cn } from '../ui/cn';
import type { PageSection } from './writingUtils';

/** On a phone the page is taken apart into these, one on screen at a time. */
export type PhoneView = 'write' | 'shots' | 'film';
const VIEWS: { id: PhoneView; name: string }[] = [{ id: 'write', name: 'Write' }, { id: 'shots', name: 'Shots' }, { id: 'film', name: 'Film' }];

export const viewOf = (section: PageSection): PhoneView => (section === 'edit' ? 'film' : section === 'scene' ? 'shots' : 'write');

export function PhoneViews({ view, onView }: { view: PhoneView; onView: (view: PhoneView) => void }) {
  return (
    <nav aria-label="Views" data-art-exclusion className="relative z-30 grid shrink-0 grid-cols-3 border-t border-subtle bg-app pb-[env(safe-area-inset-bottom)]">
      {VIEWS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-current={view === id ? 'page' : undefined}
          onClick={() => onView(id)}
          className={cn(
            'relative h-14 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
            view === id ? 'font-semibold text-text-primary before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-text-primary' : 'text-text-muted',
          )}
        >
          {name}
        </button>
      ))}
    </nav>
  );
}
