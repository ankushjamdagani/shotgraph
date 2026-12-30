import { useEffect, useState, type ReactNode } from 'react';
import { camerasToLookAt, setCameraKey } from '../../../../server/src/domain/setCameras';
import type { CameraRecheck } from '../../../../server/src/services/recheckCameras';
import { cameraFitWords } from '../../../../server/src/services/shotCamera/fitWords';
import { keepSetCameras, onSetCameras, openSetCameras, useSetCameras } from '../../services/setCameras';
import { apiJson } from '../../services/api';
import { rebasedWrite } from '../../services/rebasedWrite';
import { switchVariant } from '../../services/switchVariant';
import type { FilmProject } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui';
import type { RoomTarget } from './FilmStage';
import type { PipelineFlowModel } from './pipelineFlowModel';
import { StepNotice } from './StepNotice';

const cameras = (count: number) => `${count} approved ${count === 1 ? 'camera' : 'cameras'}`;

/** Says on the board that a 3D set changed under approved cameras, and leads to the list. */
export function SetCamerasNotice({ project }: { project: FilmProject }) {
  const changed = Object.values(project.builtPlaces ?? {}).map((place) => ({ place, count: camerasToLookAt(project, place.id).length })).filter(({ count }) => count > 0);
  if (!changed.length) return null;
  const say = ({ place, count }: (typeof changed)[number]) => `${place.name}: look at ${count} ${count === 1 ? 'camera' : 'cameras'}`;
  const [first] = changed;
  if (changed.length === 1) return <StepNotice label={say(first)} onOpen={() => openSetCameras(first.place.id)} />;
  return <StepNotice label={`${changed.length} 3D sets changed`} detail="Approved cameras stand in them. Look whether they still fit."
    actions={changed.map((entry) => ({ label: say(entry), onClick: () => { openSetCameras(entry.place.id); } }))} />;
}

/** The cameras of a 3D set that changed: those that still fit are kept together, the others are opened one by one. */
export function SetCameras({ project, flowModel, onFlush, onOpenRoom, onUpdateProject }: {
  project: FilmProject; flowModel: PipelineFlowModel;
  /** Saves open edits. False when they could not be saved. */
  onFlush: () => Promise<boolean>;
  onOpenRoom: (target: RoomTarget) => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [placeId, setPlaceId] = useState<string>();
  const [keeping, setKeeping] = useState(false);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => onSetCameras((next) => { setProblem(undefined); setPlaceId(next); }), []);
  const place = placeId ? project.builtPlaces?.[placeId] : undefined;
  const { list, error, checking, retry } = useSetCameras(project, place?.id);
  if (!place) return null;

  const all = list?.cameras ?? [];
  const of = (...kinds: Array<CameraRecheck['fit']['fit']>) => all.filter(({ fit }) => kinds.includes(fit.fit));
  const fits = of('fits'), unchecked = of('unchecked'), look = of('blocked', 'changed', 'also_changed'), without = of('made_without_set');
  const toOpen = look.length + without.length;

  /** Opens exactly this camera, also when another one of the shot, or another Previs, is in use. */
  const openCamera = async ({ previsId, planId, cameraId }: Pick<CameraRecheck, 'previsId' | 'planId' | 'cameraId'>, target: RoomTarget, elsewhere: boolean) => {
    setProblem(undefined);
    setOpening(true);
    try {
      if (!(await onFlush())) return;
      if (elsewhere) {
        const switched = await switchVariant(project.id, previsId);
        if (!switched) return;
        onUpdateProject(switched);
      }
      if (project.nodes[previsId]?.previsShots?.[planId]?.inUse !== cameraId) {
        onUpdateProject((await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/nodes/${previsId}/shots/${encodeURIComponent(planId)}/cameras/${cameraId}/use`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false, rebases }))).project);
      }
      setPlaceId(undefined);
      onOpenRoom(target);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'The camera could not be opened.');
    } finally {
      setOpening(false);
    }
  };
  const shotOf = ({ sceneId, previsId, planId, cameraId }: CameraRecheck) => {
    const scene = flowModel.scenes.find(({ sceneNode }) => sceneNode?.id === sceneId);
    const at = scene?.shots.findIndex(({ plan }) => plan?.id === planId) ?? -1;
    const node = project.nodes[sceneId], previs = project.nodes[previsId];
    const plan = node?.shotList?.find(({ id }) => id === planId);
    const frames = previs?.previsShots?.[planId]?.cameras.find(({ id }) => id === cameraId)?.approvedRehearsal?.frames;
    // A scene in another script is not on the page. Another Previs of a scene on the page is changed to first.
    const onPage = scene && at >= 0;
    const here = onPage && scene.previsNode?.id === previsId;
    return {
      number: scene && at >= 0 ? `${scene.index + 1}.${at + 1}` : '', label: plan?.label || plan?.action || 'Shot',
      picture: resolveMediaPreviewSrc(project.id, frames?.startUrl),
      open: onPage ? () => void openCamera({ previsId, planId, cameraId }, { sceneIndex: scene.index, planId, step: 'previs' }, !here) : undefined,
      elsewhere: here ? undefined : `In ${previs?.variantLabel || (scene ? 'another Previs' : `“${node?.title || 'another scene'}”`)}, which is not in use.`,
    };
  };
  const keep = async () => {
    if (!list) return;
    setKeeping(true);
    setProblem(undefined);
    try {
      if (!(await onFlush())) return;
      onUpdateProject((await keepSetCameras(project.id, place.id, list.versionId, fits.map(setCameraKey))).project);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'The cameras could not be kept.');
      retry();
    } finally {
      setKeeping(false);
    }
  };

  const picture = (src: string | undefined, name: string) => <span className="block aspect-video w-[89px] shrink-0 overflow-hidden rounded bg-card">
    {src && <img src={src} alt={name} loading="lazy" className="size-full object-cover" />}</span>;
  const group = (title: string, count: string, children: ReactNode, action?: ReactNode) => <section aria-label={title} className="mt-6">
    <div className="mb-3 flex min-h-9 items-center gap-3"><h3 className="text-heading font-semibold">{title}</h3><span className="text-sm text-text-secondary">{count}</span><span className="ml-auto">{action}</span></div>
    {children}</section>;
  const rows = (entries: CameraRecheck[], button: string) => <ul className="border-t border-subtle">{entries.map((entry) => {
    const { number, label, picture: src, open, elsewhere } = shotOf(entry);
    return <li key={setCameraKey(entry)} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-subtle py-2.5 text-sm">
      {picture(src, `Camera of ${number || label}`)}
      <span className="min-w-0 flex-1 basis-40 font-semibold">{number} {label}</span>
      <span className="min-w-0 flex-1 basis-48 text-text-secondary">{cameraFitWords(entry.fit)} {elsewhere}</span>
      {open && <Button size="sm" variant="secondary" disabled={opening} aria-label={`${button} of ${number}`} onClick={open}>{button}</Button>}
    </li>;
  })}</ul>;

  return <Dialog open onOpenChange={(next) => { if (!next) setPlaceId(undefined); }}>
    <DialogContent className="max-w-4xl">
      <p className="text-sm text-text-secondary">{place.name}</p>
      <DialogTitle className="mt-1">{!list ? 'Looking at the cameras' : all.length === 0 ? 'Every approved camera fits the 3D set'
        : toOpen ? `The 3D set changed. Look at ${toOpen} ${toOpen === 1 ? 'camera' : 'cameras'}.` : unchecked.length ? 'The 3D set changed. Checking its cameras.' : 'The 3D set changed. Every camera still fits.'}</DialogTitle>
      <DialogDescription>{list?.changes} {all.length > 0 && 'Every camera, frame and take is still here.'}</DialogDescription>
      <div role="status" className="mt-3 text-sm text-text-secondary empty:hidden">{!list && !error ? 'One moment…' : checking && unchecked.length > 0 ? `Holding ${cameras(unchecked.length)} against the detailed set…` : ''}</div>
      {(problem ?? error) && <p role="alert" className="mt-3 text-sm text-danger">{problem ?? error}</p>}
      {fits.length > 0 && group('Still fit', cameras(fits.length), <ul className="flex flex-wrap gap-3.5">{fits.map((entry) => {
        const { number, label, picture: src } = shotOf(entry);
        return <li key={setCameraKey(entry)} className="text-xs text-text-secondary">{picture(src, `Camera of ${number || label}`)}<span className="mt-1 block max-w-[89px] truncate">{number || label}</span></li>;
      })}</ul>, <Button loading={keeping} onClick={() => void keep()}>{fits.length === 1 ? 'Keep it' : `Keep all ${fits.length}`}</Button>)}
      {look.length > 0 && group('Need a look', cameras(look.length), rows(look, 'Open camera'))}
      {without.length > 0 && group('Made without a set', `${without.length} ${without.length === 1 ? 'camera' : 'cameras'}`, rows(without, 'Place it'))}
      {unchecked.length > 0 && !checking && group('Not checked yet', cameras(unchecked.length), rows(unchecked, 'Open camera'), <Button variant="secondary" onClick={retry}>Check the cameras</Button>)}
    </DialogContent>
  </Dialog>;
}
