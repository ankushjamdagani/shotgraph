import { createContext, useContext, useDeferredValue, useMemo, type CSSProperties, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { findAssetMentions, type AssetMention } from '../../../../server/src/domain/assetMentions';
import type { FilmProject, ProjectAsset } from '../../types';
import { cn } from '../ui/cn';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetFace } from './AssetFace';
import { castFor } from './castModel';

export interface CastLinks {
  project: FilmProject;
  flow: PipelineFlowModel;
  /** Opens the card, for the scene the name was found in when there is one. */
  openCard: (assetId: string, sceneIndex?: number) => void;
  openList: (sceneIndex: number, pick?: { sceneNodeId: string; planId: string }) => void;
  /** Opens the 3D view of a built place. */
  openPlace: (builtPlaceId: string) => void;
  /** Sets a scene in another place, or with null leads to its heading to write a new one. */
  setPlace: (sceneId: string, assetId: string | null) => void;
  /** Marks a face in the column while its name is under the cursor. */
  ring: (assetId: string | null) => void;
}

const Links = createContext<CastLinks | null>(null);
export const CastLinksProvider = Links.Provider;
export const useCastLinks = () => useContext(Links);

const linkFocus = 'rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const mentionsIn = (text: string, project: FilmProject): AssetMention[] =>
  findAssetMentions(text, Object.values(project.assets ?? {}));

function split(text: string, mentions: AssetMention[], draw: (mention: AssetMention, words: string) => ReactNode): ReactNode[] {
  let from = 0;
  const parts = mentions.flatMap((mention) => {
    const before = text.slice(from, mention.start);
    from = mention.end;
    return [before, draw(mention, text.slice(mention.start, mention.end))];
  });
  return [...parts, text.slice(from)];
}

/** Text to read, with everyone, everywhere and everything it names as buttons. */
export function MentionText({ text, sceneIndex }: { text: string; sceneIndex?: number }) {
  const links = useCastLinks();
  const project = links?.project;
  const mentions = useMemo(() => (project ? mentionsIn(text, project) : []), [text, project]);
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
  if (!links || !assetId || !links.project.assets?.[assetId]) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={() => links.openCard(assetId, sceneIndex)}
      className={cn('inline text-left underline decoration-text-muted decoration-dotted underline-offset-4 hover:decoration-solid', linkFocus)}
      style={{ font: 'inherit', textTransform: 'inherit' }}
    >
      {children}
    </button>
  );
}

/**
 * An ordinary textarea with dotted lines under the names in it. The lines belong to a copy of the text behind it,
 * so both must wrap alike: the same font, padding and width.
 */
export function MentionTextarea({
  value,
  sceneIndex,
  className,
  ref,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; sceneIndex: number; ref?: React.Ref<HTMLTextAreaElement> }) {
  const links = useCastLinks();
  const project = links?.project;
  const shown = useDeferredValue(value);
  const mentions = useMemo(() => (project ? mentionsIn(shown, project) : []), [shown, project]);

  const under = (box: HTMLTextAreaElement) =>
    project && mentionsIn(box.value, project).find(({ start, end }) => box.selectionStart >= start && box.selectionStart <= end)?.assetId;

  return (
    <div className="grid">
      {mentions.length > 0 && (
        <div
          aria-hidden="true"
          className={cn(className, 'pointer-events-none col-start-1 row-start-1 select-none whitespace-pre-wrap break-words !text-transparent !no-underline')}
        >
          {split(shown, mentions, ({ start }, words) => (
            <span key={start} className="underline decoration-text-muted decoration-dotted underline-offset-4">{words}</span>
          ))}
        </div>
      )}
      <textarea
        {...rest}
        ref={ref}
        value={value}
        style={{ fieldSizing: 'content' } as CSSProperties}
        className={cn(className, 'col-start-1 row-start-1')}
        onSelect={(event) => links?.ring(under(event.currentTarget) ?? null)}
        onBlur={() => links?.ring(null)}
        onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey) return;
          const assetId = under(event.currentTarget);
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
  if (!links) return null;
  return (
    <button
      type="button"
      {...rest}
      aria-label={asset.name}
      title={asset.name}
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
