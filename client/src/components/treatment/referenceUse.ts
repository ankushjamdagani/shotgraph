import { MAX_STYLE_REFERENCES } from '../../../../server/src/domain/treatment';

/** What an image's place in the list means for the shots. */
export function referenceUse(index: number): { label: string; detail: string } {
  if (index === 0) return { label: 'First', detail: 'Sent first to assets, keyframes and video' };
  if (index < MAX_STYLE_REFERENCES) return { label: 'If room', detail: 'Sent when the model has room for it' };
  return { label: 'Not sent', detail: `Only the first ${MAX_STYLE_REFERENCES} images can be sent. Move it earlier to use it.` };
}
