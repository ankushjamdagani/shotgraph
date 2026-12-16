import { availableVideoSource, videoSourceDuration } from '../../../../server/src/domain/videoSources';
import type { FilmProject, VersionNode } from '../../types';
/** What the project timeline accepts as main picture: takes (AI, imported or code) and rendered media. */
export const timelineSources = {
    sourceLabel: 'Take',
    acceptsMain: availableVideoSource as (node: VersionNode) => boolean,
    duration: videoSourceDuration as (node: VersionNode) => number | undefined,
    importMain: (file: File) => file.type.startsWith('video'),
};
export function editorSources(project: FilmProject, shotId?: string) { return Object.values(project.nodes).filter(n => !n.filmTimelineSource && timelineSources.acceptsMain(n) && (!shotId || n.shotId === shotId)); }
