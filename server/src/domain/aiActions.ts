import { z } from 'zod';

export type AiOutputMedia = 'Text' | 'Image' | 'Video' | 'Voice';

export const AI_ACTIONS = {
  'idea.sharpen': 'Text',
  'story.directions': 'Text',
  'story.refine': 'Text',
  'script.write': 'Text',
  'script.refine': 'Text',
  'scene.refine': 'Text',
  'shotList.breakdown': 'Text',
  'shotList.refine': 'Text',
  'sketch.generate': 'Image',
  'keyframe.generate': 'Image',
  'treatment.images': 'Image',
  'take.generate': 'Video',
  'voice.generate': 'Voice',
  'place.plan': 'Text',
  'camera.framing': 'Text',
} as const satisfies Record<string, AiOutputMedia>;

export type AiActionId = keyof typeof AI_ACTIONS;

export const AI_ACTION_IDS = Object.keys(AI_ACTIONS) as AiActionId[];
export const aiActionIdSchema = z.enum(AI_ACTION_IDS as [AiActionId, ...AiActionId[]]);
