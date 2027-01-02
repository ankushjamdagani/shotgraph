import type { ShotFlag } from '../shotFlag';

export type TakeState = 'no-frame' | 'first' | 'making' | 'failed' | 'pick' | 'code' | 'older' | 'done';

export interface TakeSituation {
  /** Every frame the shot wants is approved. */
  frameApproved: boolean;
  making: boolean;
  /** A take was paid for, or may have been, and is not here: making another could cost twice. */
  owed?: boolean;
  failed: boolean;
  /** The one on screen. */
  take?: { code: boolean; playable: boolean; archived: boolean; inFilm: boolean };
  flag?: ShotFlag;
}

export function takeState({ frameApproved, making, failed, take, flag }: TakeSituation): TakeState {
  if (making) return 'making';
  if (failed) return 'failed';
  if (take) {
    if (take.code) return 'code';
    if (flag?.kind === 'take_frame' || flag?.kind === 'take_camera') return 'older';
    return take.inFilm ? 'done' : 'pick';
  }
  return frameApproved ? 'first' : 'no-frame';
}

/** The one big button. `use` puts the take on screen in the film and goes on. */
export function mainButton(situation: TakeSituation): 'make' | 'use' | 'go' | 'frame' | 'open-code' | undefined {
  const { take, making, owed, failed, flag, frameApproved } = situation;
  if (making) return take ? 'go' : undefined;
  if (take?.playable && !take.archived) return take.inFilm && (!flag || flag.kind === 'rehearsal_outdated') ? 'go' : 'use';
  if (take?.code && !take.archived) return 'open-code';
  if (!frameApproved) return 'frame';
  // A failed first take has its own way to try again.
  return take || failed || owed ? undefined : 'make';
}

/** Whether another take can be made now. An older frame is settled first. */
export const canMake = ({ frameApproved, making, owed, flag }: Pick<TakeSituation, 'frameApproved' | 'making' | 'owed' | 'flag'>) =>
  frameApproved && !making && !owed && flag?.kind !== 'rehearsal_outdated' && flag?.kind !== 'frame_camera' && flag?.kind !== 'frame_plan';

/** "Take 2" inside a sentence is "take 2". A name somebody gave stays as it is. */
export const inSentence = (name: string) => name.replace(/^(Take|Code take)(?= \d+$)/, (word) => word.toLowerCase());
