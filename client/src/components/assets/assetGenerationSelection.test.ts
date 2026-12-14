import { describe, expect, it } from 'vitest';
import { assetGenerationSelection } from './assetGenerationSelection';

describe('asset image provider selection', () => {
  it('sends explicit resets when selecting the CLI default after using a workflow', () => {
    expect(assetGenerationSelection('chatgpt', '', 'previous-workflow')).toEqual({
      providerId: 'chatgpt',
      modelId: null,
      comfyWorkflowId: null,
    });
  });

  it('keeps the chosen ComfyUI workflow with its provider', () => {
    expect(assetGenerationSelection('comfyui', '', 'image-workflow')).toEqual({
      providerId: 'comfyui',
      modelId: null,
      comfyWorkflowId: 'image-workflow',
    });
  });
});
