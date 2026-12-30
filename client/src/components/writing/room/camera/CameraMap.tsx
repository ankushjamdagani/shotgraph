import { useMemo, useRef, useState } from 'react';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { samplePrevisObject } from '../../../../../../server/src/domain/previs/motion';
import type { PlacePlan } from '../../../../../../server/src/domain/placePlan';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';

export interface CameraPose { position: readonly [number, number, number]; target: readonly [number, number, number]; fov: number }
type Drag = { what: 'camera' | number; from: [number, number]; to: [number, number]; frame: ReturnType<typeof extent> };

function extent(points: ReadonlyArray<readonly [number, number]>) {
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { cx, cy, radius: Math.max(2, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.65) };
}

const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The shot from above, or from the side for how high the camera hangs. People and the camera can be dragged from above. */
export function CameraMap({ layout, set, pose, progress, aspect, side = false, whole: onWhole, selected, disabled, onSelect, onMoveCamera, onMoveObject }: {
  layout: PrevisLayout | undefined; /** The 3D set the camera stands in. */ set?: PlacePlan; pose: CameraPose; progress: number; aspect: number; side?: boolean; /** It takes all of the place it is in, instead of a strip of the panel. */ whole?: boolean; selected?: number; disabled: boolean;
  onSelect?: (index: number) => void; onMoveCamera: (dx: number, dz: number) => void; onMoveObject?: (index: number, dx: number, dz: number) => void;
}) {
  const [drag, setDrag] = useState<Drag>();
  const svg = useRef<SVGSVGElement>(null);
  const objects = useMemo(() => (layout?.objects ?? []).map((object, index) => ({
    object, index, at: samplePrevisObject(object, progress).position, person: isPerformer(object),
  })).filter(({ object }) => !['building', 'road', 'bridge'].includes(object.kind ?? '')), [layout, progress]);

  // From the side the floor runs along the line from the camera to what it looks at.
  const [x, y, z] = pose.position;
  const away = Math.hypot(pose.target[0] - x, pose.target[2] - z) || 1;
  const along = [(pose.target[0] - x) / away, (pose.target[2] - z) / away];
  const flat = (px: number, py: number, pz: number): [number, number] => side ? [(px - x) * along[0] + (pz - z) * along[1], -py] : [px, pz];
  const camera = flat(x, y, z), target = flat(...pose.target as [number, number, number]);
  const near = extent([camera, ...objects.map(({ at }) => flat(at.x, at.y, at.z)), ...(objects.length ? [] : [target]), ...(side ? [[0, 0] as const] : [])]);
  // A room is shown whole. In a large place the shot would become a dot.
  const whole = set && !side ? extent([set.area.min, set.area.max, camera]) : near;
  const { cx, cy, radius } = drag?.frame ?? (whole.radius <= near.radius * 3 ? whole : near);
  const unit = radius / 100;
  const shift = (what: Drag['what']): [number, number] => drag?.what === what ? [drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]] : [0, 0];
  const point = (event: React.PointerEvent): [number, number] => {
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [at.x, at.y];
  };
  const grab = (what: Drag['what'], label: string, at: readonly [number, number]) => disabled || side ? {} : {
    className: 'cursor-grab focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
    role: 'button', tabIndex: 0, 'aria-label': `${label}, ${at[0].toFixed(1)} metres across, ${at[1].toFixed(1)} metres deep. The arrow keys move it.`,
    onFocus: () => { if (typeof what === 'number') onSelect?.(what); },
    onKeyDown: (event: React.KeyboardEvent) => {
      const [dx, dz] = STEPS[event.key] ?? [];
      if (dx === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      const far = event.shiftKey ? 0.5 : 0.1;
      if (what === 'camera') onMoveCamera(dx * far, dz * far); else onMoveObject?.(what, dx * far, dz * far);
    },
    onPointerDown: (event: React.PointerEvent) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      const from = point(event);
      if (typeof what === 'number') onSelect?.(what);
      setDrag({ what, from, to: from, frame: { cx, cy, radius } });
    },
    onPointerMove: (event: React.PointerEvent) => { if (drag?.what === what) setDrag({ ...drag, to: point(event) }); },
    onPointerCancel: () => setDrag(undefined),
    onPointerUp: () => {
      const [dx, dz] = shift(what);
      setDrag(undefined);
      if (Math.hypot(dx, dz) < unit * 2) return;
      if (what === 'camera') onMoveCamera(dx, dz); else onMoveObject?.(what, dx, dz);
    },
  };
  const across = side ? pose.fov : (2 * Math.atan(Math.tan((pose.fov * Math.PI) / 360) * aspect) * 180) / Math.PI;
  const turn = (Math.atan2(target[1] - camera[1], target[0] - camera[0]) * 180) / Math.PI;
  const reach = radius * 1.1, half = (Math.min(across, 150) * Math.PI) / 360;
  const [mx, my] = shift('camera');
  return (
    <svg ref={svg} role={side ? 'img' : 'group'} aria-label={side ? `From the side. The camera is ${y.toFixed(1)} metres high.` : 'From above'}
      viewBox={`${cx - radius * 1.35} ${cy - radius} ${radius * 2.7} ${radius * 2}`} className={onWhole ? 'absolute inset-0 size-full touch-none bg-canvas' : 'h-56 w-full touch-none rounded-lg border border-subtle bg-canvas'}>
      {side && <line x1={cx - radius * 2} x2={cx + radius * 2} y1={0} y2={0} className="stroke-text-muted" strokeWidth={unit} />}
      {set && !side && <g className="pointer-events-none fill-text-primary/10 stroke-text-muted" strokeWidth={unit * 0.6}>
        <rect x={set.area.min[0]} y={set.area.min[1]} width={set.area.max[0] - set.area.min[0]} height={set.area.max[1] - set.area.min[1]} className="fill-none" />
        {set.objects.filter(({ solid }) => solid).map((thing) => <rect key={thing.id} x={-thing.size[0] / 2} y={-thing.size[2] / 2} width={thing.size[0]} height={thing.size[2]}
          transform={`translate(${thing.center[0]} ${thing.center[2]}) rotate(${-thing.turn})`} />)}
      </g>}
      <g transform={`translate(${camera[0] + mx} ${camera[1] + my}) rotate(${turn})`} {...grab('camera', 'Camera', camera)}>
        <path d={`M0 0L${reach * Math.cos(half)} ${-reach * Math.sin(half)}V${reach * Math.sin(half)}Z`} className="pointer-events-none fill-text-primary/15" />
        <rect x={-unit * 7} y={-unit * 5} width={unit * 11} height={unit * 10} rx={unit * 1.5} className="fill-text-primary" />
        <path d={`M${unit * 4} 0l${unit * 5} ${-unit * 5}v${unit * 10}z`} className="fill-text-primary" />
        <circle r={unit * 14} fill="transparent" />
      </g>
      {objects.map(({ object, index, at, person }) => {
        const [px, py] = flat(at.x, at.y, at.z), [dx, dy] = shift(index);
        return (
          <g key={object.id ?? index} transform={`translate(${px + dx} ${py + dy})`} {...grab(index, object.name, [px, py])}>
            {side ? <rect x={-unit * 4} width={unit * 8} y={-object.size[1] / 2} height={object.size[1]} rx={unit * 3} fill={object.color} opacity={person ? 1 : 0.5} />
              : <circle r={unit * (person ? 7 : 4)} fill={object.color} opacity={person ? 1 : 0.6} className={index === selected ? 'stroke-text-primary' : ''} strokeWidth={unit * 2} />}
            {person && <text x={unit * 10} y={side ? -object.size[1] / 2 : unit * 3} fontSize={unit * 9} className="pointer-events-none fill-text-primary">{object.name}</text>}
          </g>
        );
      })}
      {!side && <text x={camera[0] + mx + unit * 10} y={camera[1] + my + unit * 3} fontSize={unit * 9} className="pointer-events-none fill-text-primary">You</text>}
      {side && <text x={camera[0] - unit * 6} y={camera[1] - unit * 10} fontSize={unit * 9} className="fill-text-primary">{y.toFixed(1)} m</text>}
    </svg>
  );
}
