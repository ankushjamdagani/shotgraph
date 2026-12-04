export const sampleAsset = (file: string) => `/experience-lab/${file}`;
export const sceneName = 'The last signal';
export const sceneHeading = 'INT. SIGNAL BOX — NIGHT';

export const panels = [
  { id: 'wide', title: 'Across the room', size: 'Wide', lens: '28 mm', time: 5.5,
    image: sampleAsset('frame-1.webp'), beat: 'Mara watches the red signal through the rain.', camera: 'Hold the distance between them.' },
  { id: 'mara', title: 'Mara at the window', size: 'Close-up', lens: '50 mm', time: 5.5,
    image: sampleAsset('frame-2.webp'), beat: 'She turns the ticket over in her hand.', camera: 'Stay with Mara after she speaks.' },
  { id: 'lever', title: 'Hand on the lever', size: 'Insert', lens: '85 mm', time: 4.5,
    image: sampleAsset('frame-3.webp'), beat: 'Eli reaches for the lever, then stops.', camera: 'Cut on the metal click.' },
  { id: 'eli', title: 'Eli hesitates', size: 'Close-up', lens: '50 mm', time: 7.5,
    image: sampleAsset('frame-4.webp'), beat: 'Eli looks up. Mara is still waiting.', camera: 'Leave room for the last question.' },
] as const;

export const lines = [
  { id: 'accusation', name: 'Mara', role: 0, text: 'You kept the last signal red.', start: 6.25, length: 2.7, panel: 1,
    direction: 'Keep it matter-of-fact. She wants him to answer.', files: ['mara-1.mp3', 'mara-1-alt.mp3'] },
  { id: 'answer', name: 'Eli', role: 1, text: 'There was no one left to stop.', start: 15.75, length: 3.0, panel: 3,
    direction: 'He is trying to sound certain.', files: ['eli-1.mp3', 'eli-2.mp3'] },
  { id: 'ticket', name: 'Mara', role: 0, text: 'Then why did you keep my ticket?', start: 20, length: 2.7, panel: 3,
    direction: 'The ticket matters more than the answer.', files: ['mara-2.mp3', 'mara-2-alt.mp3'] },
] as const;

export const cues = [
  { id: 'rain', title: 'Rain on the glass', role: 'Ambience', start: 0, duration: 7, file: 'rain.mp3', db: -5,
    note: 'Stay under the dialogue. The rain should feel close to the window.' },
  { id: 'lever', title: 'Signal lever', role: 'Foley', start: 11.2, duration: 1.8, file: 'lever.mp3', db: -2,
    note: 'Land the first click as Eli’s hand tightens.' },
  { id: 'train', title: 'Train beyond the box', role: 'Effect', start: 16.5, duration: 6, file: 'train.mp3', db: -9,
    note: 'Bring the train in under Eli’s answer, then let it pass.' },
] as const;

export const sec = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
export const describeDb = (value: number) => `${value > 0 ? '+' : ''}${value} dB`;

export function locateFrame(durations: number[], order: number[], time: number) {
  let end = 0;
  return order.find((index) => {
    end += durations[index];
    return time < end;
  }) ?? order.at(-1) ?? 0;
}

export function offsetOf(index: number, durations: number[], order: number[]) {
  const at = order.indexOf(index);
  return at < 0 ? 0 : order.slice(0, at).reduce((sum, entry) => sum + durations[entry], 0);
}
