import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';
import { takeFlag } from '../../../../../../server/src/domain/takeFreshness';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import type { VersionNode } from '../../../../types';
import { Button } from '../../../ui/button';
import type { ShootSource } from './shootStep';
import type { ShootSelection } from './ShootPicture';

export function ShootTray({
  projectId,
  node,
  source,
  selection,
  onSelect,
  startFrame,
  endFrame,
  startTakes,
  endTakes,
  endWanted,
  startApproved,
  endApproved,
  startFlagged,
  endFlagged,
  onAddEndFrame,
  onSelectFrameVersion,
  visibleTakes,
  archivedCount,
  showArchived,
  onToggleArchived,
  chosenTakeId,
}: {
  projectId: string;
  node: VersionNode;
  source: ShootSource;
  selection: ShootSelection;
  onSelect: (next: ShootSelection) => void;
  startFrame?: StoryboardFrame;
  endFrame?: StoryboardFrame;
  startTakes: StoryboardFrame[];
  endTakes: StoryboardFrame[];
  endWanted: boolean;
  startApproved: boolean;
  endApproved: boolean;
  startFlagged: boolean;
  endFlagged: boolean;
  onAddEndFrame: () => void;
  onSelectFrameVersion: (which: 'start' | 'end', frameId: string) => void;
  visibleTakes: VersionNode[];
  archivedCount: number;
  showArchived: boolean;
  onToggleArchived: () => void;
  chosenTakeId?: string;
}) {
  const showFrames = source === 'ai';
  const activeFrameWhich = selection.kind === 'frame' ? selection.which : undefined;
  const activeFrameVersions =
    activeFrameWhich === 'end' ? endTakes : activeFrameWhich === 'start' ? startTakes : [];
  const activeFrameId = activeFrameWhich === 'end' ? endFrame?.id : startFrame?.id;

  const renderFrameTile = (
    which: 'start' | 'end',
    label: string,
    frame: StoryboardFrame | undefined,
    approved: boolean,
    flagged: boolean,
  ) => {
    const pressed = selection.kind === 'frame' && selection.which === which;
    const src = resolveMediaPreviewSrc(projectId, frame?.mediaUrl);
    return (
      <button
        key={which}
        type="button"
        aria-pressed={pressed}
        onClick={() => onSelect({ kind: 'frame', which })}
        className="flex shrink-0 items-center gap-2 rounded border-2 border-transparent bg-card p-1.5 text-left aria-pressed:border-focus"
      >
        <div className={`h-12 w-16 shrink-0 overflow-hidden rounded ${src ? 'bg-black' : 'border border-dashed border-control'}`}>
          {src && <img src={src} alt="" className="size-full object-contain" />}
        </div>
        <div className="space-y-0.5 pr-1">
          <div className="font-medium text-text-primary">{label}</div>
          {frame && !approved && <div className="text-text-muted">Not approved</div>}
          {flagged && (
            <div className="inline-flex items-center gap-1 text-warning">
              <span aria-hidden className="size-1.5 rounded-full bg-warning" />
              Needs a look
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-2 text-xs">
      <div role="group" aria-label="Frames and takes" className="flex flex-wrap items-center gap-3">
        {showFrames && (
          <>
            {renderFrameTile('start', 'Start frame', startFrame, startApproved, startFlagged)}
            {endWanted ? (
              renderFrameTile('end', 'End frame', endFrame, endApproved, endFlagged)
            ) : (
              <Button size="sm" variant="ghost" onClick={onAddEndFrame}>
                Add end frame
              </Button>
            )}
            <div className="h-8 w-px shrink-0 bg-subtle" />
          </>
        )}
        <div className="flex min-w-16 flex-1 items-center gap-2 overflow-x-auto">
          {visibleTakes.map((take) => {
            const pressed = selection.kind === 'take' && selection.takeId === take.id;
            const flag = takeFlag(node, take);
            const flagged = flag === 'frame_changed' || flag === 'camera_changed';
            const inFilm = chosenTakeId === take.id;
            const poster = resolveMediaPreviewSrc(projectId, take.artifacts.mediaUrl);
            return (
              <button
                key={take.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => onSelect({ kind: 'take', takeId: take.id })}
                className="flex shrink-0 items-center gap-2 rounded border-2 border-transparent bg-card p-1.5 text-left aria-pressed:border-focus"
              >
                <div className="h-12 w-16 shrink-0 overflow-hidden rounded bg-black">
                  {poster && /\.(mp4|webm|mov)$/i.test(poster) ? (
                    <video src={poster} muted playsInline className="size-full object-contain" />
                  ) : poster ? (
                    <img src={poster} alt="" className="size-full object-contain" />
                  ) : null}
                </div>
                <div className="space-y-0.5 pr-1">
                  <div className="font-medium text-text-primary">{take.title}</div>
                  {inFilm && <div className="text-success">In the film</div>}
                  {flagged && (
                    <div className="inline-flex items-center gap-1 text-warning">
                      <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                      Needs a look
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        {archivedCount > 0 && (
          <Button size="sm" variant="ghost" onClick={onToggleArchived}>
            {showArchived ? `Hide archived (${archivedCount})` : `Archived (${archivedCount})`}
          </Button>
        )}
      </div>

      {showFrames && activeFrameWhich && activeFrameVersions.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-text-muted">Earlier versions</span>
          {activeFrameVersions.map((ver, i) => (
            <button
              key={ver.id}
              type="button"
              aria-label={`Version ${i + 1}`}
              aria-pressed={activeFrameId === ver.id}
              className="shrink-0 overflow-hidden rounded border-2 border-transparent aria-pressed:border-focus"
              onClick={() => onSelectFrameVersion(activeFrameWhich, ver.id)}
            >
              <img
                alt=""
                className="h-12 w-16 object-contain"
                src={resolveMediaPreviewSrc(projectId, ver.mediaUrl)}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
