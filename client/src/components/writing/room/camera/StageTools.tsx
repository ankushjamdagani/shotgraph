import type { ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover';
import {
  ArrowDownToLine, ArrowUpFromLine, Box, Crosshair, Eye, Grid3X3,
  Move, PanelLeftOpen, RotateCw, Tag, Video,
} from 'lucide-react';
import { Button, IconButton } from '../../../ui/button';
import { usePhone } from '../../../ui/usePhone';
import { DragSigns } from './CameraCorner';
import type { PictureDragMode } from './useCameraEditor';
import type { StageHandleMode, StageViewPreset } from './stage/stageLogic';

export function StageTools({
  scene, sheetOpen, onSheetOpen,
  handleMode,
  names,
  thirds,
  swapped,
  hasSet,
  listOpen,
  onHandleMode,
  onViewFrom,
  onGoToSelected,
  onCameraWhereILook,
  onToggleNames,
  onToggleThirds,
  onOpenSet,
  onShowList,
  onSwap,
  dragMode,
  onDragMode,
}: {
  scene: ReactNode;
  sheetOpen: boolean;
  onSheetOpen: (open: boolean) => void;
  handleMode: StageHandleMode;
  names: boolean;
  thirds: boolean;
  swapped: boolean;
  hasSet: boolean;
  listOpen: boolean;
  onHandleMode: (mode: StageHandleMode) => void;
  onViewFrom: (preset: StageViewPreset) => void;
  onGoToSelected: () => void;
  onCameraWhereILook: () => void;
  onToggleNames: () => void;
  onToggleThirds: () => void;
  onOpenSet: () => void;
  onShowList: () => void;
  onSwap: () => void;
  dragMode: PictureDragMode;
  onDragMode: (mode: PictureDragMode) => void;
}) {
  const phone = usePhone();

  if (phone) {
    return (
      <div className="flex w-full items-center justify-between gap-2">
        <Button size="sm" variant="secondary" className="min-h-11" onClick={() => {
          if (swapped) onViewFrom('above');
          onSwap();
        }}>
          {swapped ? 'The set' : 'Camera'}
        </Button>
        <Popover open={sheetOpen} onOpenChange={onSheetOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="secondary" className="min-h-11">In the scene</Button>
          </PopoverTrigger>
          <PopoverContent sheet aria-label="In the scene" className="h-[65dvh] p-3 [&_button]:min-h-11">
            {scene}
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  if (swapped) {
    return (
      <div role="toolbar" aria-label="Tools of the picture" className="mx-auto flex items-center divide-x divide-subtle rounded-lg border border-subtle bg-surface p-0.5">
        <div className="px-1"><DragSigns value={dragMode} onChange={onDragMode} /></div>
        <div className="px-1">
          <IconButton size="icon-sm" variant="quiet" label="Thirds in the picture" title="Thirds in the picture" aria-pressed={thirds} onClick={onToggleThirds} className="aria-pressed:bg-text-primary aria-pressed:text-app"><Grid3X3 /></IconButton>
        </div>
        <div className="px-1"><Button size="sm" variant="quiet" title="Back to the set (C)" onClick={onSwap}>Back to the set</Button></div>
      </div>
    );
  }

  return (
    <div className="flex w-full items-center gap-2">
      {!listOpen && (
        <IconButton
          size="icon-sm"
          variant="secondary"
          label="Show what is in the scene"
          title="Show what is in the scene"
          onClick={onShowList}
          className="bg-surface border border-subtle"
        >
          <PanelLeftOpen />
        </IconButton>
      )}
      <div
        role="toolbar"
        aria-label="Tools of the set"
        className="mx-auto flex items-center divide-x divide-subtle rounded-lg border border-subtle bg-surface p-0.5"
      >
        <div className="flex items-center gap-0.5 px-1">
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Move"
            title="Move (W)"
            aria-pressed={handleMode === 'move'}
            onClick={() => onHandleMode('move')}
            className="aria-pressed:bg-text-primary aria-pressed:text-app"
          >
            <Move />
          </IconButton>
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Turn"
            title="Turn (E)"
            aria-pressed={handleMode === 'turn'}
            onClick={() => onHandleMode('turn')}
            className="aria-pressed:bg-text-primary aria-pressed:text-app"
          >
            <RotateCw />
          </IconButton>
        </div>

        <div className="flex items-center gap-0.5 px-1">
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="From the corner"
            title="From the corner (1)"
            onClick={() => onViewFrom('corner')}
          >
            <Box />
          </IconButton>
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="From above"
            title="From above (2)"
            onClick={() => onViewFrom('above')}
          >
            <ArrowDownToLine />
          </IconButton>
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="From the side"
            title="From the side (3)"
            onClick={() => onViewFrom('side')}
          >
            <ArrowUpFromLine />
          </IconButton>
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Go to selected"
            title="Go to selected (F)"
            onClick={onGoToSelected}
          >
            <Crosshair />
          </IconButton>
        </div>

        <div className="flex items-center gap-0.5 px-1">
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Put the camera where I look from"
            title="Put the camera where I look from"
            onClick={onCameraWhereILook}
          >
            <Video />
          </IconButton>
        </div>

        <div className="flex items-center gap-0.5 px-1">
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Names"
            title="Names"
            aria-pressed={names}
            onClick={onToggleNames}
            className="aria-pressed:bg-text-primary aria-pressed:text-app"
          >
            <Tag />
          </IconButton>
          <IconButton
            size="icon-sm"
            variant="quiet"
            label="Thirds in the picture"
            title="Thirds in the picture"
            aria-pressed={thirds}
            onClick={onToggleThirds}
            className="aria-pressed:bg-text-primary aria-pressed:text-app"
          >
            <Grid3X3 />
          </IconButton>
        </div>

        {hasSet && (
          <div className="flex items-center gap-0.5 px-1">
            <IconButton
              size="icon-sm"
              variant="quiet"
              label="Open the 3D set"
              title="Open the 3D set"
              onClick={onOpenSet}
            >
              <Eye />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  );
}
