import { cameraMoveWords } from '../../../../../../../server/src/domain/previs/cameraWords';
import { verticalFovToFocalLengthMm } from '../../../../../../../server/src/domain/previs/camera';
import { ActionMarksEditor } from '../../../../canvas/hud/ActionMarksEditor';
import { SecondsInput } from '../../layout/SecondsInput';
import { BACKGROUNDS, goAround as goAroundSubject, HEIGHTS, SHAKES, SIDES, sizesFor, sideOf, viewpoints } from '../dials';
import { angles } from '../exact';
import { plannedSizeId, type FramingAngle, type SizeId } from '../measured';
import type { useCameraEditor } from '../useCameraEditor';
import { CommitNumber, Field, SnapTiles, type SnapChoice } from './Field';
import { LensField, MoveField } from './cameraSubfields';

export function CameraPanel({ editor }: { editor: ReturnType<typeof useCameraEditor> }) {
  const {
    camera, openField, setOpenField, framed, measured: seen, pose,
    parsedMove, ownMove, keyAtPlayhead, editedKey, setWholeAt, anew, movedByHand, busy, pending,
    snap, buildChoiceTrajectory, applySize, applySide, applyHeight, applyLens,
    setPose, stepToMark, showMove,
  } = editor;
  const {
    panel, inUse, path, changePath, shotType, setMoveType,
    lens, aperture, setAperture, plannedDuration, setPlannedDuration, playheadSec,
    seekTo, stageLayout, framing, editFraming, optics, actionMarks, setActionMarks,
  } = camera;

  // What was chosen keeps its name until somebody moves the camera by hand. The plan may turn it a little, or move it
  // during the shot, and then it would read "Custom" right after it was chosen.
  const measured = !seen || movedByHand || !framing ? seen : { ...seen, size: (shotType ?? 'medium_shot') as SizeId, side: framing.side, height: framing.angle };
  const turnedAside = !movedByHand && seen && framing && seen.side !== framing.side && framing.angle !== 'overhead';

  const toggle = (id: string) => {
    showMove(undefined);
    setOpenField((cur) => (cur === id ? null : id));
  };

  const objects = stageLayout?.objects ?? [];
  const isThing = framed ? framed.kind !== 'actor' && framed.kind !== 'bird' : false;
  const sizeOptions = sizesFor(isThing);
  const currentView = sideOf(framing);
  const inMount = currentView === 'pov' || currentView === 'shoulder';
  const vpChoices = viewpoints(stageLayout, framing);
  const currentVpId = framing?.mount === 'pov' && framing.subjects[0]
    ? `pov:${framing.subjects[0]}`
    : framing?.shoulder && framing.subjects[1]
      ? `shoulder:${framing.subjects[1]}`
      : 'free';
  const currentVpLabel = vpChoices.find((v) => v.id === currentVpId)?.label ?? 'Free camera';
  const inEyes = framing?.mount === 'pov';

  const currentMm = optics ? Math.round(verticalFovToFocalLengthMm(pose.fov, optics.gate.heightMm, optics.projection)) : 35;
  const { turn, tilt } = angles(pose.position, pose.target);
  const lean = path ? (path.keys[Math.max(0, keyAtPlayhead)]?.roll ?? 0) : (framing?.roll ?? 0);

  const near = measured && typeof measured.size !== 'string' ? measured.size.near : undefined;
  const sizeLabel = measured
    ? (near ? `Custom, near ${(sizeOptions.find(([id]) => id === near)?.[1] ?? near).toLowerCase()}`
      : sizeOptions.find(([id]) => id === measured.size)?.[1] ?? 'Custom')
    : (sizeOptions.find(([id]) => id === shotType)?.[1] ?? 'Medium');

  const sideLabel = measured
    ? (typeof measured.side === 'string'
      ? (SIDES.find(([id]) => id === measured.side)?.[1] ?? measured.side)
      : `Custom, ${measured.side}°`)
    : (SIDES.find(([id]) => id === framing?.side)?.[1] ?? 'In front');

  const heightLabel = measured
    ? (typeof measured.height === 'string'
      ? (HEIGHTS.find(([id]) => id === measured.height)?.[1] ?? measured.height)
      : `Custom, ${Math.abs(measured.height)}° ${measured.height < 0 ? 'from below' : 'from above'}`)
    : (HEIGHTS.find(([id]) => id === framing?.angle)?.[1] ?? 'Eye level');

  const shakeVal = framing?.shake ?? 0;
  const shakeLabel = SHAKES.find(([v]) => Math.abs(v - shakeVal) < 0.05)?.[1] ?? `${Math.round(shakeVal * 100)}%`;
  const bgLabel = BACKGROUNDS.find(([id]) => id === aperture)?.[1] ?? aperture;

  const framedChoices: SnapChoice[] = objects.length > 1
    ? [
      ...objects.map((o) => ({
        id: o.name,
        label: o.name,
        active: !framing?.everyone && framing?.subjects[0] === o.name,
        variant: { key: `on:${o.name}`, trajectory: buildChoiceTrajectory({ framedSubject: o.name }) },
      })),
      {
        id: '__everyone__',
        label: 'Everyone',
        active: Boolean(framing?.everyone),
        variant: { key: 'on:everyone', trajectory: buildChoiceTrajectory({ framedSubject: objects[0]?.name ?? '', everyone: true }) },
      },
    ]
    : [];

  const vpSnapChoices: SnapChoice[] = vpChoices.map((vp) => ({
    id: vp.id,
    label: vp.label,
    active: currentVpId === vp.id,
    variant: {
      key: `vp:${vp.id}`,
      trajectory: buildChoiceTrajectory({ viewpoint: vp.id }),
      ...(vp.kind === 'pov' && vp.person ? { rider: vp.person } : inEyes && vp.kind !== 'pov' ? { rider: null } : {}),
    },
  }));

  const planSize = plannedSizeId(panel.shotType);
  const sizeSnapChoices: SnapChoice[] = (sizeOptions as ReadonlyArray<readonly [SizeId, string]>).map(([id, label]) => ({
    id,
    label,
    active: (movedByHand ? measured?.size : shotType ?? 'medium_shot') === id,
    planned: planSize === id,
    variant: { key: `size:${id}`, trajectory: buildChoiceTrajectory({ size: id }) },
  }));

  const sideSnapChoices: SnapChoice[] = SIDES.map(([id, label]) => ({
    id: id!,
    label,
    active: measured?.side === id,
    variant: { key: `side:${id}`, trajectory: buildChoiceTrajectory({ side: id }) },
  }));

  const heightSnapChoices: SnapChoice[] = HEIGHTS.map(([id, label]) => ({
    id: id!,
    label,
    active: measured?.height === id,
    variant: { key: `height:${id}`, trajectory: buildChoiceTrajectory({ height: id as FramingAngle }) },
  }));

  const onMark = Boolean(ownMove && keyAtPlayhead >= 0);
  const sizeDiffers = Boolean(planSize) && !ownMove && (movedByHand ? measured?.size : shotType) !== planSize;
  // A path of its own says itself where the camera goes, so another subject would change nothing that is seen.
  const followsPath = <p className="text-text-secondary">The camera follows a path of its own. Use a simple move first, under Movement.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading font-semibold text-text-primary">Camera {inUse?.number ?? 1}</h2>
        {movedByHand && !ownMove && (
          <button type="button" disabled={busy} onClick={anew} title="Back to the framing before it was moved by hand" className="text-xs text-text-secondary underline underline-offset-4 hover:text-text-primary">
            Reset
          </button>
        )}
      </div>

      {onMark && path && (
        <div className="flex items-center justify-between rounded-md bg-card px-2.5 py-1.5 text-xs">
          <span>
            <b>Mark {keyAtPlayhead + 1} of {path.keys.length}</b>, {editedKey >= 0 ? 'only this moment changes' : 'the whole move changes'}
          </span>
          <button
            type="button"
            onClick={() => setWholeAt(editedKey >= 0 ? playheadSec : undefined)}
            className="text-text-secondary underline underline-offset-4 hover:text-text-primary"
          >
            {editedKey >= 0 ? 'Whole move' : 'Only this mark'}
          </button>
        </div>
      )}

      <div>
        {objects.length > 1 && (
          <Field
            id="framed-on"
            label="Framed on"
            value={framing?.everyone ? 'Everyone' : (framing?.subjects[0] ?? objects[0]!.name)}
            open={openField === 'framed-on'}
            onToggle={toggle}
          >
            {ownMove ? followsPath : <SnapTiles
              choices={framedChoices}
              snap={snap}
              disabled={busy}
              onPick={(id) => {
                if (!framing) return;
                anew();
                if (id === '__everyone__') editFraming({ everyone: true, mount: undefined, shoulder: undefined });
                else editFraming(goAroundSubject(stageLayout, framing, id));
              }}
            />}
          </Field>
        )}

        {vpChoices.length > 1 && (
          <Field id="viewpoint" label="Viewpoint" value={currentVpLabel} open={openField === 'viewpoint'} onToggle={toggle}>
            {ownMove ? followsPath : <SnapTiles
              choices={vpSnapChoices}
              snap={snap}
              disabled={busy}
              onPick={(id) => {
                if (!framing) return;
                const chosen = vpChoices.find((v) => v.id === id);
                if (!chosen) return;
                anew();
                if (chosen.kind === 'free') {
                  editFraming({ mount: undefined, shoulder: undefined });
                } else {
                  editFraming({
                    mount: chosen.kind === 'pov' ? 'pov' : undefined,
                    shoulder: chosen.kind === 'shoulder' ? true : undefined,
                    subjects: chosen.subjects ?? framing.subjects,
                  });
                }
              }}
            />}
          </Field>
        )}

        <Field
          id="size"
          label="Shot size"
          value={sizeLabel}
          open={openField === 'size'}
          onToggle={toggle}
          changes={Boolean(ownMove)}
          onNextMark={() => stepToMark(1)}
          planDiffers={sizeDiffers ? (planSize === 'macro_detail' ? 'detail' : sizeOptions.find(([id]) => id === planSize)?.[1].toLowerCase()) : undefined}
          onUsePlan={() => planSize && applySize(planSize)}
        >
          <div className="space-y-2.5">
            <SnapTiles choices={sizeSnapChoices} snap={snap} disabled={busy} onPick={(id) => applySize(id as SizeId)} />
            {framing && !path && !inMount && framing.angle !== 'overhead' && (
              <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2">
                <span className="text-text-muted">In the picture</span>
                <div className="flex gap-1">
                  {([['left', 'Left'], [undefined, 'Middle'], ['right', 'Right']] as const).map(([val, label]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={busy}
                      aria-pressed={(framing.inFrame ?? undefined) === val}
                      onClick={() => editFraming({ inFrame: val })}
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

        {!inMount && (
          <Field id="side" label="Side" value={sideLabel} open={openField === 'side'} onToggle={toggle} changes={Boolean(ownMove)} onNextMark={() => stepToMark(1)}>
            <SnapTiles choices={sideSnapChoices} snap={snap} disabled={busy} onPick={applySide} />
            {turnedAside && <p className="mt-2 text-text-secondary">Turned from there to keep everything in view. Drag the picture to put it where you want.</p>}
          </Field>
        )}

        {!inMount && (
          <Field id="height" label="Height" value={heightLabel} open={openField === 'height'} onToggle={toggle} changes={Boolean(ownMove)} onNextMark={() => stepToMark(1)}>
            <SnapTiles choices={heightSnapChoices} snap={snap} disabled={busy} onPick={(id) => applyHeight(id as FramingAngle)} />
          </Field>
        )}

        <Field id="place" label="Place" value={`${pose.position[0].toFixed(1)}, ${pose.position[1].toFixed(1)}, ${pose.position[2].toFixed(1)} m`} open={openField === 'place'} onToggle={toggle} changes={Boolean(ownMove)} onNextMark={() => stepToMark(1)}>
          <div className="flex gap-2">
            {([['X (m)', 0], ['Y (m)', 1], ['Z (m)', 2]] as const).map(([lbl, axis]) => (
              <CommitNumber
                key={lbl}
                label={lbl}
                value={Number(pose.position[axis].toFixed(2))}
                min={-600}
                max={600}
                disabled={busy}
                onCommit={(v) => {
                  const nextPos = pose.position.map((old, i) => (i === axis ? v : old)) as [number, number, number];
                  setPose(pose, { ...pose, position: nextPos });
                }}
              />
            ))}
          </div>
        </Field>

        <Field id="turn" label="Turn" value={`${Math.round(turn)}°, tilt ${Math.round(tilt)}°${Math.round(lean) ? `, lean ${Math.round(lean)}°` : ''}`} open={openField === 'turn'} onToggle={toggle} changes={Boolean(ownMove)} onNextMark={() => stepToMark(1)}>
          <div className="flex gap-2">
            <CommitNumber
              label="Turn (°)"
              value={Math.round(turn)}
              min={-360}
              max={360}
              step={1}
              disabled={busy}
              onCommit={(v) => {
                const rad = (v * Math.PI) / 180;
                const tiltRad = (tilt * Math.PI) / 180;
                const dist = Math.hypot(pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]) || 1;
                const flat = dist * Math.cos(tiltRad);
                setPose(pose, { ...pose, target: [pose.position[0] + flat * Math.sin(rad), pose.position[1] + dist * Math.sin(tiltRad), pose.position[2] + flat * Math.cos(rad)] });
              }}
            />
            <CommitNumber
              label="Tilt (°)"
              value={Math.round(tilt)}
              min={-89}
              max={89}
              step={1}
              disabled={busy}
              onCommit={(v) => {
                const rad = (turn * Math.PI) / 180;
                const tiltRad = (v * Math.PI) / 180;
                const dist = Math.hypot(pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]) || 1;
                const flat = dist * Math.cos(tiltRad);
                setPose(pose, { ...pose, target: [pose.position[0] + flat * Math.sin(rad), pose.position[1] + dist * Math.sin(tiltRad), pose.position[2] + flat * Math.cos(rad)] });
              }}
            />
            <CommitNumber
              label="Lean (°)"
              value={Math.round(lean)}
              min={-60}
              max={60}
              step={1}
              disabled={busy}
              onCommit={(v) => {
                if (path) changePath({ ...path, keys: path.keys.map((k, i) => (editedKey < 0 || i === editedKey ? { ...k, roll: v } : k)) });
                else editFraming({ roll: v });
              }}
            />
          </div>
        </Field>

        <LensField
          currentMm={currentMm}
          lens={lens}
          planLens={panel.lens}
          aspect={camera.viewAspect}
          fov={pose.fov}
          subjectName={framing?.subjects[0] ?? 'subject'}
          open={openField === 'lens'}
          changes={Boolean(ownMove)}
          busy={busy}
          onToggle={toggle}
          onNextMark={() => stepToMark(1)}
          onApplyLens={applyLens}
        />

        <Field id="background" label="Background" value={bgLabel} open={openField === 'background'} onToggle={toggle}>
          <div className="grid grid-cols-3 gap-1.5">
            {BACKGROUNDS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                disabled={busy}
                aria-pressed={aperture === id}
                onClick={() => setAperture(id)}
                className="h-8 rounded bg-card px-2 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
              >
                {label}
              </button>
            ))}
          </div>
        </Field>

        <MoveField
          ownMove={ownMove}
          parsedMove={parsedMove}
          keyframes={editor.trajectory.keyframes}
          framing={framing}
          open={openField === 'move'}
          busy={busy}
          pending={pending}
          onToggle={toggle}
          onChangePath={changePath}
          onSetMoveType={(move) => { if (path) changePath(); setMoveType(move); }}
          onEditFraming={editFraming}
          onHoverMove={showMove}
        />

        <Field id="shake" label="Shake" value={shakeLabel} open={openField === 'shake'} onToggle={toggle}>
          <div className="grid grid-cols-3 gap-1.5">
            {SHAKES.map(([val, label]) => (
              <button
                key={label}
                type="button"
                disabled={busy}
                aria-pressed={Math.abs(shakeVal - val) < 0.05}
                onClick={() => editFraming({ shake: val || undefined })}
                className="h-8 rounded bg-card px-2 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
              >
                {label}
              </button>
            ))}
          </div>
          {path && shakeVal > 0 && <p className="mt-2 text-text-secondary">On a path of its own the picture here stays calm. The video model is still told that the camera is held by hand.</p>}
        </Field>

        <Field id="length" label="Length" value={`${plannedDuration} s`} open={openField === 'length'} onToggle={toggle}>
          <SecondsInput
            id="room-camera-seconds"
            className="w-full"
            value={plannedDuration}
            disabled={busy}
            onStep={(by) => {
              const next = Math.min(300, Math.max(0.1, Math.round((plannedDuration + by) * 100) / 100));
              setPlannedDuration(next);
              seekTo(0);
            }}
            onChange={(val) => {
              if (Number.isFinite(val)) {
                setPlannedDuration(Math.min(300, Math.max(0.1, Math.round(val * 100) / 100)));
                seekTo(0);
              }
            }}
          />
        </Field>

        <details className="border-b border-subtle py-2 text-xs">
          <summary className="cursor-pointer font-medium text-text-secondary hover:text-text-primary">
            Moments to hit{actionMarks.length ? ` (${actionMarks.length})` : ''}
          </summary>
          <div className="pt-2">
            <ActionMarksEditor marks={actionMarks} durationSec={plannedDuration} playheadSec={playheadSec} onChange={setActionMarks} disabled={busy} />
          </div>
        </details>

        <details className="py-2 text-xs">
          <summary className="cursor-pointer font-medium text-text-secondary hover:text-text-primary">
            What the models are told
          </summary>
          <div className="mt-2 space-y-2 rounded-lg border border-subtle bg-surface p-2.5 text-text-secondary">
            <p><strong className="text-text-primary">Picture model:</strong> Gets the camera’s picture and has to match it.</p>
            <p><strong className="text-text-primary">Video model:</strong> {cameraMoveWords(editor.trajectory.keyframes)}</p>
          </div>
        </details>
      </div>
    </div>
  );
}
