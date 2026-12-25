import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Play, Square } from 'lucide-react';
import type { ProjectAsset } from '../../types';
import { mediaUrl } from '../timeline/productionAssembly';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/popover';
import { AssetFace } from './AssetFace';
import { useCastLinks } from './castLinks';
import { castFor } from './castModel';
import { HoverCardsProvider, type HoverCards, type HoverTarget } from './hoverCards';
import { NameCheck } from './NameCheck';
import { PlaceChoices } from './ScenePlace';

const OPEN_AFTER = 350;
const CLOSE_AFTER = 200;
/** One card for the whole page, so two are never open. */
export function HoverCardProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HoverTarget | null>(null);
  const shown = useRef<HoverTarget | null>(null);
  shown.current = target;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What gets the focus back; set only when the card was opened to be used from the keyboard. */
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const cards = useMemo<HoverCards>(() => {
    const later = (run: () => void, wait: number) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(run, wait);
    };
    const close = () => {
      clearTimeout(timer.current);
      setTarget(null);
    };
    return {
      over: (next, now) => {
        if (shown.current?.at === next.at) return clearTimeout(timer.current);
        // One that is being used stays until it is closed.
        if (from.current) return;
        later(() => { if (next.at.isConnected) setTarget(next); }, now ? 0 : shown.current ? CLOSE_AFTER : OPEN_AFTER);
      },
      leave: () => {
        if (from.current) return;
        // Its own menu lies outside it, and the pointer goes there.
        later(() => { if (!document.querySelector('[data-hover-card] [aria-haspopup][data-state="open"]')) setTarget(null); }, CLOSE_AFTER);
      },
      open: (next, opener) => {
        clearTimeout(timer.current);
        from.current = opener;
        setTarget(next);
        // A card that was open already does not take the focus by itself.
        requestAnimationFrame(() => {
          const card = document.querySelector('[data-hover-card]');
          if (from.current === opener && card && !card.contains(document.activeElement)) card.querySelector<HTMLElement>('button')?.focus();
        });
      },
      close,
    };
  }, []);

  return (
    <HoverCardsProvider value={cards}>
      {children}
      <Popover open={Boolean(target)} onOpenChange={(open) => { if (!open) cards.close(); }}>
        {target && (
          <>
            <PopoverAnchor virtualRef={{ current: target.at }} />
            <PopoverContent
              key={target.check ? `${target.place.elementId}/${target.check.start}` : target.assetId}
              side="bottom"
              align="start"
              className="w-72 p-3 font-sans text-sm"
              data-hover-card
              onOpenAutoFocus={(event) => { if (!from.current) event.preventDefault(); }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                // The next one is open already.
                if (shown.current) return;
                const back = from.current;
                from.current = null;
                // Only from the card or nowhere: what the user went on to keeps the focus.
                if (back?.isConnected && document.activeElement === document.body) back.focus({ preventScroll: true });
              }}
              onPointerEnter={() => clearTimeout(timer.current)}
              onPointerLeave={() => cards.leave()}
            >
              {target.check
                ? <NameCheck suggestion={target.check} place={target.place} steps={target.steps} onDone={cards.close} />
                : <AssetCard assetId={target.assetId} sceneIndex={target.sceneIndex} onDone={cards.close} />}
            </PopoverContent>
          </>
        )}
      </Popover>
    </HoverCardsProvider>
  );
}

function AssetCard({ assetId, sceneIndex, onDone }: { assetId: string; sceneIndex?: number; onDone: () => void }) {
  const links = useCastLinks();
  const asset = links?.project.assets?.[assetId];
  const gone = !asset;
  useEffect(() => { if (gone) onDone(); }, [gone, onDone]);
  if (!links || !asset) return null;
  const { project, flow } = links;
  const entry = castFor(project, flow, sceneIndex === undefined ? { kind: 'film' } : { kind: 'scene', sceneIndex })
    .find((found) => found.asset.id === assetId);
  const look = entry?.variant;
  const scene = sceneIndex === undefined ? undefined : flow.scenes.find((found) => found.index === sceneIndex)?.scriptScene;
  const isPlace = asset.category === 'environment';
  const go = (run: () => void) => () => { onDone(); run(); };
  return (
    <div role="group" aria-label={asset.name}>
      <div className={cn('flex gap-3', isPlace && 'flex-col')}>
        <AssetFace project={project} asset={asset} variant={look} className={isPlace ? 'aspect-video w-full text-lg' : 'size-20 text-lg'} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{asset.name}</p>
          {look && (
            <p className="truncate text-xs text-text-secondary">
              {look.label}{sceneIndex !== undefined && ` in scene ${sceneIndex + 1}`}
            </p>
          )}
          {Boolean(asset.aliases?.length) && <p className="mt-1 line-clamp-2 text-xs text-text-secondary">Also called {asset.aliases!.join(', ')}</p>}
          {Boolean(entry?.missing.length) && <p className="mt-1 text-xs text-warning">Needs a {entry!.missing.join(' and a ')}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" onClick={go(() => links.openCard(assetId, sceneIndex))}>Open card</Button>
        {!isPlace && asset.variants.length > 1 && (
          <Button size="sm" variant="quiet" onClick={go(() => links.openCard(assetId, sceneIndex, 'looks'))}>Change look</Button>
        )}
        {isPlace && scene?.locationId === assetId && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="quiet">Change place</Button></DropdownMenuTrigger>
            <PlaceChoices sceneId={scene.id} current={assetId} onChosen={onDone} />
          </DropdownMenu>
        )}
        <VoiceSample projectId={project.id} asset={asset} />
      </div>
    </div>
  );
}

/** Plays the sample a voice already has. It never makes one. */
function VoiceSample({ projectId, asset }: { projectId: string; asset: ProjectAsset }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const url = asset.voiceProfile?.sampleAudioUrl;
  if (!url) return null;
  return (
    <Button
      size="sm"
      variant="quiet"
      onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}
    >
      {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
      {playing ? 'Stop' : 'Hear voice'}
      <audio
        ref={audio}
        src={mediaUrl(projectId, url)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(event) => { setPlaying(false); event.currentTarget.currentTime = 0; }}
      />
    </Button>
  );
}
