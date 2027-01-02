import { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  Footprints,
  Hand,
  Minus,
  Plus,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { planCast, resolveNodeAssets, toggledSubjects } from '../../../../../../server/src/domain/assets';
import type { RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import { SEEN_FROM_WORDS, SIZE_WORDS } from '../../../../../../server/src/domain/shotSpec';
import { SEEN_FROM, SHOT_TYPES, type SeenFrom, type ShotPlan, type ShotType } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { AssetFace } from '../../../cast/AssetFace';
import { useCastLinks } from '../../../cast/castLinks';
import { IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import { EDITABLE_WORD } from '../../BriefSentence';
import { PLAN_MOVES, resolvePlanMove } from '../../../../../../server/src/domain/planMoves';
import { SizeFigure } from './SizeFigure';
import { WhereField } from './WhereField';

/** A list opens at what is chosen in it. */
const focusChosen = (event: Event) => {
  const chosen = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!chosen) return;
  event.preventDefault();
  chosen.focus();
};

const focus = 'focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

function MoveSign({ id }: { id: RehearsalMove }) {
  const cls = 'size-4 shrink-0 text-text-secondary';
  switch (id) {
    case 'push_in': return <ZoomIn aria-hidden className={cls} />;
    case 'pull_out': return <ZoomOut aria-hidden className={cls} />;
    case 'pan_left': return <ArrowLeft aria-hidden className={cls} />;
    case 'pan_right': return <ArrowRight aria-hidden className={cls} />;
    case 'tilt_up': return <ArrowUp aria-hidden className={cls} />;
    case 'tilt_down': return <ArrowDown aria-hidden className={cls} />;
    case 'crane_up': return <ArrowUpFromLine aria-hidden className={cls} />;
    case 'crane_down': return <ArrowDownToLine aria-hidden className={cls} />;
    case 'orbit': return <RotateCw aria-hidden className={cls} />;
    case 'tracking': return <Footprints aria-hidden className={cls} />;
    case 'handheld': return <Hand aria-hidden className={cls} />;
    default: return <Minus aria-hidden className={cls} />;
  }
}

/**
 * The five facts of a shot plan: In it, Size, Camera, Length, Place.
 * Label column 64px left, value left-aligned right after it as a sand word with a dashed underline.
 */
export function PlanFacts({
  project,
  scene,
  sceneIndex,
  plan,
  plans,
  hasDialogue,
  saidSeconds,
  onPatchPlan,
  onPatchAnyPlan,
  onUpdateProject,
  flush,
}: {
  project: FilmProject;
  scene: VersionNode;
  sceneIndex: number;
  plan: ShotPlan;
  plans: ShotPlan[];
  hasDialogue: boolean;
  saidSeconds: number;
  onPatchPlan: (changes: Partial<ShotPlan>) => void;
  onPatchAnyPlan: (planId: string, changes: Partial<ShotPlan>) => void;
  onUpdateProject: (project: FilmProject) => void;
  flush: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState<'who' | 'size' | 'move' | 'length' | null>(null);
  const links = useCastLinks();

  // Who / In it
  const present = resolveNodeAssets(project, scene.id).filter(({ asset }) => asset.category !== 'environment');
  const everyone = present.map(({ asset }) => asset.id);
  const activeCast = planCast(project, scene, plan).filter(({ asset }) => asset.category !== 'environment');
  const whoText = activeCast.length ? activeCast.map(({ asset }) => asset.name).join(', ') : 'Nobody';
  const toggleCast = (assetId: string, shown: boolean) => {
    const next = toggledSubjects(plan.subjectAssetIds, assetId, shown, everyone);
    onPatchPlan({
      subjectAssetIds: next?.length === everyone.length && everyone.every((id) => next.includes(id)) ? undefined : next,
    });
  };

  // Size + Seen from
  const sizeWord = plan.shotType ? SIZE_WORDS[plan.shotType] : 'Choose';
  const seenWord = plan.seenFrom ? `, ${SEEN_FROM_WORDS[plan.seenFrom].toLowerCase()}` : '';
  const sizeText = `${sizeWord}${plan.shotType ? seenWord : ''}`;

  // Camera movement
  const moveInfo = resolvePlanMove(plan.movement);

  // Length
  const seconds = plan.duration ?? 4;
  const shownSeconds = Number(seconds.toFixed(2));
  const [lengthText, setLengthText] = useState<string>();
  const setSeconds = (value: number) =>
    onPatchPlan({ duration: Math.min(300, Math.max(0.5, Math.round(value * 10) / 10)) });

  return (
    <div className="space-y-3 text-sm">
      {/* In it */}
      <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline">
        <span className="text-text-secondary">In it</span>
        <div className="min-w-0">
          <Popover open={open === 'who'} onOpenChange={(next) => setOpen(next ? 'who' : null)}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`In it: ${whoText}`}
                title={whoText}
                aria-expanded={open === 'who'}
                data-unset={activeCast.length === 0 ? true : undefined}
                className={`${EDITABLE_WORD} inline-flex max-w-full items-center gap-1.5 text-left font-medium ${focus}`}
              >
                {activeCast.length > 0 && (
                  <span className="inline-flex shrink-0 -space-x-1.5">
                    {activeCast.slice(0, 3).map(({ asset, variant }) => (
                      <AssetFace
                        key={asset.id}
                        project={project}
                        asset={asset}
                        variant={variant}
                        className="size-5 rounded-full ring-1 ring-app text-xs"
                      />
                    ))}
                  </span>
                )}
                <span className="truncate">{whoText}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent sheet side="bottom" align="start" className="w-72 space-y-1 p-2 text-sm">
              <SheetTitle>In it</SheetTitle>
              {present.map(({ asset, variant }) => {
                const checked = plan.subjectAssetIds?.includes(asset.id) ?? true;
                return (
                  <label
                    key={asset.id}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover phone:min-h-11',
                      focus,
                    )}
                  >
                    <AssetFace
                      project={project}
                      asset={asset}
                      variant={variant}
                      className={cn('size-6 rounded-full text-xs', !checked && 'opacity-40')}
                    />
                    <span className="min-w-0 flex-1 truncate">{asset.name}</span>
                    <input
                      type="checkbox"
                      aria-label={asset.name}
                      checked={checked}
                      onChange={(e) => toggleCast(asset.id, e.target.checked)}
                      className="size-4 accent-text-primary"
                    />
                  </label>
                );
              })}
              {links && (
                <>
                  <hr className="my-1 border-subtle" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(null);
                      void flush().then((saved) => {
                        if (saved) links.openList(sceneIndex, { sceneNodeId: scene.id, planId: plan.id });
                      });
                    }}
                    className={cn('flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-text-secondary hover:bg-hover hover:text-text-primary phone:min-h-11', focus)}
                  >
                    <Plus aria-hidden className="size-4" />
                    Somebody or something new…
                  </button>
                </>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Size & Seen from */}
      <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline">
        <span className="text-text-secondary">Size</span>
        <div className="min-w-0">
          <Popover open={open === 'size'} onOpenChange={(next) => setOpen(next ? 'size' : null)}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Size: ${sizeText}`}
                title={sizeText}
                aria-expanded={open === 'size'}
                data-unset={!plan.shotType ? true : undefined}
                className={`${EDITABLE_WORD} max-w-full truncate text-left font-medium ${focus}`}
              >
                {sizeText}
              </button>
            </PopoverTrigger>
            <PopoverContent sheet side="bottom" align="start" className="w-80 space-y-3 p-3 text-xs" onOpenAutoFocus={focusChosen}>
              <SheetTitle>Size</SheetTitle>
              <div className="grid grid-cols-3 gap-1.5">
                {SHOT_TYPES.map((type: ShotType) => {
                  const pressed = plan.shotType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => onPatchPlan({ shotType: type })}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors phone:min-h-11',
                        pressed ? 'border-text-primary bg-card text-text-primary' : 'border-subtle text-text-secondary hover:bg-hover hover:text-text-primary',
                        focus,
                      )}
                    >
                      <SizeFigure size={type} />
                      <span className="leading-tight">{SIZE_WORDS[type]}</span>
                    </button>
                  );
                })}
              </div>
              <hr className="border-subtle" />
              <div className="space-y-1.5">
                <div className="font-semibold text-text-secondary">Seen from</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['straight', ...SEEN_FROM] as const).map((seen) => {
                    const pressed = (plan.seenFrom ?? 'straight') === seen;
                    return (
                      <button
                        key={seen}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => onPatchPlan({ seenFrom: seen === 'straight' ? undefined : (seen as SeenFrom) })}
                        className={cn(
                          'flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors phone:min-h-11',
                          pressed ? 'border-text-primary bg-card text-text-primary' : 'border-subtle text-text-secondary hover:bg-hover hover:text-text-primary',
                          focus,
                        )}
                      >
                        <SizeFigure size={plan.shotType} seenFrom={seen} />
                        <span className="leading-tight">{SEEN_FROM_WORDS[seen]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Camera */}
      <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline">
        <span className="text-text-secondary">Camera</span>
        <div className="min-w-0">
          <Popover open={open === 'move'} onOpenChange={(next) => setOpen(next ? 'move' : null)}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Camera: ${moveInfo.label}`}
                title={moveInfo.label}
                aria-expanded={open === 'move'}
                className={`${EDITABLE_WORD} max-w-full truncate text-left font-medium ${focus}`}
              >
                {moveInfo.label}
              </button>
            </PopoverTrigger>
            <PopoverContent sheet side="bottom" align="start" className="max-h-[65vh] w-72 space-y-0.5 overflow-y-auto p-2 text-sm" onOpenAutoFocus={focusChosen}>
              <SheetTitle>Camera</SheetTitle>
              {moveInfo.custom && (
                <div className="px-2 py-1.5 text-xs text-text-secondary">
                  Written in plan: <span className="font-medium text-text-primary">{moveInfo.label}</span>
                </div>
              )}
              {PLAN_MOVES.map((move) => {
                const pressed = !moveInfo.custom && moveInfo.choice?.id === move.id;
                return (
                  <button
                    key={move.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => {
                      onPatchPlan({ movement: move.label });
                      setOpen(null);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left phone:min-h-11',
                      pressed ? 'bg-card text-text-primary' : 'text-text-primary hover:bg-hover',
                      focus,
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <MoveSign id={move.id} />
                      <span className="min-w-0">
                        <span className="block font-medium">{move.label}</span>
                        <span className="block text-xs text-text-secondary">{move.description}</span>
                      </span>
                    </span>
                    {pressed && <Check aria-hidden className="size-4 shrink-0" />}
                  </button>
                );
              })}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Length */}
      <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline">
        <span className="text-text-secondary">Length</span>
        <div className="min-w-0">
          <Popover open={open === 'length'} onOpenChange={(next) => {
            setLengthText(undefined);
            setOpen(next ? 'length' : null);
          }}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Length: ${shownSeconds} s`}
                title={`${shownSeconds} s`}
                aria-expanded={open === 'length'}
                className={`${EDITABLE_WORD} font-medium tabular-nums ${focus}`}
              >
                {shownSeconds} s
              </button>
            </PopoverTrigger>
            <PopoverContent sheet side="bottom" align="start" className="w-64 space-y-3 p-3 text-sm">
              <SheetTitle>Length</SheetTitle>
              <div className="flex items-center justify-between gap-2">
                <IconButton size="icon-sm" variant="secondary" label="Shorter" className="phone:size-11" onClick={() => setSeconds(seconds - 0.5)}>
                  <Minus />
                </IconButton>
                <label className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step={0.1}
                    min={0.5}
                    max={300}
                    aria-label="Seconds"
                    value={lengthText ?? String(seconds)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setLengthText(raw);
                      const v = Number(raw);
                      if (raw.trim() !== '' && Number.isFinite(v) && v >= 0.5 && v <= 300) {
                        onPatchPlan({ duration: Math.round(v * 10) / 10 });
                      }
                    }}
                    onBlur={() => setLengthText(undefined)}
                    className={`w-20 rounded-md border border-control bg-surface px-2 py-1 text-center font-mono text-sm phone:text-writing ${focus}`}
                  />
                  <span className="text-text-secondary">s</span>
                </label>
                <IconButton size="icon-sm" variant="secondary" label="Longer" className="phone:size-11" onClick={() => setSeconds(seconds + 0.5)}>
                  <Plus />
                </IconButton>
              </div>
              <p className="text-xs text-text-secondary">
                {hasDialogue ? `The lines take about ${saidSeconds.toFixed(1)} s.` : 'Nobody speaks in this shot.'}
              </p>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Place */}
      <WhereField
        asWord
        project={project}
        scene={scene}
        plan={plan}
        plans={plans}
        onPatchPlan={onPatchAnyPlan}
        onUpdateProject={onUpdateProject}
      />
    </div>
  );
}
