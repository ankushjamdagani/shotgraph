import { ideaAnswers, resolveAncestorIdea } from './idea.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { z } from 'zod';

export const GRAIN_LEVELS = ['none', 'subtle', 'moderate', 'heavy'] as const;
export const HAZE_LEVELS = ['none', 'subtle', 'light_beams', 'heavy'] as const;
export const BLACK_AND_WHITE = 'black_and_white' as const;

/** A missing field means "not set" and adds nothing to prompts. */
export const treatmentFieldsSchema = z
  .object({
    feel: z.string().max(500).optional(),
    lookPresetId: z.string().max(100).optional(),
    lookWords: z.string().max(500).optional(),
    grain: z.enum(GRAIN_LEVELS).optional(),
    haze: z.enum(HAZE_LEVELS).optional(),
    lighting: z.string().max(500).optional(),
    palette: z.union([z.literal(BLACK_AND_WHITE), z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).min(1).max(3)]).optional(),
    pace: z.string().max(500).optional(),
    avoid: z.array(z.string().max(300)).max(30).optional(),
  })
  .strict();
export type TreatmentFields = z.infer<typeof treatmentFieldsSchema>;
export const TREATMENT_FIELDS = Object.keys(treatmentFieldsSchema.shape) as (keyof TreatmentFields)[];

export const lookFieldsSchema = treatmentFieldsSchema.omit({ feel: true, pace: true });
export type LookFields = z.infer<typeof lookFieldsSchema>;

type WithMood = { creativeBrief?: { mood?: string } };

/** How the film feels and moves. A Story without a Feel of its own takes the mood of its brief, then the Idea's. */
export function storyTone(
  story?: WithMood & { artifacts?: { feel?: string; pace?: string } },
  idea?: WithMood,
): Pick<TreatmentFields, 'feel' | 'pace'> {
  const feel = story?.artifacts?.feel?.trim() || story?.creativeBrief?.mood?.trim() || idea?.creativeBrief?.mood?.trim();
  const pace = story?.artifacts?.pace?.trim();
  return {
    ...(feel ? { feel } : {}),
    ...(pace ? { pace } : {}),
  };
}

export const MAX_TREATMENT_IMAGES = 24;
/** No model takes more references than this, so later images in the list are never sent. */
export const MAX_STYLE_REFERENCES = 4;

export const treatmentImageSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    source: z.enum(['uploaded', 'generated']),
    name: z.string().max(200).optional(),
    prompt: z.string().min(1).optional(),
    modelId: z.string().max(200).optional(),
    createdAt: z.string().min(1),
  })
  .strict();
export type TreatmentImage = z.infer<typeof treatmentImageSchema>;

const hasValue = (value: unknown) =>
  typeof value === 'string' ? Boolean(value.trim()) : Array.isArray(value) ? value.length > 0 : value !== undefined;

function mergeTreatment(base: TreatmentFields, patch: TreatmentFields | undefined): TreatmentFields {
  const changes = Object.entries(patch ?? {}).filter(([, value]) => hasValue(value))
    .map(([field, value]) => [field, typeof value === 'string' ? value.trim() : value]);
  return { ...base, ...Object.fromEntries(changes) };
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
    if (cursor.stage === 'footage' && cursor.shotId && project.nodes[cursor.shotId]) {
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

export type TreatmentLayerVia = 'story' | 'story_treatment' | 'scene_shift';

export interface TreatmentLayer {
  via: TreatmentLayerVia;
  /** Story node id for `story`, Treatment node id for `story_treatment`, or Scene node id for `scene_shift`. */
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
 * Same result as `effectiveTreatment`, plus which layer (`story`, `story_treatment`, or `scene_shift`)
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

  resolved = apply(resolved, storyTone(storyNode, resolveAncestorIdea(project, storyNode)), {
    via: 'story',
    nodeId: storyNode.id,
    forNodeId: storyNode.id,
  });

  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (e) => e.targetNodeId === storyNode.id && e.type === 'treatment',
  );
  const treatmentNode = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;
  if (treatmentNode && treatmentNode.stage === 'treatment') {
    resolved = apply(resolved, treatmentNode.treatment, {
      via: 'story_treatment',
      nodeId: treatmentNode.id,
      forNodeId: storyNode.id,
    });
  }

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

/** Feel, pace and avoid do not invalidate the Treatment's reference images. */
export function hasVisualLookShift(lookShift: Partial<TreatmentFields> | undefined): boolean {
  return (['lookPresetId', 'lookWords', 'grain', 'haze', 'lighting', 'palette'] as const).some((field) => hasValue(lookShift?.[field]));
}

export interface TreatmentReferencesResult {
  images: TreatmentImage[];
  skippedReason?: 'scene-look-shift';
  treatmentNodeId?: string;
}

/** The Treatment images that can reach a model for this node, highest priority first. */
export function treatmentReferences(
  project: FilmProject,
  target: VersionNode,
): TreatmentReferencesResult {
  const chain = resolveHierarchyChain(project, target);
  const storyNode = chain.find((n) => n.stage === 'story');
  if (!storyNode) return { images: [] };

  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (e) => e.targetNodeId === storyNode.id && e.type === 'treatment',
  );
  const treatmentNode = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;
  if (!treatmentNode || treatmentNode.stage !== 'treatment') {
    return { images: [] };
  }

  const sceneNode = chain.find((n) => n.stage === 'scene');
  if (sceneNode) {
    const shift = sceneNode.id === target.id ? target.lookShift : sceneNode.lookShift;
    if (hasVisualLookShift(shift)) {
      return { images: [], skippedReason: 'scene-look-shift', treatmentNodeId: treatmentNode.id };
    }
  }

  return { images: (treatmentNode.images ?? []).slice(0, MAX_STYLE_REFERENCES), treatmentNodeId: treatmentNode.id };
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
  const texts = [
    idea?.artifacts?.pitch ?? idea?.prompt ?? '',
    ...(ideaAnswers(idea?.artifacts?.ideaTurns) ?? []).map(({ answer }) => answer),
  ];
  const sentences = texts.flatMap((text) => text.split(/(?<=[.!?])\s+/)).filter((sentence) => cameraLanguage.test(sentence));
  return sentences.join(' ').trim().slice(0, 600) || undefined;
}
