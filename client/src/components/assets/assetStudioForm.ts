import type { AssetAngle, AssetCategory, AssetVariant, ProjectAsset } from '../../types';

export interface AssetStudioFormState {
  name: string;
  category: AssetCategory;
  coreDescription: string;
  negativeGuards: string;
  varLabel: string;
  varAngle: AssetAngle;
  varDelta: string;
  additionalPrompt: string;
  providerId: string;
  modelId: string;
  comfyWorkflowId: string;
  comfyReferenceVariantId: string;
  aspectRatio: string;
}

export function defaultAssetFraming(category: AssetCategory): {
  angle: AssetAngle;
  aspectRatio: string;
} {
  if (category === 'environment') {
    return { angle: 'wide_plate', aspectRatio: '16:9' };
  }
  if (category === 'product' || category === 'prop') {
    return { angle: 'portrait', aspectRatio: '1:1' };
  }
  return { angle: 'portrait', aspectRatio: '3:4' };
}

export function buildAssetStudioBaseline(
  asset: ProjectAsset,
  variant?: AssetVariant,
): AssetStudioFormState {
  const framing = defaultAssetFraming(asset.category);
  const providerId = variant?.generation.providerId ?? 'gemini';
  return {
    name: asset.name.trim(),
    category: asset.category,
    coreDescription: asset.coreDescription ?? '',
    negativeGuards: asset.negativeGuards ?? '',
    varLabel: (variant?.label ?? 'Default').trim() || 'Default',
    varAngle: variant?.angle ?? framing.angle,
    varDelta: variant?.promptDelta ?? '',
    additionalPrompt: variant?.generation.additionalPrompt ?? '',
    providerId,
    modelId: variant?.generation.modelId ?? '',
    comfyWorkflowId: providerId === 'comfyui' ? (variant?.generation.comfyWorkflowId ?? '') : '',
    comfyReferenceVariantId:
      providerId === 'comfyui' ? (variant?.generation.referenceVariantId ?? '') : '',
    aspectRatio: variant?.generation.aspectRatio ?? framing.aspectRatio,
  };
}

export function normalizeAssetStudioForm(
  form: AssetStudioFormState,
  baseline: AssetStudioFormState,
): AssetStudioFormState {
  const providerId = form.providerId || 'gemini';
  return {
    name: form.name.trim() || baseline.name,
    category: form.category,
    coreDescription: form.coreDescription,
    negativeGuards: form.negativeGuards,
    varLabel: form.varLabel.trim() || baseline.varLabel,
    varAngle: form.varAngle,
    varDelta: form.varDelta,
    additionalPrompt: form.additionalPrompt,
    providerId,
    modelId: form.modelId ?? '',
    comfyWorkflowId: providerId === 'comfyui' ? (form.comfyWorkflowId ?? '') : '',
    comfyReferenceVariantId:
      providerId === 'comfyui' ? (form.comfyReferenceVariantId ?? '') : '',
    aspectRatio: form.aspectRatio,
  };
}

export function isAssetStudioFormDirty(
  form: AssetStudioFormState,
  baseline: AssetStudioFormState,
): boolean {
  const normalizedForm = normalizeAssetStudioForm(form, baseline);
  const normalizedBaseline = normalizeAssetStudioForm(baseline, baseline);
  return (
    normalizedForm.name !== normalizedBaseline.name ||
    normalizedForm.category !== normalizedBaseline.category ||
    normalizedForm.coreDescription !== normalizedBaseline.coreDescription ||
    normalizedForm.negativeGuards !== normalizedBaseline.negativeGuards ||
    normalizedForm.varLabel !== normalizedBaseline.varLabel ||
    normalizedForm.varAngle !== normalizedBaseline.varAngle ||
    normalizedForm.varDelta !== normalizedBaseline.varDelta ||
    normalizedForm.additionalPrompt !== normalizedBaseline.additionalPrompt ||
    normalizedForm.providerId !== normalizedBaseline.providerId ||
    normalizedForm.modelId !== normalizedBaseline.modelId ||
    normalizedForm.comfyWorkflowId !== normalizedBaseline.comfyWorkflowId ||
    normalizedForm.comfyReferenceVariantId !== normalizedBaseline.comfyReferenceVariantId ||
    normalizedForm.aspectRatio !== normalizedBaseline.aspectRatio
  );
}
