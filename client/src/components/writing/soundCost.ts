import { resolveDialogueLineVoiceSettings, type DialogueBeatLike, type VoiceSettings } from '../../../../server/src/domain/voiceContracts';
import type { VoiceCast } from '../../services/voiceTakes';
import { parseVoiceModelId, type AiActionState } from '../ai/useAiAction';

/** What one press of a generating button runs on, said beside that button. */
export interface SoundCost {
  text: string;
  /** It may be billed, or nobody here can tell. */
  warns: boolean;
  /** Why it cannot run now. */
  unavailable?: string;
  /** It runs on the chosen voice model, so choosing another one changes it. */
  follows: boolean;
}

/** Rough sounds are drawn by this computer. */
export const ROUGH_SOUND_COST: SoundCost = { text: 'Local, free · Rough sound maker', warns: false, follows: false };

const UNSET: VoiceSettings = { providerId: '', modelId: '', voiceId: '', language: 'en-US', deliveryPreset: 'neutral', directionText: '' };

type VoicedLine = Pick<DialogueBeatLike, 'speakerId' | 'delivery' | 'voice'>;

/** The engine of this very line, settled as the server does: the line's own settings, the character's voice, the chosen model. */
export function voiceEngine(beat: VoicedLine, assets: VoiceCast | undefined, action: Pick<AiActionState, 'model'>) {
  const { providerId, modelId } = resolveDialogueLineVoiceSettings({ ...UNSET, ...parseVoiceModelId(action.model?.id) }, beat, assets);
  return `voice:${providerId}/${modelId}`;
}

export function voiceCost(
  beat: VoicedLine,
  assets: VoiceCast | undefined,
  action: Pick<AiActionState, 'model' | 'options' | 'loading' | 'unavailableReason'>,
): SoundCost {
  const follows = !resolveDialogueLineVoiceSettings(UNSET, beat, assets).providerId;
  if (action.loading) return { text: 'Checking the voice model…', warns: false, unavailable: 'Checking the voice model…', follows: false };
  if (follows && action.unavailableReason) {
    return { text: action.unavailableReason, warns: true, unavailable: action.unavailableReason, follows };
  }
  const engine = voiceEngine(beat, assets, action);
  const option = action.options.find((entry) => entry.id === engine);
  if (!option) {
    const { providerId, modelId } = parseVoiceModelId(engine) ?? UNSET;
    return { text: `May cost · ${modelId} · ${providerId}`, warns: true, follows };
  }
  if (!option.available) {
    const reason = option.reason ?? `${option.label} is unavailable`;
    return { text: reason, warns: true, unavailable: reason, follows };
  }
  const local = option.location === 'local';
  // The label ends with the provider, which would take a second line beside every button.
  return { text: `${local ? 'Local, free' : 'Hosted, may cost'} · ${option.label.split(' · ')[0]}`, warns: !local, follows };
}
