import { describe, expect, it } from 'vitest';
import type { ProjectAsset } from '../../types';
import {
  buildAssetStudioBaseline,
  defaultAssetFraming,
  isAssetStudioFormDirty,
} from './assetStudioForm';

function makeAsset(overrides: Partial<ProjectAsset> = {}): ProjectAsset {
  return {
    id: 'asset_1',
    schemaVersion: 1,
    name: 'Hero',
    category: 'character',
    coreDescription: 'Red jacket',
    modelEngine: 'antigravity-cli',
    defaultVariantId: 'var_1',
    variants: [
      {
        id: 'var_1',
        label: 'Default',
        angle: 'portrait',
        generation: {
          providerId: 'gemini',
        },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('assetStudioForm', () => {
  it('resolves category framing defaults', () => {
    expect(defaultAssetFraming('environment')).toEqual({ angle: 'wide_plate', aspectRatio: '16:9' });
    expect(defaultAssetFraming('product')).toEqual({ angle: 'portrait', aspectRatio: '1:1' });
    expect(defaultAssetFraming('prop')).toEqual({ angle: 'portrait', aspectRatio: '1:1' });
    expect(defaultAssetFraming('character')).toEqual({ angle: 'portrait', aspectRatio: '3:4' });
  });

  it('uses category framing defaults as fallbacks while preserving explicit saved values', () => {
    const envAsset = makeAsset({
      category: 'environment',
      variants: [
        {
          id: 'var_1',
          label: 'Default',
          angle: 'wide_plate',
          generation: { providerId: 'gemini' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const envBaseline = buildAssetStudioBaseline(envAsset, envAsset.variants[0]);
    expect(envBaseline.varAngle).toBe('wide_plate');
    expect(envBaseline.aspectRatio).toBe('16:9');

    const explicitEnvAsset = makeAsset({
      category: 'environment',
      variants: [
        {
          id: 'var_1',
          label: 'Default',
          angle: 'elevation',
          generation: { providerId: 'gemini', aspectRatio: '4:3' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const explicitBaseline = buildAssetStudioBaseline(
      explicitEnvAsset,
      explicitEnvAsset.variants[0],
    );
    expect(explicitBaseline.varAngle).toBe('elevation');
    expect(explicitBaseline.aspectRatio).toBe('4:3');
  });

  it('normalizes trimmed names, null/empty optionals, and non-comfy fields so saved state is clean', () => {
    const asset = makeAsset({
      variants: [
        {
          id: 'var_1',
          label: 'Default',
          angle: 'portrait',
          generation: {
            providerId: 'gemini',
            modelId: null,
            comfyWorkflowId: null,
            referenceVariantId: null,
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const baseline = buildAssetStudioBaseline(asset, asset.variants[0]);

    expect(
      isAssetStudioFormDirty(
        {
          ...baseline,
          name: '  Hero  ',
          varLabel: '  Default  ',
          comfyWorkflowId: 'stale-workflow',
          comfyReferenceVariantId: 'var_old',
        },
        baseline,
      ),
    ).toBe(false);

    expect(
      isAssetStudioFormDirty(
        {
          ...baseline,
          coreDescription: 'Updated red jacket',
        },
        baseline,
      ),
    ).toBe(true);
  });
});
