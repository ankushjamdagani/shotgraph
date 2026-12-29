import { useMemo, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { Dialog as Primitive } from 'radix-ui';
import { ArrowRight, PenLine, Search, Sparkles } from 'lucide-react';
import type { FilmProject } from '../../types';
import { AssetFace } from '../cast/AssetFace';
import { Dialog } from '../ui/dialog';
import { ShotPicture } from '../writing/ShotFrame';
import { findItems, markWords, type FindGroup, type FindItem } from './findItems';

const ICON: Partial<Record<FindGroup, typeof PenLine>> = { Script: PenLine, Steps: ArrowRight, Do: Sparkles };

/** Finds anything in the film by its name or words, and what can be done, from everywhere (⌘K). */
export function CommandPalette({ project, isOpen, onClose, items }: {
  project: FilmProject;
  isOpen: boolean;
  onClose: () => void;
  /** Asked for once it opens. */
  items: () => FindItem[];
}) {
  const chosen = useRef<FindItem | null>(null);
  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-enter motion-reduce:animate-none" />
        <Primitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-3 z-50 w-[calc(100%-24px)] max-w-[680px] -translate-x-1/2 overflow-hidden rounded-dialog border border-control bg-surface text-text-primary shadow-dialog outline-none sm:top-[104px]"
          onCloseAutoFocus={(event) => {
            // What was chosen puts the focus where it leads.
            const item = chosen.current;
            chosen.current = null;
            if (!item) return;
            event.preventDefault();
            item.run();
          }}
        >
          <Primitive.Title className="sr-only">Find</Primitive.Title>
          <FindList project={project} items={items} onChoose={(item) => {
            chosen.current = item;
            onClose();
          }} />
        </Primitive.Content>
      </Primitive.Portal>
    </Dialog>
  );
}

function FindList({ project, items, onChoose }: { project: FilmProject; items: () => FindItem[]; onChoose: (item: FindItem) => void }) {
  const [query, setQuery] = useState('');
  // The film as it was on opening, so rows do not move under the pointer while something is being made.
  const [all] = useState(items);
  const groups = useMemo(() => findItems(all, query), [all, query]);
  return (
    <Command label="Find" shouldFilter={false} loop>
      <div className="flex h-[60px] items-center gap-3 border-b border-subtle px-5">
        <Search className="size-[18px] shrink-0 text-text-muted" aria-hidden="true" />
        <Command.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder="Find a shot, scene, person, place or line, or something to do"
          className="h-full min-w-0 flex-1 bg-transparent text-writing text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      </div>
      <Command.List className="max-h-[min(60vh,520px)] overflow-y-auto overscroll-contain p-2">
        <Command.Empty className="px-3 py-10 text-center text-sm text-text-muted">Nothing in this film is called that.</Command.Empty>
        {groups.map(({ group, items: rows, total }) => (
          <Command.Group
            key={group}
            heading={total > rows.length ? `${group}, ${rows.length} of ${total}` : group}
            className="[&>[cmdk-group-heading]]:px-3 [&>[cmdk-group-heading]]:pb-1 [&>[cmdk-group-heading]]:pt-3 [&>[cmdk-group-heading]]:text-sm [&>[cmdk-group-heading]]:text-text-muted"
          >
            {rows.map((item) => (
              <Command.Item
                key={item.id}
                value={item.id}
                onSelect={() => onChoose(item)}
                className="flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-lg px-3 py-1.5 data-[selected=true]:bg-hover"
              >
                <Picture project={project} item={item} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {markWords(item.title, query).map((part, i) => (part.hit ? <b key={i} className="font-bold">{part.text}</b> : <span key={i}>{part.text}</span>))}
                  </span>
                  {item.note && <span className="block truncate text-sm text-text-muted">{item.note}</span>}
                </span>
                {item.state && <span className="max-w-[40%] shrink-0 truncate text-sm text-text-muted">{item.state}</span>}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
      <div aria-hidden="true" className="hidden h-10 items-center gap-5 border-t border-subtle px-5 text-sm text-text-muted sm:flex">
        <span>↑↓ choose</span><span>Enter opens</span><span>Esc closes</span>
      </div>
    </Command>
  );
}

function Picture({ project, item: { group, picture } }: { project: FilmProject; item: FindItem }) {
  const box = 'relative grid h-9 w-16 shrink-0 place-items-center overflow-hidden rounded text-text-muted';
  if (picture && 'asset' in picture) return <AssetFace project={project} asset={picture.asset} className="h-9 w-16 rounded border-0 text-xs" />;
  if (picture && 'shot' in picture) {
    return <span aria-hidden="true" className={`${box} bg-black`}><ShotPicture project={project} shot={picture.shot} className="absolute inset-0 size-full object-cover" /></span>;
  }
  const Icon = (picture && 'icon' in picture ? picture.icon : ICON[group]) ?? Sparkles;
  return <span aria-hidden="true" className={box}><Icon className="size-[18px]" /></span>;
}
