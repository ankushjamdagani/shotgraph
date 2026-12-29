import { CAMERAS_CHANGE_PLACE, type CamerasLeftBehind } from '../../../server/src/domain/cameraMoves';
import { ApiError, decisionRequired } from './api';

/** The user left the shots where they are. The editor puts the old place back in its draft. */
export class CamerasStay extends Error {
  constructor(readonly left: CamerasLeftBehind[]) { super('The shots stay where they are.'); }
}

type Ask = (left: CamerasLeftBehind[]) => Promise<boolean>;
let ask: Ask | undefined;
/** The dialog that asks, mounted once for the whole app. */
export function onCameraMoveQuestion(next: Ask): () => void {
  ask = next;
  return () => { if (ask === next) ask = undefined; };
}

/** Sends a save that may move shots. Asks first when cameras would stay behind, and then sends it again. */
export async function withCameraMoves<T>(send: (moveCameras: boolean) => Promise<T>): Promise<T> {
  try {
    return await send(false);
  } catch (error) {
    const left = decisionRequired<CamerasLeftBehind>(error);
    if (!left || !ask || (error as ApiError & { body: { code?: string } }).body.code !== CAMERAS_CHANGE_PLACE) throw error;
    if (!(await ask(left))) throw new CamerasStay(left);
    return send(true);
  }
}

export const listWords = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** One sentence for each place that is left. With several shots or Previs, each is named in a list instead. */
export function cameraMoveWords(left: CamerasLeftBehind[]): { title: string; text: string; shots: string[] } {
  const numbers = left.flatMap(({ cameras }) => cameras);
  const one = numbers.length === 1;
  const from = listWords([...new Set(left.map((item) => item.from))]), to = listWords([...new Set(left.map((item) => item.to))]);
  const single = left.length === 1;
  const which = single ? `${one ? 'Camera' : 'Cameras'} ${listWords(numbers.map(String))}` : 'These cameras';
  const many = !single || !one;
  const severalPrevis = new Set(left.map((item) => item.previs)).size > 1;
  return {
    title: `Move ${new Set(left.map((item) => item.planId)).size === 1 ? 'the shot' : 'the shots'} to ${to}?`,
    text: `${which} ${many ? 'were' : 'was'} made for ${from}. ${many ? 'They stay' : 'It stays'} in the list, but cannot be used in ${to}.`,
    shots: single ? [] : left.map((item) =>
      `${item.shot}${severalPrevis ? `, ${item.previs}` : ''}: camera${item.cameras.length > 1 ? 's' : ''} ${listWords(item.cameras.map(String))}`),
  };
}
