import React from 'react';
import type { FilmProject } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { cn } from '../ui/cn';
import type { SceneShotEntry } from './pipelineFlowModel';

/** The best picture a shot has so far: take, keyframe, previs still, sketch, or a schematic of its plan. */
export const ShotPicture: React.FC<{
  project: FilmProject;
  shot: { previewPath?: string; schematicUrl?: string };
  className?: string;
}> = ({ project, shot, className }) => {
  const src = resolveMediaPreviewSrc(project.id, shot.previewPath) ?? shot.schematicUrl;
  if (!src) return null;
  if (/\.(mp4|webm|mov)(\?|$)/i.test(src)) {
    return <video src={src} muted playsInline preload="metadata" className={className} />;
  }
  return <img src={src} alt="" loading="lazy" draggable={false} className={className} />;
};

const STAGES = ['sketch', 'previs', 'keyframe', 'take'] as const;
const STAGE_LABELS = { sketch: 'Sketch', previs: 'Camera', keyframe: 'Keyframe', take: 'Take' } as const;

/** Four ticks, one per picture a shot collects on its way to a take. */
export const ShotTicks: React.FC<{ dots: SceneShotEntry['dots']; className?: string }> = ({ dots, className }) => (
  <span
    role="img"
    aria-label={STAGES.map((stage) => `${STAGE_LABELS[stage]}: ${dots[stage] ? 'done' : 'not yet'}`).join(', ')}
    title={STAGES.map((stage) => `${dots[stage] ? '●' : '○'} ${STAGE_LABELS[stage]}`).join('  ')}
    className={cn('flex gap-0.5', className)}
  >
    {STAGES.map((stage) => (
      <span
        key={stage}
        className={cn(
          'h-0.5 flex-1 rounded-full',
          dots[stage] ? (stage === 'take' ? 'bg-success' : 'bg-text-primary') : 'bg-white/20',
        )}
      />
    ))}
  </span>
);
