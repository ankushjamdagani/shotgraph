import type { CameraPath } from '../../../../../server/src/domain/previs/camera';

// Split at the worst original sample until both pose and optics are within tolerance.
// Use shot time, since a take may have irregularly spaced keys.
export function simplifyCameraPath(path: CameraPath, toleranceCm: number): CameraPath {
  const { keys } = path;
  if (keys.length <= 2 || !(toleranceCm > 0)) return path;
  const keep = new Set([0, keys.length - 1]);
  const pending = [[0, keys.length - 1]];
  while (pending.length) {
    const [start, end] = pending.pop()!;
    const a = keys[start], b = keys[end];
    let worst = toleranceCm, split = -1;
    for (let i = start + 1; i < end; i++) {
      const k = keys[i];
      const u = (k.at - a.at) / (b.at - a.at);
      const t = path.easing === 'linear' ? u : u * u * (3 - 2 * u);
      const delta = (x: number, y: number, z: number) => Math.abs(y - x - (z - x) * t);
      const distance = (field: 'position' | 'target') =>
        100 * Math.hypot(...k[field].map((v,j) => delta(a[field][j], v, b[field][j])));
      const error = Math.max(distance('position'), distance('target'),
        10 * delta(a.fov, k.fov, b.fov), 10 * delta(a.roll ?? 0, k.roll ?? 0, b.roll ?? 0),
        k.near !== keys[i-1].near || k.near !== keys[i+1].near ? Infinity : 0);
      if (error > worst) { worst = error; split = i; }
    }
    if (split < 0) continue;
    keep.add(split);
    pending.push([start,split], [split,end]);
  }
  return { ...path, keys: keys.filter((_,i) => keep.has(i)) };
}
