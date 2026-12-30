import type { AiModelOption } from './useAiAction';

/** What one run costs, in words. */
export const modelCost = (model?: AiModelOption) => model?.cost ?? (model?.location === 'local' ? 'No charge, it runs on your own server' : 'Cost not known');
