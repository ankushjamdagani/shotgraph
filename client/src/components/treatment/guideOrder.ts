import type { TreatmentImage } from '../../../../server/src/domain/treatment';

/** Guide images in the order they were chosen (earliest `guideAt` first). */
export function guideOrder(images: readonly TreatmentImage[]): TreatmentImage[] {
  return images
    .filter((image) => Boolean(image.guideAt))
    .sort((a, b) => (a.guideAt ?? '').localeCompare(b.guideAt ?? ''));
}

export function guideName(
  images: readonly TreatmentImage[],
  imageId: string,
): 'Main guide' | 'Second guide' | undefined {
  const index = guideOrder(images).findIndex((image) => image.id === imageId);
  if (index === 0) return 'Main guide';
  if (index === 1) return 'Second guide';
  return undefined;
}
