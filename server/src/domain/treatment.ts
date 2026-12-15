import { resolveAncestorIdea } from './idea.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { z } from 'zod';

export const hazeAtmosphereSchema = z.enum(['none', 'subtle', 'volumetric', 'heavy']);
export type HazeAtmosphere = z.infer<typeof hazeAtmosphereSchema>;

export const treatmentFieldsSchema = z
  .object({
    // Mood & pacing
    mood: z.string().max(500).optional(),
    tone: z.string().max(500).optional(),
    shotLength: z.string().max(200).optional(),
    cutRhythm: z.string().max(200).optional(),
    holds: z.string().max(200).optional(),

    // Look
    basePresetId: z.string().max(100).optional(),
    look: z.string().max(500).optional(),
    paletteAccent: z.string().max(50).optional(),
    grainIntensity: z.number().min(0).max(100).optional(),
    hazeAtmosphere: hazeAtmosphereSchema.optional(),
    monochrome: z.boolean().optional(),
    lighting: z.string().max(500).optional(),

    // Avoid list
    negativeGuards: z.array(z.string().max(300)).max(30).optional(),
  })
  .strict();

export type TreatmentFields = z.infer<typeof treatmentFieldsSchema>;

export const MAX_MOODBOARD_IMAGES = 12;
export const MAX_STYLE_FRAMES = 24;
export const MAX_APPROVED_STYLE_FRAMES = 6;

export const moodboardImageSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    name: z.string().max(200).optional(),
    addedAt: z.string().min(1),
  })
  .strict();

export type MoodboardImage = z.infer<typeof moodboardImageSchema>;

export const styleFrameSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    prompt: z.string().min(1),
    modelId: z.string().max(200).optional(),
    createdAt: z.string().min(1),
    approved: z.boolean(),
    approvedAt: z.string().min(1).optional(),
  })
  .strict();

export type StyleFrame = z.infer<typeof styleFrameSchema>;

export const TREATMENT_STRING_FIELDS = [
  'mood',
  'tone',
  'shotLength',
  'cutRhythm',
  'holds',
  'basePresetId',
  'look',
  'paletteAccent',
  'lighting',
] as const;

function mergeTreatment(base: TreatmentFields, patch: TreatmentFields | undefined): TreatmentFields {
  if (!patch) return base;
  const next: TreatmentFields = { ...base };
  for (const key of TREATMENT_STRING_FIELDS) {
    const val = patch[key];
    if (typeof val === 'string' && val.trim()) {
      next[key] = val.trim();
    }
  }
  if (typeof patch.grainIntensity === 'number' && Number.isFinite(patch.grainIntensity)) {
    next.grainIntensity = patch.grainIntensity;
  }
  if (patch.hazeAtmosphere) {
    next.hazeAtmosphere = patch.hazeAtmosphere;
  }
  if (typeof patch.monochrome === 'boolean') {
    next.monochrome = patch.monochrome;
  }
  if (Array.isArray(patch.negativeGuards)) {
    const filtered = patch.negativeGuards.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
    if (filtered.length > 0 || base.negativeGuards?.length) {
      next.negativeGuards = filtered;
    }
  }
  return next;
}

/** Idea -> ... -> target, following parents, shot -> scene and scene -> script links. */
export function resolveHierarchyChain(project: FilmProject, target: VersionNode): VersionNode[] {
  const seen = new Set<string>();
  const chain: VersionNode[] = [];
  let cursor: VersionNode | undefined = target;
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.push(cursor);
    if (cursor.parentId && project.nodes[cursor.parentId]) {
      cursor = project.nodes[cursor.parentId];
      continue;
    }
    if ((cursor.stage === 'footage' || cursor.stage === 'motion_take') && cursor.shotId && project.nodes[cursor.shotId]) {
      cursor = project.nodes[cursor.shotId];
      continue;
    }
    if ((cursor.stage === 'shot' || cursor.stage === 'previs') && cursor.sceneId) {
      const sceneNode = Object.values(project.nodes).find((n) => n.stage === 'scene' && n.sceneId === cursor!.sceneId);
      if (sceneNode && !seen.has(sceneNode.id)) {
        cursor = sceneNode;
        continue;
      }
    }
    if (cursor.stage === 'scene' && cursor.sceneId) {
      const scene = project.scenes.find((s) => s.id === cursor!.sceneId);
      if (scene?.scriptId && project.nodes[scene.scriptId] && !seen.has(scene.scriptId)) {
        cursor = project.nodes[scene.scriptId];
        continue;
      }
    }
    cursor = undefined;
  }
  return chain.reverse();
}

export type TreatmentLayerVia = 'story_treatment' | 'scene_shift';

export interface TreatmentLayer {
  via: TreatmentLayerVia;
  /** Treatment node id for `story_treatment`, or Scene node id for `scene_shift`. */
  nodeId?: string;
  /** The chain node the layer was resolved for (Story or Scene). */
  forNodeId?: string;
}

export interface TreatmentFieldSource extends TreatmentLayer {
  field: keyof TreatmentFields;
  value: unknown;
  /** Earlier values this layer replaced, oldest first. */
  overridden: { value: unknown; via: TreatmentLayerVia; nodeId?: string }[];
}

export function effectiveTreatment(project: FilmProject, target: VersionNode): TreatmentFields {
  return resolveTreatment(project, target);
}

/**
 * Same result as `effectiveTreatment`, plus which layer (`story_treatment` or `scene_shift`)
 * supplied each final field and what it overrode.
 */
export function effectiveTreatmentTrace(
  project: FilmProject,
  target: VersionNode,
): { treatment: TreatmentFields; fields: TreatmentFieldSource[]; chain: string[] } {
  const sources = new Map<string, TreatmentFieldSource>();
  const treatment = resolveTreatment(project, target, (before, after, layer) => {
    for (const field of Object.keys(after) as (keyof TreatmentFields)[]) {
      if (JSON.stringify(before[field]) === JSON.stringify(after[field])) continue;
      const previous = sources.get(field);
      sources.set(field, {
        field,
        value: after[field],
        ...layer,
        overridden: previous
          ? [...previous.overridden, { value: previous.value, via: previous.via, nodeId: previous.nodeId }]
          : [],
      });
    }
  });
  return {
    treatment,
    fields: [...sources.values()],
    chain: resolveHierarchyChain(project, target).map((node) => node.id),
  };
}

function resolveTreatment(
  project: FilmProject,
  target: VersionNode,
  onLayer?: (before: TreatmentFields, after: TreatmentFields, layer: TreatmentLayer) => void,
): TreatmentFields {
  const apply = (base: TreatmentFields, patch: TreatmentFields | undefined, layer: TreatmentLayer) => {
    const next = mergeTreatment(base, patch);
    onLayer?.(base, next, layer);
    return next;
  };

  const chain = resolveHierarchyChain(project, target);
  const storyNode = chain.find((n) => n.stage === 'story');
  if (!storyNode) return {};

  let resolved: TreatmentFields = {};

  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (e) => e.targetNodeId === storyNode.id && e.type === 'treatment',
  );
  const treatmentNode = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;
  if (!treatmentNode || treatmentNode.stage !== 'treatment') {
    return {};
  }

  resolved = apply(resolved, treatmentNode.treatment, {
    via: 'story_treatment',
    nodeId: treatmentNode.id,
    forNodeId: storyNode.id,
  });

  const sceneNode = chain.find((n) => n.stage === 'scene');
  if (sceneNode) {
    const shift = sceneNode.id === target.id ? target.lookShift : sceneNode.lookShift;
    if (shift) {
      resolved = apply(resolved, shift, {
        via: 'scene_shift',
        nodeId: sceneNode.id,
        forNodeId: sceneNode.id,
      });
    }
  }

  return resolved;
}

export function hasVisualLookShift(lookShift: Partial<TreatmentFields> | undefined): boolean {
  if (!lookShift) return false;
  return Boolean(
    (typeof lookShift.basePresetId === 'string' && lookShift.basePresetId.trim()) ||
    (typeof lookShift.look === 'string' && lookShift.look.trim()) ||
    (typeof lookShift.paletteAccent === 'string' && lookShift.paletteAccent.trim()) ||
    (typeof lookShift.grainIntensity === 'number' && Number.isFinite(lookShift.grainIntensity)) ||
    lookShift.hazeAtmosphere ||
    typeof lookShift.monochrome === 'boolean' ||
    (typeof lookShift.lighting === 'string' && lookShift.lighting.trim()),
  );
}

export interface EffectiveStyleFramesResult {
  frames: StyleFrame[];
  skippedReason?: 'scene-look-shift';
  treatmentNodeId?: string;
}

export function effectiveStyleFrames(
  project: FilmProject,
  target: VersionNode,
): EffectiveStyleFramesResult {
  const chain = resolveHierarchyChain(project, target);
  const storyNode = chain.find((n) => n.stage === 'story');
  if (!storyNode) return { frames: [] };

  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (e) => e.targetNodeId === storyNode.id && e.type === 'treatment',
  );
  const treatmentNode = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;
  if (!treatmentNode || treatmentNode.stage !== 'treatment') {
    return { frames: [] };
  }

  const sceneNode = chain.find((n) => n.stage === 'scene');
  if (sceneNode) {
    const shift = sceneNode.id === target.id ? target.lookShift : sceneNode.lookShift;
    if (hasVisualLookShift(shift)) {
      return { frames: [], skippedReason: 'scene-look-shift', treatmentNodeId: treatmentNode.id };
    }
  }

  const frames = (treatmentNode.styleFrames ?? [])
    .filter((frame) => frame.approved)
    .sort((a, b) => (a.approvedAt ?? a.createdAt).localeCompare(b.approvedAt ?? b.createdAt));
  return { frames, treatmentNodeId: treatmentNode.id };
}

export function describeTreatment(fields: TreatmentFields): string {
  return [
    fields.look && `Look: ${fields.look}`,
    fields.mood && `Mood: ${fields.mood}`,
    fields.tone && `Tone: ${fields.tone}`,
    fields.shotLength && `Shot length: ${fields.shotLength}`,
    fields.cutRhythm && `Cut rhythm: ${fields.cutRhythm}`,
    fields.holds && `Holds: ${fields.holds}`,
    fields.lighting && `Lighting: ${fields.lighting}`,
    fields.negativeGuards?.length && `Avoid: ${fields.negativeGuards.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 2000);
}

// The idea often names the film's signature coverage ("shot from a head-mounted sparrow cam", "all drone aerials").
// Treatment nodes carry look and mood but not this, so storyboard and previs passes read it from the idea itself.
const cameraLanguage =
  /\b(pov|point[- ]of[- ]view|first[- ]person|bird'?s[- ]eye|aerial|overhead|top[- ]down|drone|fpv|head[- ]?(mounted|mount|cam)|helmet[- ]?cam|body[- ]?cam|gopro|handheld|steadicam|cameras?|cam|shot (from|on|in|with|through)|filmed|lens|macro|slow[- ]motion|one[- ]take|long take|single take)\b/i;

export function filmCameraApproach(
  project: Pick<FilmProject, 'nodes' | 'edges'>,
  targetNode?: VersionNode,
): string | undefined {
  const idea = resolveAncestorIdea(project, targetNode);
  const pitch = idea?.artifacts?.pitch ?? idea?.prompt ?? '';
  const sentences = pitch.split(/(?<=[.!?])\s+/).filter((sentence) => cameraLanguage.test(sentence));
  return sentences.join(' ').trim().slice(0, 600) || undefined;
}
