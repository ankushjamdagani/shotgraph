import type { VoiceSettings } from '../domain/voice.js';
import { GEMINI_TTS_DEFAULT_MODEL } from './geminiVoiceProvider.js';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  providerId: 'gemini',
  modelId: GEMINI_TTS_DEFAULT_MODEL,
  voiceId: 'Kore',
  language: 'en-US',
  deliveryPreset: 'neutral',
  directionText: '',
};
