import type { AiModelOption } from './useAiAction';

/** What one run costs, in words. */
export const modelCost = (model?: AiModelOption) => model?.cost ?? (model?.location === 'local' ? 'No charge, it runs on your own server' : 'Cost not known');

/** "Default CLI Image Agent · ChatGPT (Codex CLI)" is ChatGPT to whoever presses the button. */
export function shortModel(label = '') {
  const [model, maker] = label.split(' · ');
  return maker && /^default\b/i.test(model) ? maker.replace(/ \([^)]*\)$/, '') : model;
}
