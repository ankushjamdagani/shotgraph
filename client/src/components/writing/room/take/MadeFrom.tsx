import { Button } from '../../../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { Still } from '../layout/WhatIsSent';
import type { TakeTile } from './takeWords';

/** One tile for each thing the next take is made from, and whether the model sees it or reads about it. */
export function MadeFrom({ tiles, cannot, failed, srcOf, onSeeAll, picture }: {
  tiles?: TakeTile[]; cannot: string[]; failed?: string; srcOf: (path?: string) => string | undefined; onSeeAll: () => void;
  /** The picture the model starts from, where another than the frame can be sent. */
  picture?: { value: string; frame: string; others: Array<{ id: string; label: string; url: string }>; disabled: boolean; onChange: (url: string) => void };
}) {
  return (
    <section aria-label="Made from" hidden={!tiles && !failed} className="space-y-2">
      <div className="flex min-h-7 items-center justify-between"><h3 className="font-semibold">Made from</h3><Button size="sm" variant="ghost" disabled={!tiles} onClick={onSeeAll}>See all</Button></div>
      {tiles && <ul className="grid grid-cols-4 gap-2 text-xs">
        {tiles.map(({ id, name, how, sent, path }) => <li key={id} className="min-w-0">
          <span className="relative grid h-11 place-items-center overflow-hidden rounded bg-card text-text-secondary">{!path && <span aria-hidden>{name.slice(0, 1)}</span>}<Still src={srcOf(path)} className={`size-full object-cover ${sent ? '' : 'opacity-40'}`} /></span>
          <span title={name} className="mt-1 block truncate font-medium">{name}</span>
          <span className="block truncate text-text-secondary">{how}</span>
        </li>)}
      </ul>}
      {failed && <p className="text-xs text-text-secondary">{failed}</p>}
      {cannot.length > 0 && <ul className="space-y-0.5 text-xs text-text-secondary">{cannot.map((note) => <li key={note}>{note}</li>)}</ul>}
      {picture && picture.others.length > 0 && (
        <Select value={picture.value} disabled={picture.disabled} onValueChange={picture.onChange}>
          <SelectTrigger aria-label="Picture it starts from" className="w-full"><SelectValue placeholder="Choose a picture" /></SelectTrigger>
          <SelectContent>
            {picture.frame && <SelectItem value={picture.frame}>Starts from the frame</SelectItem>}
            {picture.others.map((item) => <SelectItem key={item.id} value={item.url}>Starts from {item.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </section>
  );
}
