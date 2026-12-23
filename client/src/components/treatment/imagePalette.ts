/** Pick up to three clearly different colours from RGBA pixel data, strongest first. */
export function paletteFromPixels(data: ArrayLike<number>): string[] {
  const buckets = new Map<string, { count: number; sum: [number, number, number] }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = `${(r >> 5) << 5},${(g >> 5) << 5},${(b >> 5) << 5}`;
    let entry = buckets.get(key);
    if (!entry) {
      entry = { count: 0, sum: [0, 0, 0] };
      buckets.set(key, entry);
    }
    entry.count += 1;
    entry.sum[0] += r;
    entry.sum[1] += g;
    entry.sum[2] += b;
  }

  const ranked = [...buckets.values()]
    .map((entry) => {
      const avg: [number, number, number] = [
        Math.round(entry.sum[0] / entry.count),
        Math.round(entry.sum[1] / entry.count),
        Math.round(entry.sum[2] / entry.count),
      ];
      const sat = Math.max(...avg) - Math.min(...avg);
      return { avg, weight: Math.sqrt(entry.count) * (12 + sat) };
    })
    .sort((a, b) => b.weight - a.weight);

  const chosen: [number, number, number][] = [];
  for (const candidate of ranked) {
    if (chosen.length >= 3) break;
    const distinct = chosen.every(
      (existing) =>
        Math.hypot(
          existing[0] - candidate.avg[0],
          existing[1] - candidate.avg[1],
          existing[2] - candidate.avg[2],
        ) > 90,
    );
    if (distinct) chosen.push(candidate.avg);
  }

  return chosen.map(
    (rgb) => '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join(''),
  );
}

/** The main colours of a picture the page can load. */
export async function sampleImagePalette(src: string): Promise<string[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 27;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, 48, 27);
  const { data } = ctx.getImageData(0, 0, 48, 27);
  return paletteFromPixels(data);
}
