import { useState, type CSSProperties } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Columns2, Eye, Hand, Maximize,
  Maximize2, Minimize2, MoreHorizontal, Orbit,
} from 'lucide-react';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import type { AiActionState } from '../../../ai/useAiAction';
import { Button, IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../../ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '../../../ui/dropdown-menu';
import { usePhone } from '../../../ui/usePhone';
import type { PictureDragMode } from './useCameraEditor';

const OVER_PICTURE = { '--bg-surface': 'rgb(9 8 7 / .86)', '--border-subtle': 'transparent' } as CSSProperties;

/** What a drag on the camera's picture does. */
export function DragSigns({ value, onChange }: { value: PictureDragMode; onChange: (mode: PictureDragMode) => void }) {
  return (
    <div role="group" aria-label="Dragging the picture" className="flex items-center gap-0.5">
      {([['around', 'Drag goes around', Orbit], ['look', 'Drag looks around', Eye], ['slide', 'Drag slides', Hand]] as const).map(([id, label, Sign]) => (
        <IconButton key={id} size="icon-sm" variant="quiet" label={label} title={label} aria-pressed={value === id} onClick={() => onChange(id)} className="aria-pressed:bg-text-primary aria-pressed:text-app">
          <Sign />
        </IconButton>
      ))}
    </div>
  );
}

export function CameraCorner({
  smallHostRef,
  swapped,
  viewAspect,
  dragMode,
  onDragMode,
  cameraNumber,
  index,
  count,
  approvedHere,
  approved,
  isCurrent,
  hasSet,
  hasCompare,
  pending,
  making,
  lightDirty,
  withoutSet,
  panel,
  framingModel,
  framingBlocked,
  onStepCamera,
  onSwap,
  onCompare,
  onFull,
  onOpenSet,
  onTryAnother,
  onRetakePictures,
  onUndo,
  onFromPlan,
  onApplySketchFraming,
  onNoCamera,
  onUnapprove,
  onDeleteCamera,
}: {
  smallHostRef: (el: HTMLDivElement | null) => void;
  swapped: boolean;
  viewAspect: number;
  dragMode: PictureDragMode;
  onDragMode: (mode: PictureDragMode) => void;
  cameraNumber: number;
  index: number;
  count: number;
  approvedHere?: ShotCamera;
  /** The camera in use is the approved one. */
  approved: boolean;
  isCurrent: boolean;
  hasSet: boolean;
  hasCompare: boolean;
  pending: boolean;
  making?: string;
  lightDirty: boolean;
  withoutSet: boolean;
  panel: ShotPlan;
  framingModel: AiActionState;
  framingBlocked?: string;
  onStepCamera: (by: -1 | 1) => void;
  onSwap: () => void;
  onCompare: () => void;
  onFull: () => void;
  onOpenSet: () => void;
  onTryAnother: () => void;
  onRetakePictures: () => void;
  onUndo?: () => void;
  onFromPlan: () => void;
  onApplySketchFraming: () => void;
  onNoCamera?: () => void;
  onUnapprove: () => void;
  onDeleteCamera: () => void;
}) {
  const phone = usePhone();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const statusText = approved ? (isCurrent ? ', approved' : ', approve it again')
    : approvedHere ? `. Camera ${approvedHere.number} is approved` : '';
  const caption = `Camera ${cameraNumber}${count > 1 ? ` of ${count}` : ''}${statusText}`;

  return (
    <div className="space-y-1">
      {!phone && (
        <div
          className="group/corner relative mx-auto overflow-hidden rounded-lg bg-black"
          // An upright picture would push the settings off the screen.
          style={{ aspectRatio: viewAspect, width: `min(100%, ${(36 * viewAspect).toFixed(2)}dvh)` }}
        >
          <div ref={smallHostRef} className="size-full" />
          {!swapped && (
            <div style={OVER_PICTURE} className="on-cover absolute right-2 top-2 z-10 rounded-lg bg-surface p-0.5 text-text-primary opacity-0 transition-opacity group-hover/corner:opacity-100 group-focus-within/corner:opacity-100">
              <DragSigns value={dragMode} onChange={onDragMode} />
            </div>
          )}
        </div>
      )}

      {making && <p role="status" className="text-xs text-text-secondary">{making}</p>}
      <div className="flex items-center gap-1 text-xs text-text-secondary">
        <span className="mr-auto truncate font-medium text-text-primary">{caption}</span>
        {count > 1 && (
          <>
            <IconButton
              size="icon-sm"
              variant="quiet"
              label="Previous camera"
              disabled={pending || index <= 0}
              onClick={() => onStepCamera(-1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              size="icon-sm"
              variant="quiet"
              label="Next camera"
              disabled={pending || index >= count - 1}
              onClick={() => onStepCamera(1)}
            >
              <ChevronRight />
            </IconButton>
          </>
        )}
        {!phone && (
          <IconButton
            size="icon-sm"
            variant="quiet"
            label={swapped ? 'Back to the set' : 'Enlarge the picture'}
            title={swapped ? 'Back to the set (C)' : 'Enlarge the picture (C)'}
            aria-pressed={swapped}
            onClick={onSwap}
          >
            {swapped ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        )}
        <IconButton
          size="icon-sm"
          variant="quiet"
          label="Compare"
          title="Compare"
          disabled={!hasCompare}
          onClick={onCompare}
        >
          <Columns2 />
        </IconButton>
        <IconButton
          size="icon-sm"
          variant="quiet"
          label="Full screen"
          title="Full screen"
          onClick={onFull}
        >
          <Maximize />
        </IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton size="icon-sm" variant="quiet" label="More for this camera">
              <MoreHorizontal />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {hasSet && <DropdownMenuItem onSelect={onOpenSet}>Open the 3D set</DropdownMenuItem>}
            <DropdownMenuItem disabled={pending} onSelect={onTryAnother}>Try another camera</DropdownMenuItem>
            {isCurrent && (
              <DropdownMenuItem disabled={pending || lightDirty || withoutSet} onSelect={onRetakePictures}>
                Take its pictures again
              </DropdownMenuItem>
            )}
            {onUndo && <DropdownMenuItem disabled={pending} onSelect={onUndo}>Undo</DropdownMenuItem>}
            <DropdownMenuItem disabled={pending || Boolean(making)} onSelect={onFromPlan}>
              Start again from the plan
            </DropdownMenuItem>
            {panel.frame && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={pending || Boolean(making) || Boolean(framingBlocked) || !framingModel.ready}
                  onSelect={onApplySketchFraming}
                  className="justify-between gap-2"
                >
                  <span>Start from the sketch</span>
                  {framingModel.model?.cost && (
                    <span className="font-mono text-xs text-text-muted">{framingModel.model.cost}</span>
                  )}
                </DropdownMenuItem>
                {(framingBlocked || framingModel.unavailableReason) && (
                  <p className="px-2 py-1 text-xs text-text-secondary">
                    {framingBlocked ?? framingModel.unavailableReason}
                  </p>
                )}
                {framingModel.options.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>Choose model for Start from the sketch</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-[60vh] w-64 overflow-y-auto">
                      {framingModel.options.map((option) => (
                        <DropdownMenuItem
                          key={option.id}
                          disabled={!option.available || framingModel.choosing}
                          onSelect={() => void framingModel.choose(option.id)}
                          className="justify-between gap-2"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <Check aria-hidden className={cn('size-3.5 shrink-0', option.id === framingModel.model?.id ? 'opacity-100' : 'opacity-0')} />
                            <span className="truncate">{option.label}</span>
                          </span>
                          <span className="shrink-0 font-mono text-xs text-text-muted">
                            {option.cost ?? (option.location === 'local' ? 'Local' : 'Hosted')}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
              </>
            )}
            {!approvedHere && onNoCamera && (
              <DropdownMenuItem disabled={pending} onSelect={onNoCamera}>
                This shot needs no camera
              </DropdownMenuItem>
            )}
            {approvedHere && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={pending} onSelect={onUnapprove}>
                  Take back approval
                </DropdownMenuItem>
              </>
            )}
            {count > 1 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={pending} onSelect={() => setConfirmDelete(true)} className="text-danger">
                  Delete this camera
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete Camera {cameraNumber}?</DialogTitle>
          <DialogDescription>
            This removes Camera {cameraNumber} from this shot. You can undo it right after.
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDelete(false);
                onDeleteCamera();
              }}
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
