import React, { useEffect, useRef, useState } from 'react';
import type { FilmProject } from '../../types';
import type { SceneFlowEntry } from '../writing/pipelineFlowModel';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../ui/cn';
import { AssetFace } from './AssetFace';
import type { CastEntry, CastScope, Missing } from './castModel';
import { useAssetHover } from './hoverCards';

const COLUMN_WIDTH = 76;
/** Below this the page needs the width, and the header opens the cast instead. */
const COLUMN_FROM = '(min-width: 1024px)';

/** The gutter the page keeps clear for the faces: 0 while it is hidden. */
export function useCastWidth(): number {
  const [shown, setShown] = useState(() => window.matchMedia(COLUMN_FROM).matches);
  useEffect(() => {
    const query = window.matchMedia(COLUMN_FROM);
    const update = () => setShown(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return shown ? COLUMN_WIDTH : 0;
}

export const missingText = (missing: Missing[]) =>
  missing.length ? `needs a ${missing.join(' and a ')}` : '';

const itemClass = 'rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

function ColumnFace({ assetId, sceneIndex, ...rest }: React.ComponentProps<'button'> & { assetId: string; sceneIndex?: number }) {
  return <button type="button" {...useAssetHover(assetId, sceneIndex)} {...rest} />;
}

/** Everyone and everywhere in the current scene or the film, floating at the top right of every step. */
export function CastColumn({
  project,
  entries,
  scope,
  scenes,
  onScope,
  selectedId, ringedId,
  onSelect,
  listOpen,
  onOpenList,
  top,
  bottom,
}: {
  project: FilmProject;
  entries: CastEntry[];
  scope: CastScope;
  scenes: SceneFlowEntry[];
  onScope: (scope: CastScope) => void;
  selectedId: string | null; /** The one whose name is under the cursor in the script. */ ringedId?: string | null;
  /** The face that was pressed. */
  onSelect: (assetId: string) => void;
  listOpen: boolean;
  onOpenList: () => void;
  /** Kept clear for the outline. */
  top: number;
  /** Kept clear for the film strip and the tools. */
  bottom: number;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState<string | null>(null);
  const ids = ['scope', ...entries.map((entry) => entry.asset.id), 'all'];
  // One tab stop, which stays where the arrows last were while that face is still here.
  const tabStop = stop && ids.includes(stop) ? stop : selectedId && ids.includes(selectedId) ? selectedId : ids[1];
  const item = (id: string) => ({ 'data-cast-item': id, tabIndex: id === tabStop ? 0 : -1 });
  const total = Object.keys(project.assets ?? {}).length;

  const move = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    // Also keeps the arrows from opening the scene menu.
    event.preventDefault();
    event.stopPropagation();
    const items = [...(bar.current?.querySelectorAll<HTMLElement>('[data-cast-item]') ?? [])];
    const at = items.findIndex((entry) => entry === document.activeElement);
    items[Math.min(items.length - 1, Math.max(0, at + step))]?.focus();
  };

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Cast and places"
      aria-orientation="vertical"
      data-art-exclusion
      onKeyDownCapture={move}
      onFocusCapture={(event) => {
        const id = event.target instanceof HTMLElement ? event.target.dataset.castItem : undefined;
        if (id) setStop(id);
      }}
      style={{ width: COLUMN_WIDTH, top: top + 8, bottom: bottom + 8 }}
      className="pointer-events-none absolute right-0 z-20 flex flex-col items-center gap-1.5 [&>*]:pointer-events-auto"
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          {...item('scope')}
          className={cn(itemClass, 'h-7 shrink-0 px-2 text-xs text-text-secondary hover:bg-hover hover:text-text-primary')}
        >
          {scope.kind === 'film' ? 'Film' : `Scene ${scope.sceneIndex + 1}`}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[60vh] max-w-72 overflow-y-auto">
          <DropdownMenuRadioGroup
            value={scope.kind === 'film' ? 'film' : String(scope.sceneIndex)}
            onValueChange={(value) => onScope(value === 'film' ? { kind: 'film' } : { kind: 'scene', sceneIndex: Number(value) })}
          >
            <DropdownMenuRadioItem value="film">Whole film</DropdownMenuRadioItem>
            {scenes.map((scene) => (
              <DropdownMenuRadioItem key={scene.scriptScene.id} value={String(scene.index)}>
                <span className="truncate">{scene.index + 1}. {scene.scriptScene.slugline || 'Untitled'}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex min-h-0 flex-col gap-2 overflow-y-auto overflow-x-hidden p-2 pb-5 -mb-3 [scrollbar-width:none]">
        {entries.map(({ asset, variant, missing }) => {
          const selected = asset.id === selectedId;
          return (
            <ColumnFace
              key={asset.id}
              assetId={asset.id}
              sceneIndex={scope.kind === 'scene' ? scope.sceneIndex : undefined}
              {...item(asset.id)}
              aria-pressed={selected}
              aria-label={[asset.name, missingText(missing)].filter(Boolean).join(', ')}
              onClick={() => onSelect(asset.id)}
              className={cn(itemClass, 'group relative block size-11 shrink-0 rounded-full')}
            >
              <AssetFace
                project={project}
                asset={asset}
                variant={variant}
                className={cn(
                  'size-11 rounded-full text-sm shadow-preview transition-shadow duration-fast',
                  selected || asset.id === ringedId ? 'ring-2 ring-text-primary ring-offset-2 ring-offset-app' : 'group-hover:border-control',
                )}
              />
              {missing.length > 0 && (
                <span className="absolute right-0 top-0 size-2.5 rounded-full border-2 border-app bg-warning" />
              )}
            </ColumnFace>
          );
        })}
        {entries.length === 0 && (
          <p className="text-center text-xs text-text-muted">No one here yet</p>
        )}
      </div>

      <button
        type="button"
        {...item('all')}
        aria-pressed={listOpen}
        aria-label={`All cast and places, ${total}`}
        onClick={onOpenList}
        className={cn(
          itemClass,
          'grid size-11 shrink-0 place-items-center rounded-full border border-subtle bg-card text-xs font-medium text-text-primary shadow-preview hover:bg-hover',
          listOpen && 'border-text-primary',
        )}
      >
        All
      </button>
    </div>
  );
}
