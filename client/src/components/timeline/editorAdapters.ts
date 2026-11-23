import type { FilmProject, VersionNode } from '../../types';
export interface TimelineEditorAdapter {
    kind: 'video' | 'motion';
    label: string;
    sourceLabel: string;
    canAddScenes: boolean;
    canHandoff: boolean;
    acceptsMain: (node: VersionNode) => boolean;
    duration: (node: VersionNode) => number | undefined;
    importMain: (file: File) => boolean;
}
export const editorAdapters: Record<'video' | 'motion', TimelineEditorAdapter> = {
    video: { kind: 'video', label: 'Video', sourceLabel: 'Video Take', canAddScenes: true, canHandoff: true, acceptsMain: n => (n.stage === 'footage' || n.type === 'assembly.overlay') && !!n.artifacts.mediaUrl, duration: n => n.artifacts.metadata?.image ? undefined : n.artifacts.metadata?.durationSec, importMain: file => file.type.startsWith('video') },
    motion: { kind: 'motion', label: 'Motion', sourceLabel: 'Motion Take', canAddScenes: false, canHandoff: false, acceptsMain: n => n.type === 'source.motion', duration: n => n.artifacts.metadata?.motion?.durationSec, importMain: () => false },
};
export function editorSources(project: FilmProject, adapter: TimelineEditorAdapter, shotId?: string) { return Object.values(project.nodes).filter(n => adapter.acceptsMain(n) && (!shotId || n.shotId === shotId)); }
