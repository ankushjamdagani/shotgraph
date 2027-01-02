import { createContext, useContext, useDeferredValue, useMemo, useRef, type CSSProperties, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { findAssetMentions, type AssetMention, type NameMeaning } from '../../../../server/src/domain/assetMentions';
import { suggestNames, type NameIndex } from '../../../../server/src/domain/nameSuggestions';
import { sceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, ProjectAsset } from '../../types';
import { cn } from '../ui/cn';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetFace } from './AssetFace';
import type { CastActions } from './castApi';
import { castFor } from './castModel';
import { useAssetHover, useHoverCards, type HoverTarget, type NamePlace } from './hoverCards';

export interface CastLinks {
  project: FilmProject;
  flow: PipelineFlowModel;
  /** Opens the card, for the scene the name was found in when there is one. */
  openCard: (assetId: string, sceneIndex?: number, focus?: 'looks') => void;
  openList: (sceneIndex: number, pick?: { sceneNodeId: string; planId: string }) => void;
  /** Opens the 3D view of a built place. */
  editPlace?: (assetId: string) => void;
  openPlace: (builtPlaceId: string) => void;
  /** Sets a scene in another place, or with null leads to its heading to write a new one. */
  setPlace: (sceneId: string, assetId: string | null) => void;
  /** Everything the script's names are matched with. */
  names: NameIndex;
  /** The script as it is written now, saved or not. */
  scriptScenes: () => readonly ScreenplayScene[];
  chooseName: CastActions['chooseName'];
  /** Marks a face in the column while its name is under the cursor. */
  ring: (assetId: string | null) => void;
}

const Links = createContext<CastLinks | null>(null);
export const CastLinksProvider = Links.Provider;
export const useCastLinks = () => useContext(Links);

const linkFocus = 'rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const mentionsIn = (text: string, project: FilmProject, meaning?: NameMeaning): AssetMention[] =>
  findAssetMentions(text, Object.values(project.assets ?? {}), meaning);

function split<T extends { start: number; end: number }>(text: string, mentions: T[], draw: (mention: T, words: string) => ReactNode): ReactNode[] {
  let from = 0;
  const parts = mentions.flatMap((mention) => {
    const before = text.slice(from, mention.start);
    from = mention.end;
    return [before, draw(mention, text.slice(mention.start, mention.end))];
  });
  return [...parts, text.slice(from)];
}

/** Text to read, with everyone, everywhere and everything it names as buttons. */
export function MentionText({ text, sceneIndex, elementId }: { text: string; sceneIndex?: number; elementId?: string }) {
  const links = useCastLinks();
  const project = links?.project;
  const scene = links?.flow.scenes.find((entry) => entry.index === sceneIndex);
  const mentions = useMemo(
    () => (project ? mentionsIn(text, project, scene && sceneNames(project, scene.sceneNode, scene.scriptScene).line(elementId)) : []),
    [text, project, scene, elementId],
  );
  if (!links) return <>{text}</>;
  return (
    <>
      {split(text, mentions, ({ assetId, start }, words) => (
        <NameLink key={start} assetId={assetId} sceneIndex={sceneIndex}>{words}</NameLink>
      ))}
    </>
  );
}

/** A name that opens its card. Plain text when there is nothing to open. */
export function NameLink({ assetId, sceneIndex, children }: { assetId?: string; sceneIndex?: number; children: ReactNode }) {
  const links = useCastLinks();
  const hover = useAssetHover(assetId, sceneIndex);
  if (!links || !assetId || !links.project.assets?.[assetId]) return <>{children}</>;
  return (
    <button
      type="button"
      {...hover}
      onClick={() => links.openCard(assetId, sceneIndex)}
      className={cn('inline text-left underline decoration-text-muted decoration-dotted underline-offset-4 hover:decoration-solid', linkFocus)}
      style={{ font: 'inherit', textTransform: 'inherit' }}
    >
      {children}
    </button>
  );
}

/**
 * An ordinary textarea with dotted lines under the names in it, and wavy ones under words that may be a name. The lines belong to a copy of the text behind it,
 * so both must wrap alike: the same font, padding and width. The copy also says which name the pointer is on: the
 * textarea lies over it and keeps every event.
 */
export function MentionTextarea({
  value,
  sceneIndex,
  meaning,
  place,
  className,
  ref,
  onKeyDown,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; meaning?: NameMeaning; place?: NamePlace; ref?: React.Ref<HTMLTextAreaElement> }) {
  const links = useCastLinks();
  const project = links?.project;
  const shown = useDeferredValue(value);
  const mentions = useMemo(() => (project ? mentionsIn(shown, project, meaning) : []), [shown, project, meaning]);

  const index = place && links?.names;
  const checks = useMemo(() => (index ? suggestNames(shown, index, meaning) : []), [shown, index, meaning]);
  const marks = useMemo(() => [...mentions, ...checks].sort((a, b) => a.start - b.start), [mentions, checks]);

  const atCaret = (box: HTMLTextAreaElement) => ({ start, end }: { start: number; end: number }) =>
    box.selectionStart >= start && box.selectionStart <= end;
  const under = (box: HTMLTextAreaElement) => project && mentionsIn(box.value, project, meaning).find(atCaret(box));

  const cards = useHoverCards();
  const copy = useRef<HTMLDivElement>(null);
  const spans = () => [...(copy.current?.querySelectorAll<HTMLElement>('[data-name-at]') ?? [])];
  const targetOf = (name: HTMLElement): HoverTarget | undefined => {
    const mark = marks.find(({ start }) => start === Number(name.dataset.nameAt));
    if (!mark) return undefined;
    return 'assetId' in mark ? { at: name, assetId: mark.assetId, sceneIndex } : place && { at: name, check: mark, place, sceneIndex };
  };
  const targetAtCaret = (box: HTMLTextAreaElement) => {
    const mark = marks.find(atCaret(box));
    const name = mark && spans().find((entry) => Number(entry.dataset.nameAt) === mark.start);
    return name && targetOf(name);
  };
  const onName = useRef<HTMLElement | undefined>(undefined);
  const point = (event: React.PointerEvent<HTMLTextAreaElement>) => {
    // A pressed button is selecting text.
    const name = event.pointerType === 'touch' || event.buttons ? undefined
      : spans().find((entry) => [...entry.getClientRects()].some((box) =>
        event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom));
    if (name === onName.current) return;
    onName.current = name;
    const target = name && targetOf(name);
    if (target) cards.over(target);
    else cards.leave();
  };

  return (
    <div className="grid">
      {marks.length > 0 && (
        <div
          ref={copy}
          aria-hidden="true"
          className={cn(className, 'pointer-events-none col-start-1 row-start-1 select-none whitespace-pre-wrap break-words !text-transparent !no-underline')}
        >
          {split(shown, marks, (mark, words) => (
            <span
              key={mark.start}
              data-name-at={mark.start}
              className={cn('underline underline-offset-4', 'assetId' in mark ? 'decoration-text-muted decoration-dotted' : 'decoration-sky-600 decoration-wavy')}
            >
              {words}
            </span>
          ))}
        </div>
      )}
      <textarea
        {...rest}
        ref={ref}
        value={value}
        style={{ fieldSizing: 'content' } as CSSProperties}
        className={cn(className, 'col-start-1 row-start-1')}
        onPointerMove={point}
        onPointerLeave={() => {
          if (onName.current) cards.leave();
          onName.current = undefined;
        }}
        onPointerDown={() => cards.close()}
        onKeyDown={(event) => {
          // Escape has already closed the card, and must not also leave the line.
          if (event.key === 'Escape' && event.defaultPrevented) return;
          if (event.key === 'Enter' && event.altKey) {
            event.preventDefault();
            const target = targetAtCaret(event.currentTarget);
            if (target) cards.open(target, event.currentTarget);
            return;
          }
          if (event.key !== 'Alt') cards.close();
          onKeyDown?.(event);
        }}
        onSelect={(event) => links?.ring(under(event.currentTarget)?.assetId ?? null)}
        onBlur={() => links?.ring(null)}
        onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey) {
            // Touch has no hover, so a press on the words asks too. The caret stays where it was put.
            const box = event.currentTarget;
            const target = box.selectionStart === box.selectionEnd ? targetAtCaret(box) : undefined;
            if (target?.check) cards.over(target, true);
            return;
          }
          const assetId = under(event.currentTarget)?.assetId;
          if (assetId) links?.openCard(assetId, sceneIndex);
        }}
      />
    </div>
  );
}

/** A small face that opens the card. */
export function FaceLink({
  asset,
  variant,
  sceneIndex,
  className,
  ...rest
}: {
  asset: ProjectAsset;
  variant?: ProjectAsset['variants'][number];
  sceneIndex?: number;
  className?: string;
  tabIndex?: number;
  onMouseDown?: React.MouseEventHandler;
}) {
  const links = useCastLinks();
  const hover = useAssetHover(asset.id, sceneIndex);
  if (!links) return null;
  return (
    <button
      type="button"
      {...hover}
      {...rest}
      aria-label={asset.name}
      onClick={() => links.openCard(asset.id, sceneIndex)}
      className={cn('block shrink-0', linkFocus, 'rounded-md')}
    >
      <AssetFace project={links.project} asset={asset} variant={variant} className={cn('size-6 text-xs hover:border-control', className)} />
    </button>
  );
}

const SHOWN = 4;

/** Hidden on a card that shows the place as a picture (`ScenePlace`). */
const unlessPictured = 'group-data-[picture=wide]/card:hidden group-data-[picture=beside]/card:hidden';

/** Who and what a scene has, in the look they have there. */
export function SceneFaces({ sceneId, placeId, className }: { sceneId: string; placeId?: string; className?: string }) {
  const links = useCastLinks();
  const project = links?.project;
  const flow = links?.flow;
  const sceneIndex = flow?.scenes.find((scene) => scene.scriptScene.id === sceneId)?.index ?? -1;
  const entries = useMemo(
    () => (project && flow && sceneIndex >= 0 ? castFor(project, flow, { kind: 'scene', sceneIndex }) : []),
    [project, flow, sceneIndex],
  );
  if (!links || entries.length === 0) return null;
  const place = entries.find(({ asset }) => asset.id === placeId);
  const others = entries.filter((entry) => entry !== place);
  const more = others.length - SHOWN;
  return (
    <div role="group" aria-label={`Cast and places of scene ${sceneIndex + 1}`} data-scene-faces={others.length ? 'others' : 'place'} className={cn('flex shrink-0 items-center gap-1 font-sans', others.length === 0 && unlessPictured, className)}>
      {others.slice(0, SHOWN).map(({ asset, variant }) => (
        <FaceLink key={asset.id} asset={asset} variant={variant} sceneIndex={sceneIndex} />
      ))}
      {place && <span className={unlessPictured}><FaceLink asset={place.asset} variant={place.variant} sceneIndex={sceneIndex} /></span>}
      {more > 0 && (
        <button
          type="button"
          aria-label={`${more} more in scene ${sceneIndex + 1}`}
          onClick={() => links.openList(sceneIndex)}
          className={cn('h-6 px-1 text-xs font-medium text-text-secondary hover:text-text-primary', linkFocus)}
        >
          +{more}
        </button>
      )}
    </div>
  );
}
