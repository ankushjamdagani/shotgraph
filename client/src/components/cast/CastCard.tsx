import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Sparkles, X } from 'lucide-react';
import { resolveAssetVariant, sceneLocationId, type ProjectAsset } from '../../../../server/src/domain/assets';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
  cn,
} from '../ui';
import { AssetFace } from './AssetFace';
import type { CastActions } from './castApi';
import { assetUses, castFor, lookChanges, usesIn, type CastScope, type LookSpan } from './castModel';
import { useAssetGeneration } from './useAssetGeneration';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
/** A new look is called what was asked for. */
const lookName = (instruction: string) => (instruction.length <= 40 ? instruction : `${instruction.slice(0, 40).replace(/\s+\S*$/, '')}…`);

/** Change how someone looks, and from where in the film, without leaving the page. */
export function CastCard({
  project,
  flow,
  scope,
  asset,
  actions,
  typed,
  onTyped,
  pickedId,
  onPick,
  onOpen,
  onClose,
  onUpdateProject,
  focus,
}: {
  project: FilmProject;
  flow: PipelineFlowModel;
  scope: CastScope;
  asset: ProjectAsset;
  actions: CastActions & { busy: boolean };
  typed: string;
  onTyped: (text: string) => void;
  /** The look being considered; undefined follows the scene. */
  pickedId: string | undefined;
  onPick: (variantId: string | undefined) => void;
  onOpen: (view: 'editor' | 'studio', tab?: 'visuals' | 'voice') => void;
  onClose: () => void;
  onUpdateProject: (project: FilmProject) => void;
  /** What it was opened for. */
  focus?: 'looks';
}) {
  const looks = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) looks.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
  }, [focus]);
  const [span, setSpan] = useState<LookSpan>('onward');
  const [problem, setProblem] = useState<{ message: string; settings?: boolean } | null>(null);
  const generation = useAssetGeneration(project.id, asset.id, onUpdateProject);

  const uses = assetUses(project, flow, asset.id);
  const shots = uses.reduce((count, use) => count + use.planIds.length, 0);
  const here = scope.kind === 'scene' ? uses.find((use) => use.inScene && use.sceneIndex === scope.sceneIndex) : undefined;
  const later = here ? uses.some((use) => use.inScene && use.sceneIndex > here.sceneIndex) : false;
  // From the last scene on is only that scene.
  const spanHere: LookSpan = !here ? 'film' : span === 'onward' && !later ? 'scene' : span;
  const sceneIndex = here?.sceneIndex ?? 0;

  const has = (id: string | undefined) => asset.variants.find((variant) => variant.id === id);
  const picked = has(pickedId) ?? has(generation.createdVariantIds[0]) ?? has(here?.variantId) ?? resolveAssetVariant(asset);
  const pictured = Boolean(picked.media?.mediaUrl);
  const affected = usesIn(uses, spanHere, sceneIndex);
  const changes = lookChanges(uses, asset.id, picked.id, spanHere, sceneIndex);
  const touched = affected.filter((use) => use.variantId !== picked.id);
  const touchedShots = touched.reduce((count, use) => count + use.planIds.length, 0);
  const needsVoice = castFor(project, flow, { kind: 'film' }).find((entry) => entry.asset.id === asset.id)?.missing.includes('voice');

  const spanText: Record<LookSpan, string> = {
    scene: `in scene ${sceneIndex + 1}`,
    onward: `from scene ${sceneIndex + 1} on`,
    film: 'in every scene',
  };

  const scene = here ? flow.scenes.find((entry) => entry.index === here.sceneIndex) : undefined;
  const speaks = scene?.scriptScene.elements.some((element) => element.kind === 'dialogue' && element.speakerId === asset.id);
  const isPlaceOfScene = scene?.sceneNode ? sceneLocationId(project, scene.sceneNode) === asset.id : false;

  const latestTyped = useRef(typed);
  latestTyped.current = typed;
  const make = async () => {
    setProblem(null);
    const instruction = typed.trim();
    const result = await actions.generateLook(asset.id, {
      variantId: picked.id,
      mode: pictured ? 'refine' : 'generate',
      ...(instruction ? { instruction } : {}),
      ...(pictured ? { label: lookName(instruction) } : {}),
    });
    if (!result.ok) return setProblem({ message: result.message, settings: result.reason === 'refused' });
    // Something typed while it was being sent is the next request.
    if (latestTyped.current === typed) onTyped('');
    onPick(undefined);
    generation.follow(result.value.jobId);
  };

  const use = async () => {
    setProblem(null);
    const result = affected.length
      ? await actions.change(changes)
      : await actions.patchAsset(asset.id, { defaultVariantId: picked.id });
    if (!result.ok) return setProblem({ message: result.message });
    onPick(undefined);
    generation.clear();
  };

  const leaveScene = async () => {
    if (!here) return;
    setProblem(null);
    const result = await actions.change([{ kind: 'scene', sceneNodeId: here.sceneNodeId, assetId: asset.id, present: false }]);
    if (result.ok) onClose();
    else setProblem({ message: result.message });
  };

  const busy = actions.busy || generation.running;
  const isDefault = picked.id === resolveAssetVariant(asset).id;
  const canUse = affected.length ? touched.length > 0 : !isDefault;

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto border border-subtle bg-surface p-5 [border-radius:inherit]">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <h2 className="truncate text-heading font-semibold">{asset.name}</h2>
            <span className="shrink-0 text-xs text-text-secondary">{plural(shots, 'shot')}</span>
          </div>
          {Boolean(asset.tags?.length) && (
            <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-1.5">
              {asset.tags!.map((tag) => <li key={tag} className="rounded-md bg-card px-2 py-1 text-xs">{tag}</li>)}
            </ul>
          )}
        </div>
        <Button variant="quiet" size="icon" aria-label={`Close ${asset.name}`} onClick={onClose}><X /></Button>
      </header>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && (!pictured || typed.trim())) void make();
        }}
      >
        <label htmlFor="cast-change" className="mb-1.5 block text-xs text-text-secondary">
          {pictured ? 'What should change?' : 'What should the picture show?'}
        </label>
        <div className="flex gap-2">
          <Input
            id="cast-change"
            value={typed}
            maxLength={2000}
            placeholder={pictured ? 'Soaked storm coat, hood up' : 'Optional'}
            onChange={(event) => onTyped(event.target.value)}
          />
          <Button type="submit" variant="secondary" className="px-3" disabled={busy || (pictured && !typed.trim())}>
            <Sparkles aria-hidden="true" />
            {pictured ? 'Try' : 'Make picture'}
          </Button>
        </div>
        {!pictured && <p className="mt-1.5 text-xs text-text-secondary">Fills this look everywhere it is used.</p>}
      </form>

      <div ref={looks} role="group" aria-label="Looks" className="-m-1 grid max-h-72 shrink-0 grid-cols-3 gap-2 overflow-y-auto p-1">
        {asset.variants.map((variant) => {
          const chosen = variant.id === picked.id;
          return (
            <button
              key={variant.id}
              type="button"
              aria-pressed={chosen}
              onClick={() => onPick(variant.id)}
              className="group min-w-0 rounded-md text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <AssetFace
                project={project}
                asset={asset}
                variant={variant}
                className={cn('aspect-square w-full text-lg', chosen ? 'ring-2 ring-text-primary ring-offset-2 ring-offset-surface' : 'group-hover:border-control')}
              />
              <span className="mt-2 block truncate text-xs font-medium" title={variant.label}>{variant.label}</span>
            </button>
          );
        })}
        {generation.running && (
          <div role="status" className="min-w-0">
            <span className="grid aspect-square w-full animate-pulse place-items-center rounded-md border border-subtle bg-card text-xs text-text-secondary motion-reduce:animate-none">Making…</span>
            <button type="button" onClick={() => void generation.cancel()} className="mt-2 text-xs font-medium text-text-secondary underline underline-offset-2 hover:text-text-primary">Cancel</button>
          </div>
        )}
      </div>

      <p className="text-sm leading-relaxed text-text-secondary">
        {affected.length === 0 ? (
          isDefault
            ? `This is how ${asset.name} looks wherever nothing else is chosen.`
            : `Use this look for ${asset.name} wherever nothing else is chosen.`
        ) : (
          <>
            {asset.name} looks like this{' '}
            {here ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded-md bg-card px-2 py-0.5 font-medium text-text-primary hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus">
                  {spanText[spanHere]}<ChevronDown className="size-3.5" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup value={spanHere} onValueChange={(value) => setSpan(value as LookSpan)}>
                    <DropdownMenuRadioItem value="scene">only {spanText.scene}</DropdownMenuRadioItem>
                    {later && <DropdownMenuRadioItem value="onward">{spanText.onward}</DropdownMenuRadioItem>}
                    <DropdownMenuRadioItem value="film">{spanText.film}</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : spanText.film}
            {'. '}
            {touched.length === 0 ? 'Already so.' : `That touches ${plural(touchedShots, 'shot')}.`}
          </>
        )}
      </p>

      {(problem || generation.error) && (
        <div role="alert" className="text-sm text-danger">
          {problem?.message ?? generation.error}
          {(problem?.settings || generation.error) && (
            <button type="button" onClick={() => onOpen('studio')} className="ml-2 font-medium text-text-primary underline underline-offset-2">Image settings</button>
          )}
        </div>
      )}
      {needsVoice && (
        <p className="text-xs text-warning">
          Speaks, but has no voice yet.{' '}
          <button type="button" onClick={() => onOpen('studio', 'voice')} className="font-medium text-text-primary underline underline-offset-2">Choose a voice</button>
        </p>
      )}

      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy || !canUse} onClick={() => void use()}>Use this look</Button>
        <Button variant="secondary" onClick={() => onOpen('editor')}>Edit everything</Button>
      </div>
      {here && !isPlaceOfScene && (
        <Button variant="quiet" size="sm" className="-mb-2 self-start" disabled={busy} onClick={() => void leaveScene()}>
          {speaks ? `Not seen in scene ${here.sceneIndex + 1}` : `Remove from scene ${here.sceneIndex + 1}`}
        </Button>
      )}
    </div>
  );
}
