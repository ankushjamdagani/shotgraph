import { useRef, useState } from 'react';
import { Film } from 'lucide-react';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import type { FilmProject, VersionNode } from '../../../../types';
import { ApprovedCamera } from '../frame/ApprovedCamera';
import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';

export type ShootSelection =
  | { kind: 'camera' }
  | { kind: 'frame' }
  | { kind: 'take'; takeId: string };

export function ShootPicture({
  project,
  node,
  selection,
  frame,
  selectedTake,
  nameOf,
  otherTakes,
  onVideo,
  onTime,
}: {
  project: FilmProject;
  node: VersionNode;
  selection: ShootSelection;
  /** What the take will start from, while there is no take. */
  frame?: StoryboardFrame;
  selectedTake?: VersionNode;
  nameOf: (take: VersionNode) => string;
  otherTakes: VersionNode[];
  /** The take's player, for the controls under the picture. */
  onVideo: (video: HTMLVideoElement | null) => void;
  onTime: (sec: number) => void;
}) {
  const secondVideo = useRef<HTMLVideoElement | null>(null);
  const [otherId, setOtherId] = useState('');
  const other = otherTakes.find((take) => take.id === otherId);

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

  const frameSrc = selection.kind === 'frame' ? resolveMediaPreviewSrc(project.id, frame?.mediaUrl) : undefined;
  return frameSrc
    ? <div className="absolute inset-0 bg-black"><img src={frameSrc} alt="The frame" className="size-full object-contain" /></div>
    : <ApprovedCamera project={project} node={node} />;
}
