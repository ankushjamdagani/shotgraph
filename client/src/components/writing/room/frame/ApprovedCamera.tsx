import { Image as ImageIcon } from 'lucide-react';
import { effectiveOptics } from '../../../../../../server/src/domain/previs/camera';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';

/** The camera a frame is drawn over: its picture, or the set itself while there is none. */
export function ApprovedCamera({ project, node, still, label = 'Approved camera' }: { project: FilmProject; node: VersionNode; still?: string; label?: string }) {
  const snapshot = node.sourceRehearsal;
  const camera = snapshot?.camera;
  const src = still ?? resolveMediaPreviewSrc(project.id, snapshot?.frames?.startUrl);
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black">
      {src ? (
        <img src={src} alt="Approved camera" className="size-full object-contain" />
      ) : snapshot && camera ? (
        <PrevisViewport3D
          fill
          showOverlay={false}
          names="hidden"
          viewMode="viewfinder"
          place={snapshot.context?.builtPlace ? { projectId: project.id, ...snapshot.context.builtPlace } : undefined}
          placeLight={snapshot.context?.scene?.environment?.lightRig}
          blocking={snapshot.blocking}
          detailLevel={snapshot.detailLevel}
          durationSec={snapshot.durationSec}
          path={camera.path}
          cameraOffset={camera.cameraOffset}
          targetOffset={camera.targetOffset}
          moveType={camera.cameraMovement as PrevisViewport3DProps['moveType']}
          shotType={camera.shotType}
          optics={effectiveOptics(
            project.camera,
            camera.cameraBody,
            snapshot.aspectRatio,
            camera.lensFocalLength || '35mm Prime',
          )}
          aspectRatio={snapshot.aspectRatio}
        />
      ) : (
        <div className="grid justify-items-center gap-2 text-xs text-text-muted">
          <ImageIcon className="size-6" />
          <span>No approved camera yet</span>
        </div>
      )}
      <span className="absolute left-3 top-3 rounded-md bg-surface px-3 py-2 text-xs font-medium text-text-primary">{label}</span>
    </div>
  );
}
