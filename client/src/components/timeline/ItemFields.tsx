import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { itemStart, overruns, shotStart, type AssemblyItem } from './assemblyModel';
import type { AssemblyDocument } from './productionAssembly';

export const numberField = (
  label: string,
  value: number,
  change: (v: number) => void,
  min = 0,
  max = 100,
) => (
  <label className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
    {label}
    <Input
      type="number"
      className="h-7 w-full"
      value={value}
      min={min}
      max={max}
      step={label.includes('(s)') ? 0.1 : 1}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) change(Math.max(min, Math.min(max, v)));
      }}
    />
  </label>
);

/** Everything that can be set on one placed sound, title or overlay. */
export function ItemFields({ item, doc, time, total, fps, pastEnd = false, audioOptions, onReplaceAudio, onLaneVolume, onPatch, onRemove }: {
  item: AssemblyItem;
  doc: AssemblyDocument;
  time: number;
  total: number;
  fps: number;
  /** The film ends with its picture, so nothing may be placed past it. */
  pastEnd?: boolean;
  audioOptions?: { id: string; title: string; duration?: number }[];
  onReplaceAudio?: (layerId: string, replacementNodeId: string) => void;
  onLaneVolume: (lane: string, value: number) => void;
  onPatch: (patch: Partial<AssemblyItem>) => void;
  onRemove: () => void;
}) {
  const { shots, lanes, laneNames, laneKinds, laneVolumes } = doc;
  return (
    <div className="space-y-2">
      {overruns(shots, item) && (
        <p role="alert" className="text-xs text-danger">
          Extends beyond its attachment. Adjust its start or
          duration.
        </p>
      )}
      <div
        className="grid gap-2"
        style={{
          gridTemplateColumns:
            'repeat(auto-fit, minmax(110px, 1fr))',
        }}
      >
        {item.kind === 'audio' &&
          audioOptions &&
          audioOptions.length > 0 &&
          onReplaceAudio && (
            <label className="col-span-2 min-w-0 text-xs text-text-muted">
              Audio source / take
              <Select
                value={item.nodeId ?? ''}
                onValueChange={(value) => {
                  if (value && value !== item.nodeId) {
                    onReplaceAudio(item.id, value);
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Replace placed audio take"
                  className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                >
                  <SelectValue placeholder="Choose audio take" />
                </SelectTrigger>
                <SelectContent>
                  {audioOptions.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.title}
                      {typeof opt.duration === 'number'
                        ? ` (${opt.duration.toFixed(2)}s)`
                        : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          )}
        {item.kind === 'audio' &&
          numberField(
            'Lane volume (%)',
            laneVolumes[item.lane] ?? 100,
            (value) =>
              onLaneVolume(item.lane, value),
          )}
        <label className="col-span-2 min-w-0 text-xs text-text-muted">
          Attachment
          <Select
            value={item.shotId || 'cut'}
            onValueChange={(value) => {
              const absolute = itemStart(shots, item);
              onPatch({
                shotId: value === 'cut' ? undefined : value,
                start: Math.max(
                  0,
                  absolute - shotStart(shots, value),
                ),
              });
            }}
          >
            <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cut">Overall cut</SelectItem>
              {shots
                .filter((s) => !s.placeholder)
                .map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </label>
        <label className="min-w-0 text-xs text-text-muted">
          Lane
          <Select
            value={item.lane}
            onValueChange={(lane) => onPatch({ lane })}
          >
            <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {lanes
                .filter(
                  (l) =>
                    (laneKinds[l] ??
                      (l === 'Text'
                        ? 'text'
                        : l === 'Overlays'
                          ? 'overlay'
                          : 'audio')) === item.kind,
                )
                .map((l) => (
                  <SelectItem key={l} value={l}>
                    {laneNames[l] ?? l}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </label>
        {item.kind === 'audio' && <Button size="sm" variant="quiet"
          disabled={time < shotStart(shots, item.shotId) || (pastEnd && time + item.duration > total)}
          onClick={() => onPatch({ start: Math.max(0, time - shotStart(shots, item.shotId)) })}>
          Place at playhead
        </Button>}
        {numberField(
          'Start (s)',
          item.start,
          (start) => onPatch({ start }),
          0,
          total,
        )}
        {numberField(
          'Duration (s)',
          item.duration,
          (duration) => onPatch({ duration }),
          1 / fps,
          Math.max(
            1 / fps,
            item.sourceDuration === undefined
              ? 120
              : item.sourceDuration -
                  (item.sourceStart ?? 0),
          ),
        )}
        {item.text !== undefined && (
          <>
            <label className="col-span-2 min-w-0 text-xs text-text-muted">
              Text
              <Input
                className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                value={item.text}
                onChange={(e) =>
                  onPatch({
                    text: e.target.value,
                    name: e.target.value || 'Untitled text',
                  })
                }
              />
            </label>
            <label className="min-w-0 text-xs text-text-muted">
              Font
              <Select
                value={item.font}
                onValueChange={(font) => onPatch({ font })}
              >
                <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['sans-serif', 'serif', 'monospace'].map(
                    (font) => (
                      <SelectItem key={font} value={font}>
                        {font}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </label>
            <label className="min-w-0 text-xs text-text-muted">
              Alignment
              <Select
                value={item.align || 'center'}
                onValueChange={(align) =>
                  onPatch({
                    align: align as 'left' | 'center' | 'right',
                  })
                }
              >
                <SelectTrigger className="mt-1 h-7 w-full min-w-0 [&>span]:truncate">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['left', 'center', 'right'].map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {numberField(
              'Font size',
              item.size,
              (size) => onPatch({ size }),
              8,
              120,
            )}
            <label className="min-w-0 text-xs text-text-muted">
              Color
              <input
                aria-label="Text color"
                type="color"
                className="mt-1 block h-7 w-full"
                value={item.color}
                onChange={(e) =>
                  onPatch({ color: e.target.value })
                }
              />
            </label>
          </>
        )}
        {item.kind === 'text' ||
        item.kind === 'overlay' ||
        item.text !== undefined ||
        item.mediaType?.startsWith('image') ? (
          <>
            {numberField('Position X (%)', item.x, (x) =>
              onPatch({ x }),
            )}
            {numberField('Position Y (%)', item.y, (y) =>
              onPatch({ y }),
            )}
            {numberField(
              'Scale (%)',
              item.scale,
              (scale) => onPatch({ scale }),
              10,
              200,
            )}
            {numberField(
              'Opacity (%)',
              item.opacity,
              (opacity) => onPatch({ opacity }),
            )}
            <label className="min-w-0 text-xs text-text-muted">
              Blend mode
              <Select
                value={item.blendMode || 'normal'}
                onValueChange={(blendMode) =>
                  onPatch({
                    blendMode: blendMode as
                      | 'normal'
                      | 'screen'
                      | 'multiply'
                      | 'additive',
                  })
                }
              >
                <SelectTrigger
                  aria-label="Blend mode"
                  className="mt-1 h-7 w-full min-w-0 [&>span]:truncate"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    [
                      ['normal', 'Normal'],
                      ['screen', 'Screen'],
                      ['multiply', 'Multiply'],
                      ['additive', 'Additive (Linear Dodge)'],
                    ] as const
                  ).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </>
        ) : null}
        {item.kind !== 'text' && (
          <>
            {numberField(
              'Volume (%)',
              item.volume,
              (volume) => onPatch({ volume }),
            )}
            {numberField(
              'Fade in (s)',
              item.fadeIn ?? item.fade,
              (fadeIn) => onPatch({ fadeIn }),
              0,
              item.duration / 2,
            )}
            {numberField(
              'Fade out (s)',
              item.fadeOut ?? item.fade,
              (fadeOut) => onPatch({ fadeOut }),
              0,
              item.duration / 2,
            )}
            {item.kind === 'audio' && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={!!item.loop}
                  onChange={(event) => onPatch(event.target.checked ? { loop: true, sourceDuration: undefined } : { loop: undefined })} />
                Loop to fill the clip
              </label>
            )}
          </>
        )}
      </div>
      <Button
        variant="quiet"
        size="sm"
        onClick={onRemove}
      >
        Remove item
      </Button>
    </div>
  );
}
