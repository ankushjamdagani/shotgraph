import { MathUtils } from 'three';
import { previsStanceAtMark } from '../../../../../../../server/src/domain/previs/motion';
import { isPerformer } from '../../../../../../../server/src/domain/shotSet';
import { standInSize, type PrevisActorBody, type PrevisObject, type PrevisStance } from '../../../../../../../server/src/services/previsLayout';
import type { FilmProject } from '../../../../../types';
import { Button } from '../../../../ui/button';
import { renameSubject } from '../../../../canvas/hud/BlockingEditor';
import type { useShotSet } from '../../../../canvas/hud/previs/useShotSet';
import { partName } from '../partName';
import type { SnapOptions, SnapVariant } from '../stage/stageEngine';
import { look, looksAt, stand, stepNear, stepsOf, timeStep, walk, walksTo, withSteps } from '../steps';
import { CommitNumber, Field, SnapTiles, type SnapChoice } from './Field';

const STANCES: ReadonlyArray<readonly [PrevisStance | 'walk', string]> = [
  ['walk', 'Walks'], ['stand', 'Stands'], ['sit', 'Sits'], ['crouch', 'Crouches'], ['kneel', 'Kneels'], ['lie', 'Lies'],
];

export function SubjectPanel({
  project,
  stage,
  object,
  changed,
  progress,
  duration,
  inSet,
  shotsHere,
  disabled,
  openField,
  onToggleField,
  onNextMark,
  snap,
}: {
  project: FilmProject;
  stage: ReturnType<typeof useShotSet>;
  object: PrevisObject;
  /** It differs from how the scene or the set has it. */
  changed: boolean;
  progress: number;
  duration: number;
  inSet: boolean;
  shotsHere: number;
  disabled: boolean;
  openField: string | null;
  onToggleField: (id: string) => void;
  onNextMark: () => void;
  snap: (variants: readonly SnapVariant[], options: SnapOptions) => () => void;
}) {
  const layout = stage.layout ?? { objects: [] };
  const selectedIndex = layout.objects.indexOf(object);
  const isActor = object.kind === 'actor';
  const steps = isActor ? stepsOf(object) : [];
  const step = isActor ? stepNear(steps, progress) : 0;
  const currentPos = isActor ? steps[step]!.position : object.position;
  const currentYaw = isActor ? (steps[step]!.facingDeg ?? object.facingDeg ?? 0) : (object.facingDeg ?? 0);
  const stanceAt = (idx: number) => previsStanceAtMark({ ...object, motion: steps }, idx);
  const doing = isActor ? (walksTo(steps, step) && stanceAt(step) === stanceAt(step - 1) ? 'walk' : stanceAt(step)) : undefined;
  const lookingAt = isActor ? looksAt(object, step) : undefined;
  const others = layout.objects.filter((o) => o !== object);
  const assets = Object.values(project.assets ?? {}).filter((a) => a.category === 'character' || a.category === 'prop');
  const shotOnly = stage.only(object);
  const canReset = Boolean(object.id && changed);

  const updateObject = (next: PrevisObject) => {
    stage.change({ ...layout, objects: layout.objects.map((o, i) => (i === selectedIndex ? next : o)) });
  };

  const setAxis = (axis: 0 | 1 | 2, val: number) => {
    if (isActor) {
      const nextSteps = steps.map((s, i) => (i === step ? { ...s, position: s.position.map((v, a) => (a === axis ? val : v)) as [number, number, number] } : s));
      updateObject(withSteps(object, nextSteps));
    } else {
      updateObject({ ...object, position: object.position.map((v, a) => (a === axis ? val : v)) as [number, number, number] });
    }
  };

  const setYaw = (deg: number) => {
    if (isActor) {
      const nextSteps = steps.map((s, i) => (i === step ? { ...s, facingDeg: deg, lookAt: undefined } : s));
      updateObject(withSteps(object, nextSteps));
    } else {
      updateObject({ ...object, facingDeg: deg, lookAt: undefined });
    }
  };

  const setSizeAxis = (axis: 0 | 1 | 2, val: number) => {
    const nextSize = object.size.map((v, a) => (a === axis ? Math.max(0.05, val) : v)) as [number, number, number];
    updateObject({ ...object, size: nextSize });
  };

  const chooseDoing = (value: string) => {
    if (value === doing) return;
    const next = value === 'walk' ? walk(object, step) : stand(object, step, value as PrevisStance);
    updateObject(withSteps(object, next));
  };

  const stanceChoices: SnapChoice[] = STANCES.map(([id, label]) => {
    const next = id === 'walk' ? walk(object, step) : stand(object, step, id as PrevisStance);
    return {
      id,
      label,
      active: doing === id,
      variant: { key: `stance:${object.id ?? object.name}:${step}:${id}`, object: withSteps(object, next) },
    };
  });

  const placeSummary = isActor
    ? `${currentPos[0].toFixed(1)}, ${currentPos[2].toFixed(1)} m`
    : `${currentPos[0].toFixed(1)}, ${currentPos[1].toFixed(1)}, ${currentPos[2].toFixed(1)} m`;

  const turnSummary = lookingAt ? `To ${partName(lookingAt)}` : `${Math.round(currentYaw)}°`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate text-heading font-semibold text-text-primary">{partName(object.name)}</h2>
        {canReset && (
          <button type="button" disabled={disabled} onClick={() => stage.reset(object)} className="text-xs text-text-secondary underline underline-offset-4 hover:text-text-primary">
            Reset
          </button>
        )}
      </div>

      {isActor && steps.length > 1 && (
        <p className="text-xs text-text-secondary">Step {step + 1} of {steps.length}</p>
      )}

      <div>
        <Field id="sub-place" label="Place" value={placeSummary} open={openField === 'sub-place'} onToggle={onToggleField} changes={steps.length > 1} onNextMark={onNextMark}>
          <div className="flex gap-2">
            <CommitNumber label="X (m)" value={Number(currentPos[0].toFixed(2))} min={-600} max={600} disabled={disabled} onCommit={(v) => setAxis(0, v)} />
            {!isActor && <CommitNumber label="Y (m)" value={Number(currentPos[1].toFixed(2))} min={-600} max={600} disabled={disabled} onCommit={(v) => setAxis(1, v)} />}
            <CommitNumber label="Z (m)" value={Number(currentPos[2].toFixed(2))} min={-600} max={600} disabled={disabled} onCommit={(v) => setAxis(2, v)} />
          </div>
        </Field>

        <Field id="sub-turn" label="Turn" value={turnSummary} open={openField === 'sub-turn'} onToggle={onToggleField} changes={steps.length > 1} onNextMark={onNextMark}>
          <div className="space-y-2.5">
            {isActor && others.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {others.map((other) => (
                  <button
                    key={other.id ?? other.name}
                    type="button"
                    disabled={disabled}
                    aria-pressed={lookingAt === other.name}
                    onClick={() => updateObject(look(object, step, other.name))}
                    className="h-7 rounded bg-card px-2.5 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                  >
                    To {partName(other.name)}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={!lookingAt}
                  onClick={() => updateObject(look(object, step, undefined))}
                  className="h-7 rounded bg-card px-2.5 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                >
                  Degrees
                </button>
              </div>
            )}
            <CommitNumber label="Turn (°)" value={Math.round(MathUtils.euclideanModulo(currentYaw + 180, 360) - 180)} min={-180} max={180} step={1} disabled={disabled} onCommit={setYaw} />
          </div>
        </Field>

        {!isActor && (
          <Field id="sub-size" label="Size" value={`${object.size[0].toFixed(2)} × ${object.size[1].toFixed(2)} × ${object.size[2].toFixed(2)} m`} open={openField === 'sub-size'} onToggle={onToggleField}>
            <div className="flex gap-2">
              <CommitNumber label="W (m)" value={Number(object.size[0].toFixed(2))} min={0.05} max={100} disabled={disabled} onCommit={(v) => setSizeAxis(0, v)} />
              <CommitNumber label="H (m)" value={Number(object.size[1].toFixed(2))} min={0.05} max={100} disabled={disabled} onCommit={(v) => setSizeAxis(1, v)} />
              <CommitNumber label="D (m)" value={Number(object.size[2].toFixed(2))} min={0.05} max={100} disabled={disabled} onCommit={(v) => setSizeAxis(2, v)} />
            </div>
          </Field>
        )}

        {isActor && (
          <Field id="sub-posture" label="Posture" value={STANCES.find(([id]) => id === doing)?.[1] ?? 'Stands'} open={openField === 'sub-posture'} onToggle={onToggleField} changes={steps.length > 1} onNextMark={onNextMark}>
            <div className="space-y-2.5">
              <SnapTiles choices={stanceChoices} snap={snap} disabled={disabled} onPick={chooseDoing} />
              {step > 0 && (
                <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2">
                  <CommitNumber
                    label="Done at (s)"
                    value={Number((steps[step]!.at * duration).toFixed(2))}
                    min={0}
                    max={duration}
                    step={0.1}
                    disabled={disabled}
                    onCommit={(val) => {
                      const next = timeStep(steps, step, val / duration);
                      updateObject(withSteps(object, next));
                    }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => updateObject(withSteps(object, steps.filter((_, idx) => idx !== step)))}
                  >
                    Take this step out
                  </Button>
                </div>
              )}
            </div>
          </Field>
        )}

        {!object.subjectId && (
          <Field id="sub-represents" label="Represents" value="Nobody from the film" open={openField === 'sub-represents'} onToggle={onToggleField}>
            <div className="space-y-2">
              <select
                aria-label="Represents"
                value={object.subjectId ?? ''}
                disabled={disabled}
                onChange={(e) => {
                  const asset = assets.find((a) => a.id === e.target.value);
                  if (!asset) return;
                  const renamed = renameSubject(layout, selectedIndex, asset.name);
                  stage.change({
                    ...renamed,
                    objects: renamed.objects.map((o, i) => (i === selectedIndex ? { ...o, subjectId: asset.id } : o)),
                  });
                }}
                className="h-8 w-full rounded border border-control bg-card px-2 text-xs text-text-primary"
              >
                <option value="">Nobody from the film</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id} disabled={layout.objects.some((o, i) => i !== selectedIndex && o.subjectId === a.id)}>
                    {a.name}
                  </option>
                ))}
              </select>
              {isActor && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-muted">Body</span>
                  <div className="flex gap-1">
                    {([['person', 'Person'], ['four_legs', 'Four legs']] as const).map(([body, label]) => (
                      <button
                        key={body}
                        type="button"
                        disabled={disabled}
                        aria-pressed={(object.body ?? 'person') === body}
                        onClick={() => updateObject({ ...object, body: body as PrevisActorBody, size: standInSize(body, object.size[1]) })}
                        className="h-7 rounded bg-card px-2.5 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Field>
        )}

        {!inSet && !isPerformer(object) && (
          <Field id="sub-scope" label="Counts for" value={shotOnly ? 'Only this shot' : `All ${shotsHere} shots here`} open={openField === 'sub-scope'} onToggle={onToggleField}>
            <div className="grid grid-cols-2 gap-1.5">
              {([['shot', 'Only this shot'], ['all', `All ${shotsHere} shots here`]] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  disabled={disabled}
                  aria-pressed={(shotOnly ? 'shot' : 'all') === val}
                  onClick={() => (val === 'shot' ? stage.mark(object) : stage.reset(object))}
                  className="h-8 rounded bg-card px-2 text-xs font-medium text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
        )}
      </div>

      <Button size="sm" variant="ghost" disabled={disabled} onClick={() => stage.change(renameSubject(layout, selectedIndex))}>
        Take {partName(object.name)} out
      </Button>
    </div>
  );
}
