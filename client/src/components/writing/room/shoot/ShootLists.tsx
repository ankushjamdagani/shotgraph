import type { ReactNode } from 'react';
import { takeFlag } from '../../../../../../server/src/domain/takeFreshness';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import type { VersionNode } from '../../../../types';
import { Button } from '../../../ui/button';

const row = 'flex w-full items-center gap-3 rounded-lg border-2 border-transparent bg-card p-1.5 text-left transition-colors duration-fast hover:bg-hover aria-pressed:border-focus focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus';
const Thumb = ({ src }: { src?: string }) => (
  <span className={`h-[54px] w-24 shrink-0 overflow-hidden rounded ${src ? 'bg-black' : 'border border-dashed border-control'}`}>
    {src && (/\.(mp4|webm|mov)$/i.test(src)
      ? <video src={src} muted playsInline preload="metadata" className="size-full object-contain" />
      : <img src={src} alt="" className="size-full object-contain" />)}
  </span>
);

/** Says which camera a frame or take shows, once another one is approved. */
function MadeFrom({ approvedCameraId, made }: { approvedCameraId?: string; made?: { cameraId?: string; cameraNumber?: number } }) {
  if (!made?.cameraId || !made.cameraNumber || !approvedCameraId || made.cameraId === approvedCameraId) return null;
  return <span className="block text-xs text-text-muted">Made from camera {made.cameraNumber}</span>;
}

/** The takes of a shot, the one on screen marked. */
export function TakeList({ projectId, approvedCameraId, node, takes, nameOf, shownId, chosenId, heading, onShow, archivedCount, showArchived, onToggleArchived }: {
  projectId: string;
  approvedCameraId?: string;
  node: VersionNode;
  takes: VersionNode[];
  nameOf: (take: VersionNode) => string;
  shownId?: string;
  chosenId?: string;
  heading?: ReactNode;
  onShow: (takeId: string) => void;
  archivedCount: number;
  showArchived: boolean;
  onToggleArchived: () => void;
}) {
  return (
    <section aria-label="Takes" className="space-y-2">
      <div className="flex min-h-7 items-center justify-between gap-2"><h3 className="font-semibold">Takes</h3>{heading}</div>
      {takes.map((take) => {
        const seconds = Number(take.artifacts.metadata?.durationSec);
        const old = ['frame_changed', 'camera_changed'].includes(takeFlag(node, take) ?? '');
        const facts = [
          take.videoTakeArchived ? 'Archived' : take.id === chosenId ? 'In the film' : 'Not in the film',
          Number.isFinite(seconds) && seconds > 0 ? `${Number(seconds.toFixed(1))} s` : undefined,
        ].filter(Boolean).join(', ');
        return (
          <button key={take.id} type="button" aria-pressed={take.id === shownId} onClick={() => onShow(take.id)} className={row}>
            <Thumb src={resolveMediaPreviewSrc(projectId, take.artifacts.mediaUrl)} />
            <span className="min-w-0">
              <span className="block truncate font-medium">{nameOf(take)}</span>
              <span className="block text-xs text-text-muted">{facts}</span>
              {old && <span className="block text-xs text-warning">Needs a look</span>}
              <MadeFrom approvedCameraId={approvedCameraId} made={take.generatedAgainst} />
            </span>
          </button>
        );
      })}
      {archivedCount > 0 && (
        <Button size="sm" variant="ghost" onClick={onToggleArchived}>
          {showArchived ? `Hide archived (${archivedCount})` : `Archived (${archivedCount})`}
        </Button>
      )}
    </section>
  );
}
