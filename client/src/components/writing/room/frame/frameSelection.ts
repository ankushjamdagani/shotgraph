import type { StoryboardFrame } from '../../../../../../server/src/domain/storyboard';

export type Selection = { which: 'start' | 'end'; newAt?: number; pinned?: string };

export function selectedFrame(selection: Selection, list: StoryboardFrame[], working?: StoryboardFrame) {
  if (selection.newAt === list.length) return undefined;
  return list.find(frame => frame.id === selection.pinned) ?? working;
}

export function frameWords(frame: StoryboardFrame, list: StoryboardFrame[]) {
  const change = frame.changedFrom;
  if (change) {
    const index = list.findIndex(item => item.id === change.frameId);
    const words = [...change.notes.map(note => note.text), change.direction].filter(Boolean).join('. ');
    return `Changed from ${frame.which === 'end' ? 'end' : 'frame'} ${index + 1}: ${words}`;
  }
  return frame.source === 'imported' ? 'Imported' : frame.refinement?.direction || 'From the camera';
}

export function markedSize(width: number, height: number) {
  const scale = Math.min(1, 1600 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
