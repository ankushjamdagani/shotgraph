import { syncDownstreamAssetStaleness } from '../domain/assets.js';
import { deriveTreatment, treatmentText } from '../domain/styleTreatment.js';
import { ProjectRegistry } from './projectRegistry.js';
import type { FilmProject, GenesisProjectConfig } from './projectService.js';

export function refreshActiveStoryStyle(project: FilmProject): void {
  if (project.styleOverrides?.source === 'user' || !project.basePresetId) return;
  const story = project.nodes[project.activeStoryId ?? ''];
  if (story?.stage !== 'story') return;

  const metadata = story.artifacts.metadata;
  const config: GenesisProjectConfig | undefined = metadata?.genesisConfig;
  const branch = config?.branches?.[0];
  const look = story.direction?.look || branch?.customLook || branch?.aesthetic || config?.look || metadata?.aesthetic || '';
  const text = treatmentText(look, story.direction?.mood || config?.mood || metadata?.mood, config?.customMood);
  const treatment = deriveTreatment(text, project.projectIntent);

  const overrides = {
    ...project.styleOverrides,
    imageTreatment: { ...project.styleOverrides?.imageTreatment, renderStyle: treatment.renderStyle },
    cinematography: {
      ...project.styleOverrides?.cinematography,
      lightingMood: story.direction?.lighting || config?.lighting || treatment.lightingMood,
    },
  };
  const base = ProjectRegistry.requireStylePresetSync(project.basePresetId);
  const resolved = ProjectRegistry.resolveCompositeStyle(base, overrides, project.additionalConstraints);
  project.styleOverrides = overrides;
  project.styleTokens = resolved.tokens;
  project.styleMarkdown = resolved.markdown;
  syncDownstreamAssetStaleness(project);
}
