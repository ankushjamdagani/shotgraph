import { useRef, useState } from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';
import { effectiveOptics } from '../../../../../../server/src/domain/previs/camera';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import type { FilmProject, VersionNode } from '../../../../types';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';
import { Button } from '../../../ui/button';
import { OutputRating, TraceLink } from '../../../ui/generation-feedback';
import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';

export type ShootSelection =
  | { kind: 'camera' }
  | { kind: 'frame'; which: 'start' | 'end' }
  | { kind: 'take'; takeId: string };

export function ShootPicture({
  project,
  node,
  selection,
  startFrame,
  endFrame,
  startApproved,
  endApproved,
  composition,
  selectedTake,
  nameOf,
  compare,
  onToggleCompare,
  otherTakes,
  onVideo,
  onTime,
}: {
  project: FilmProject;
  node: VersionNode;
  selection: ShootSelection;
  startFrame?: StoryboardFrame;
  endFrame?: StoryboardFrame;
  startApproved: boolean;
  endApproved: boolean;
  composition?: { start?: string; end?: string };
  selectedTake?: VersionNode;
  nameOf: (take: VersionNode) => string;
  compare: boolean;
  onToggleCompare: () => void;
  otherTakes: VersionNode[];
  /** The take's player, for the controls under the picture. */
  onVideo: (video: HTMLVideoElement | null) => void;
  onTime: (sec: number) => void;
}) {
  const secondVideo = useRef<HTMLVideoElement | null>(null);
  const [otherId, setOtherId] = useState('');
  const other = otherTakes.find((take) => take.id === otherId);
  const snapshot = node.sourceRehearsal;
  const camera = snapshot?.camera;
  const cameraStill = resolveMediaPreviewSrc(project.id, snapshot?.frames?.startUrl);

  if (selection.kind === 'take' && selectedTake) {
    const videoSrc = resolveMediaPreviewSrc(project.id, selectedTake.artifacts.mediaUrl);
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black">
        {videoSrc ? (
          <video
            ref={onVideo}
            key={selectedTake.id}
            src={videoSrc}
            playsInline
            aria-label={nameOf(selectedTake)}
            className="size-full min-w-0 flex-1 object-contain"
            onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
            onPlay={() => void secondVideo.current?.play().catch(() => {})}
            onPause={() => secondVideo.current?.pause()}
            onSeeked={(event) => {
              if (secondVideo.current) secondVideo.current.currentTime = event.currentTarget.currentTime;
            }}
          />
        ) : (
          <div className="grid justify-items-center gap-2 text-xs text-text-muted">
            <Film className="size-6" />
            <span>{selectedTake.type === 'source.motion' ? 'Code animation not rendered yet' : 'No video file yet'}</span>
          </div>
        )}
        {videoSrc && other && (
          <video
            ref={secondVideo}
            key={other.id}
            src={resolveMediaPreviewSrc(project.id, other.artifacts.mediaUrl)}
            muted
            playsInline
            aria-label={`Compare ${nameOf(other)}`}
            className="size-full min-w-0 flex-1 border-l border-subtle object-contain"
          />
        )}
        <div className="absolute left-3 top-3 flex items-center gap-2">
          <span className="rounded bg-black/75 px-2 py-1 text-xs text-white">{nameOf(selectedTake)}</span>
          {videoSrc && otherTakes.length > 0 && (
            <select
              aria-label="Compare with another take"
              className="h-6 rounded bg-black/75 px-1 text-xs text-white"
              value={other?.id ?? ''}
              onChange={(event) => setOtherId(event.target.value)}
            >
              <option value="">Compare with…</option>
              {otherTakes.map((take) => (
                <option key={take.id} value={take.id}>
                  {nameOf(take)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    );
  }

  if (selection.kind === 'frame') {
    const which = selection.which;
    const frame = which === 'end' ? endFrame : startFrame;
    const approved = which === 'end' ? endApproved : startApproved;
    const frameSrc = resolveMediaPreviewSrc(project.id, frame?.mediaUrl);
    const compSrc = resolveMediaPreviewSrc(project.id, composition?.[which] ?? (which === 'start' ? snapshot?.frames?.startUrl : snapshot?.frames?.endUrl));
    const caption = (which === 'end' ? 'End frame' : 'Start frame') + (approved ? '' : ' · Not approved');
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-black">
        {frameSrc ? (
          <img src={frameSrc} alt={caption} className="size-full min-w-0 flex-1 object-contain" />
        ) : compSrc ? (
          <img src={compSrc} alt="Approved camera" className="size-full min-w-0 flex-1 object-contain" />
        ) : (
          <div className="grid justify-items-center gap-2 text-xs text-text-muted">
            <ImageIcon className="size-6" />
            <span>No {which} frame yet</span>
          </div>
        )}
        {compare && frameSrc && compSrc && (
          <img src={compSrc} alt="Approved camera" className="size-full min-w-0 flex-1 border-l border-subtle object-contain" />
        )}
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <span className="rounded bg-black/75 px-2 py-1 text-xs text-white">{caption}</span>
          {frameSrc && compSrc && (
            <Button size="sm" variant="secondary" className="h-6 px-2 text-xs" onClick={onToggleCompare}>
              {compare ? 'Hide camera' : 'Compare with camera'}
            </Button>
          )}
        </div>
        {frame?.traceId && (
          <div className="absolute bottom-3 right-3 flex gap-2 rounded bg-surface/90 p-2">
            <OutputRating projectId={project.id} output={{ kind: 'frame', id: frame.id, traceId: frame.traceId }} compact />
            <TraceLink projectId={project.id} traceId={frame.traceId} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black">
      {cameraStill ? (
        <img src={cameraStill} alt="Approved camera" className="size-full object-contain" />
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
      <span className="absolute bottom-3 left-3 rounded bg-black/75 px-2 py-1 text-xs text-white">Approved camera</span>
    </div>
  );
}
