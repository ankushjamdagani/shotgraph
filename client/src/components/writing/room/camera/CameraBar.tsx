import {
  ChevronLeft, ChevronRight, Circle, Diamond, Pause, Play,
  Plus, SkipBack, Spline, Trash2,
} from 'lucide-react';
import { Button, IconButton } from '../../../ui/button';

export function CameraBar({
  playing,
  sec,
  duration,
  disabled,
  marks,
  onMark,
  isCameraSelected,
  isPersonSelected,
  drawingPath,
  onPlay,
  onSeek,
  onStepMark,
  onAddMark,
  onRemoveMark,
  onToggleDrawPath,
  onRecord,
}: {
  playing: boolean;
  sec: number;
  duration: number;
  disabled?: boolean;
  marks: readonly number[];
  onMark: boolean;
  isCameraSelected: boolean;
  isPersonSelected: boolean;
  drawingPath: boolean;
  onPlay: () => void;
  onSeek: (sec: number) => void;
  onStepMark: (dir: -1 | 1) => void;
  onAddMark: () => void;
  onRemoveMark: () => void;
  onToggleDrawPath: () => void;
  onRecord: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <IconButton
        size="icon-sm"
        variant="quiet"
        label="To the start"
        title="To the start (Home)"
        disabled={disabled}
        onClick={() => onSeek(0)}
      >
        <SkipBack />
      </IconButton>
      <IconButton
        size="icon-sm"
        variant="quiet"
        label="Mark before"
        disabled={disabled || marks.length === 0}
        onClick={() => onStepMark(-1)}
      >
        <ChevronLeft />
      </IconButton>
      <IconButton
        size="icon-sm"
        variant="quiet"
        label={playing ? 'Pause' : 'Play shot'}
        title={playing ? 'Pause (Space)' : 'Play shot (Space)'}
        disabled={disabled}
        onClick={onPlay}
      >
        {playing ? <Pause /> : <Play />}
      </IconButton>
      <IconButton
        size="icon-sm"
        variant="quiet"
        label="Next mark"
        disabled={disabled || marks.length === 0}
        onClick={() => onStepMark(1)}
      >
        <ChevronRight />
      </IconButton>

      <span className="min-w-20 font-mono tabular-nums text-text-secondary">
        <span className="text-text-primary">{sec.toFixed(1)}</span> / {duration.toFixed(1)}s
      </span>

      <span className="relative flex min-w-24 flex-1 items-center">
        {marks.map((at, i) => (
          <span
            key={`${at}-${i}`}
            aria-hidden
            className="pointer-events-none absolute -top-1.5 size-1.5 -translate-x-1/2 rotate-45 bg-text-primary"
            style={{ left: `calc(8px + ${at} * (100% - 16px))` }}
          />
        ))}
        <input
          type="range"
          aria-label="Time"
          min={0}
          max={duration}
          step="0.01"
          value={Math.min(sec, duration)}
          disabled={disabled}
          aria-valuetext={`${sec.toFixed(1)} seconds`}
          onChange={(event) => onSeek(event.target.valueAsNumber)}
          className="w-full accent-text-primary"
        />
      </span>

      {(isCameraSelected || isPersonSelected) && (
        onMark ? (
          <Button
            size="sm"
            variant="quiet"
            disabled={disabled || (isPersonSelected && marks.length < 2)}
            onClick={onRemoveMark}
          >
            <Trash2 aria-hidden className="size-3.5" />
            Remove mark
          </Button>
        ) : (
          <Button size="sm" variant="quiet" disabled={disabled} onClick={onAddMark}>
            {isPersonSelected ? <Plus aria-hidden className="size-3.5" /> : <Diamond aria-hidden className="size-3.5" />}
            {isPersonSelected ? 'Add a step' : 'Add mark'}
          </Button>
        )
      )}

      {isCameraSelected && (
        <>
          <Button
            size="sm"
            variant={drawingPath ? 'primary' : 'quiet'}
            disabled={disabled}
            onClick={onToggleDrawPath}
          >
            <Spline aria-hidden className="size-3.5" />
            Draw
          </Button>
          <Button size="sm" variant="quiet" disabled={disabled} onClick={onRecord}>
            <Circle aria-hidden className="size-3 fill-danger-solid text-danger-solid" />
            Record
          </Button>
        </>
      )}
    </div>
  );
}
