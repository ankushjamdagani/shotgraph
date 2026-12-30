import { effectiveOptics } from '../../../../../../server/src/domain/previs/camera';
import { shotBuiltPlace } from '../../../../../../server/src/domain/placeStaging';
import { rehearsalPanelAspectRatio } from '../../../../../../server/src/domain/rehearsalIntent';
import { rehearsalDuration } from '../../../../../../server/src/domain/shotRehearsal';
import { shotLayout, shotLight } from '../../../../../../server/src/domain/shotSet';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import type { FilmProject, VersionNode } from '../../../../types';
import { previsRenderConfigFor } from '../../../../utils/three/previsRenderConfigFor';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';

/** One of the shot's cameras that is only looked at. */
export function OtherCamera({ project, node, scene, plans, plan, camera, sec }: { project: FilmProject; node: VersionNode; scene: VersionNode; plans: ShotPlan[]; plan: ShotPlan; camera: ShotCamera; sec: number }) {
  const settings = camera.camera ?? {};
  const place = shotBuiltPlace(project, node, plan, camera.id);
  const light = shotLight(node, plan.locationId, camera);
  const aspectRatio = rehearsalPanelAspectRatio(plan, settings.aspectRatio ?? scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const [w, h] = aspectRatio.split(':').map(Number);
  const duration = rehearsalDuration(plan, camera) ?? 4;
  return <PrevisViewport3D fill showOverlay={false} viewMode="viewfinder" place={place ? { projectId: project.id, ...place } : undefined} placeLight={light}
    renderConfig={previsRenderConfigFor(project, light)} optics={effectiveOptics(project.camera, settings.cameraBody, w / h, settings.lensFocalLength)}
    path={settings.path} blocking={shotLayout(project, node, plans, plan.id, camera.id)} moveType={(settings.cameraMovement || 'static') as PrevisViewport3DProps['moveType']}
    durationSec={duration} cameraOffset={settings.cameraOffset} targetOffset={settings.targetOffset} shotType={settings.shotType}
    aspectRatio={aspectRatio} lensLabel={settings.lensFocalLength} apertureLabel={settings.aperture} seek={{ sec: Math.min(sec, duration), id: Math.round(sec * 100) + 1 }} />;
}
