import { shotPlaceId } from '../../../../../../server/src/domain/assets';
import { setHasPlan } from '../../../../../../server/src/domain/builtPlace';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { textModelEngine, useAiAction } from '../../../ai/useAiAction';
import type { useCameraActions } from '../../../canvas/hud/previs/CameraBar';

export function useSketchFraming(project: FilmProject, scene: VersionNode, panel: ShotPlan | undefined,
  onUpdateProject: (project: FilmProject) => void, cameraAction: ReturnType<typeof useCameraActions>, making?: string) {
  const framingModel = useAiAction(project, 'camera.framing', onUpdateProject, { requireReference: true });
  const place = panel && project.assets?.[shotPlaceId(project, scene, panel) ?? ''];
  const sketch = panel?.frame;
  const hasSketch = Boolean(sketch?.mediaUrl && resolveMediaPreviewSrc(project.id, sketch.mediaUrl));
  const framingBlocked = !hasSketch ? 'No sketch for this shot.'
    : making ? 'A camera is being made for this shot.'
    : !panel?.action.trim() ? 'Say what we see first.'
    : !place ? 'Choose where the shot is first.'
    : !place.builtPlaceId || !setHasPlan(project.builtPlaces?.[place.builtPlaceId]) ? `${place.name} has no 3D set yet.`
    : undefined;

  const applySketchFraming = async (previsId?: string) => {
    const engine = textModelEngine(framingModel.model?.id);
    if (framingBlocked || !sketch || !engine || !framingModel.ready) return;
    const model = framingModel.model?.modelName;
    await cameraAction('', { fromPlan: true, framing: { sketchId: sketch.id, engine, ...(model ? { model } : {}) } }, previsId);
  };
  return { framingModel, framingBlocked, hasSketch, applySketchFraming };
}
