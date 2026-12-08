import type { FilmProject, VersionNode } from '../services/projectService.js';
import { z } from 'zod';

export const hazeAtmosphereSchema = z.enum(['none', 'subtle', 'volumetric', 'heavy']);
export type HazeAtmosphere = z.infer<typeof hazeAtmosphereSchema>;

export const nodeDirectionSchema = z.object({
  // Mood & Tone fields
  mood: z.string().max(500).optional(),
  tone: z.string().max(500).optional(),
  pacing: z.string().max(300).optional(),

  // Visual Look fields (replaces Taste + Look)
  look: z.string().max(500).optional(),
  basePresetId: z.string().max(100).optional(),
  paletteAccent: z.string().max(50).optional(),
  lighting: z.string().max(500).optional(),
  grainIntensity: z.number().min(0).max(100).optional(),
  hazeAtmosphere: hazeAtmosphereSchema.optional(),
  monochrome: z.boolean().optional(),
  negativeGuards: z.array(z.string().max(300)).max(30).optional(),

  // Shared director notes
  notes: z.string().max(4000).optional(),
});

export type NodeDirection = z.infer<typeof nodeDirectionSchema>;

export function directionNodeValue(node: VersionNode | undefined): string | undefined {
  if (!node) return undefined;
  const selected = node.artifacts.metadata?.selected;
  const options: { title: string; description?: string }[] = node.artifacts.metadata?.options ?? [];
  const option = Array.isArray(options) ? options.find(item => item.title === selected) : undefined;
  return typeof selected === 'string' && selected ? [selected, option?.description, node.direction?.notes].filter(Boolean).join(' / ') : undefined;
}

function directionNodeFields(node: VersionNode | undefined): NodeDirection {
  if (!node) return {};
  const label = directionNodeValue(node);
  const base: NodeDirection = { ...(node.direction ?? {}) };
  if (node.type === 'direction.mood' && label && !base.mood?.trim()) {
    base.mood = label;
  }
  if (node.type === 'direction.look' && label && !base.look?.trim()) {
    base.look = label;
  }
  return base;
}

function mergeDirection(base: NodeDirection, patch: NodeDirection | undefined): NodeDirection {
  if (!patch) return base;
  const next: NodeDirection = { ...base };
  const stringKeys = ['mood', 'tone', 'pacing', 'look', 'basePresetId', 'paletteAccent', 'lighting', 'notes'] as const;
  for (const key of stringKeys) {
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
  if (Array.isArray(patch.negativeGuards) && patch.negativeGuards.length > 0) {
    next.negativeGuards = patch.negativeGuards.filter((item) => typeof item === 'string' && item.trim());
  }
  return next;
}

function resolveHierarchyChain(project: FilmProject, target: VersionNode): VersionNode[] {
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
    if (cursor.stage === 'shot' && cursor.sceneId) {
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

export function effectiveDirection(project: FilmProject, target: VersionNode): NodeDirection {
  const chain = resolveHierarchyChain(project, target);
  const storyNode = chain.find((n) => n.stage === 'story') ?? Object.values(project.nodes).find((n) => n.stage === 'story');
  const ideaNode = chain.find((n) => n.stage === 'ideation') ?? Object.values(project.nodes).find((n) => n.stage === 'ideation');
  const setup = storyNode?.artifacts.metadata?.genesisConfig;

  const findRootDirection = (kind: 'mood' | 'look') => {
    const type = `direction.${kind}`;
    const edgeType = `direction_${kind}`;
    const connectedToIdea = ideaNode
      ? Object.values(project.edges ?? {}).find((e) => e.targetNodeId === ideaNode.id && e.type === edgeType)
      : undefined;
    if (connectedToIdea && project.nodes[connectedToIdea.sourceNodeId]) {
      return project.nodes[connectedToIdea.sourceNodeId];
    }
    const childOfIdea = ideaNode
      ? Object.values(project.nodes).find((n) => n.type === type && n.parentId === ideaNode.id)
      : undefined;
    if (childOfIdea) return childOfIdea;
    return Object.values(project.nodes).find((n) => n.type === type && n.artifacts.metadata?.projectDefault === true);
  };

  let resolved: NodeDirection = {};
  if (setup?.customMood || setup?.mood) {
    resolved.mood = setup.customMood || setup.mood;
  }
  if (setup?.branches?.[0]?.customLook || setup?.branches?.[0]?.aesthetic) {
    resolved.look = setup.branches[0].customLook || setup.branches[0].aesthetic;
  }
  if (setup?.customSpecs || setup?.directorDirective) {
    resolved.notes = setup.customSpecs || setup.directorDirective;
  }

  resolved = mergeDirection(resolved, directionNodeFields(findRootDirection('mood')));
  resolved = mergeDirection(resolved, directionNodeFields(findRootDirection('look')));

  for (const node of chain) {
    const linkedMood = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id && e.type === 'direction_mood');
    if (linkedMood && project.nodes[linkedMood.sourceNodeId]) {
      resolved = mergeDirection(resolved, directionNodeFields(project.nodes[linkedMood.sourceNodeId]));
    }
    const linkedLook = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id && e.type === 'direction_look');
    if (linkedLook && project.nodes[linkedLook.sourceNodeId]) {
      resolved = mergeDirection(resolved, directionNodeFields(project.nodes[linkedLook.sourceNodeId]));
    }
    resolved = mergeDirection(resolved, node.id === target.id ? target.direction : node.direction);
  }

  return resolved;
}

export function describeStagingDirection(direction: NodeDirection) {
  return [
    direction.look && `Look: ${direction.look}`,
    direction.mood && `Mood: ${direction.mood}`,
    direction.tone && `Tone: ${direction.tone}`,
    direction.pacing && `Pacing: ${direction.pacing}`,
    direction.lighting && `Light: ${direction.lighting}`,
    direction.notes,
    direction.negativeGuards?.length && `Avoid: ${direction.negativeGuards.join(', ')}`,
  ].filter(Boolean).join(' · ').slice(0, 2000);
}

// The idea often names the film's signature coverage ("shot from a head-mounted sparrow cam", "all drone aerials").
// Direction nodes carry look and mood but not this, so storyboard and previs passes read it from the idea itself.
const cameraLanguage = /\b(pov|point[- ]of[- ]view|first[- ]person|bird'?s[- ]eye|aerial|overhead|top[- ]down|drone|fpv|head[- ]?(mounted|mount|cam)|helmet[- ]?cam|body[- ]?cam|gopro|handheld|steadicam|cameras?|cam|shot (from|on|in|with|through)|filmed|lens|macro|slow[- ]motion|one[- ]take|long take|single take)\b/i;

export function filmCameraApproach(project: Pick<FilmProject, 'nodes'>): string | undefined {
  const idea = Object.values(project.nodes).find(node => node.stage === 'ideation');
  const sentences = (idea?.prompt ?? '').split(/(?<=[.!?])\s+/).filter(sentence => cameraLanguage.test(sentence));
  return sentences.join(' ').trim().slice(0, 600) || undefined;
}
