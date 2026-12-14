export function assetGenerationSelection(providerId: string, modelId: string, comfyWorkflowId: string) {
  return {
    providerId,
    modelId: modelId || null,
    comfyWorkflowId: providerId === 'comfyui' ? comfyWorkflowId || null : null,
  };
}
