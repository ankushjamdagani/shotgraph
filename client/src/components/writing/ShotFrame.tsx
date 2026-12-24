import React from 'react';
import type { FilmProject } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';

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
