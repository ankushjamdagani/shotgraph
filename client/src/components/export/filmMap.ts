import { layerPicture } from '../../../../server/src/domain/planPicture';
import type { FilmProject } from '../../types';

/** What a stretch of the film shows: a take, its approved frame, a camera still or sketch, or nothing yet. */
export type FilmPart = 'take' | 'frame' | 'sketch' | 'empty';
export const FILM_PARTS: { part: FilmPart; name: string }[] = [
  { part: 'take', name: 'Takes' },
  { part: 'frame', name: 'Still frames' },
  { part: 'sketch', name: 'Sketches' },
  { part: 'empty', name: 'Empty' },
];

export interface FilmMap {
  clips: { id: string; part: FilmPart; seconds: number }[];
  seconds: Record<FilmPart, number>;
  total: number;
}

export function filmMap(project: FilmProject, cutId: string): FilmMap {
  const doc = project.timelines[cutId];
  const clips = (doc?.sequence ?? []).map((clip) => {
    const source = project.nodes[clip.sourceId ?? ''];
    const standIn = source?.filmTimelineSource;
    const owner = project.nodes[clip.panelOrigin?.ownerId ?? ''];
    const plan = owner?.shotList?.find((shot) => shot.id === (clip.angle ?? clip.panelOrigin?.itemId));
    const part: FilmPart = source && !standIn ? 'take'
      : !source || standIn?.kind === 'scene' ? 'empty'
        : owner && plan && layerPicture(project, owner, plan, 'keyframe') ? 'frame' : 'sketch';
    return { id: clip.id, part, seconds: clip.frames / doc.fps };
  });
  const seconds: FilmMap['seconds'] = { take: 0, frame: 0, sketch: 0, empty: 0 };
  for (const clip of clips) seconds[clip.part] += clip.seconds;
  return { clips, seconds, total: clips.reduce((sum, clip) => sum + clip.seconds, 0) };
}

/** To a tenth, so that the parts add up to the whole. */
export const inSeconds = (seconds: number) => String(Number(seconds.toFixed(1)));
