import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { FilmProject, ShotLayer, VersionNode } from '../../types';
const TimelineThreePreview = lazy(() => import('./TimelineThreePreview'));
export function TimelinePreview({ project, node, time, playing, onPause, safeAreas, layers, shotTime = 0, timelineLayers, timelineTime = 0, mode = 'video' }: {
    project: FilmProject;
    mode?: 'video' | 'three';
    node: VersionNode | null | undefined;
    time: number;
    playing: boolean;
    onPause: () => void;
    safeAreas: boolean;
    layers?: ShotLayer[];
    shotTime?: number;
    timelineLayers?: ShotLayer[];
    timelineTime?: number;
}) {
    const video = useRef<HTMLVideoElement>(null);
    const audio = useRef<HTMLAudioElement>(null);
    const layerElements = useRef(new Map<string, HTMLMediaElement>());
    const [error, setError] = useState('');
    const url = (relative: string) => `/api/projects/${encodeURIComponent(project.id)}/media/${relative.split('/').map(encodeURIComponent).join('/')}`;
    const source = mode === 'video' ? node?.artifacts.mediaUrl : undefined;
    const three = mode === 'three' ? node?.artifacts.metadata?.three : undefined;
    const dialogue = node?.artifacts.audioUrl;
    useEffect(() => { setError(''); }, [source, dialogue]);
    useEffect(() => {
        for (const media of [video.current, audio.current]) {
            if (!media)
                continue;
            if (Math.abs(media.currentTime - time) > 0.2)
                media.currentTime = Math.max(0, time);
            if (playing)
                media.play().catch(() => { setError('Playback could not start. Check this media file.'); onPause(); });
            else
                media.pause();
        }
    }, [time, playing, source, dialogue]);
    const placements = [
        ...(layers ?? []).map((layer) => ({ ...layer, id: 'shot:' + layer.id, time: shotTime })),
        ...(timelineLayers ?? []).map((layer) => ({ ...layer, id: 'timeline:' + layer.id, time: timelineTime })),
    ];
    useEffect(() => {
        for (const layer of placements) {
            const element = layerElements.current.get(layer.id);
            if (!element) continue;
            const local = layer.time - layer.offsetSec;
            if (local < 0 || local >= layer.durationSec) {
                element.pause();
                continue;
            }
            if (Math.abs(element.currentTime - local) > 0.2) element.currentTime = local;
            if (playing && element.paused) {
                void element.play().catch(() => setError('A shot layer could not play.'));
            } else if (!playing) element.pause();
        }
    }, [layers, shotTime, timelineLayers, timelineTime, playing]);
    return <div className="flex items-center gap-4 px-4 py-2 bg-app border-b border-subtle">
 <div className="relative h-24 w-40 sm:h-28 sm:w-48 shrink-0 bg-black flex justify-center items-center rounded overflow-hidden">
 {three ? <Suspense fallback={<p className="text-xs">Loading 3D preview…</p>}><TimelineThreePreview take={three} time={time} /></Suspense> : source ? <video ref={video} src={url(source)} playsInline muted={!!dialogue} className="w-full h-full object-contain" onError={() => { setError('Media is missing or cannot be decoded. Import a replacement.'); onPause(); }}/> : <p className="text-xs text-neutral-300 px-5 text-center">{mode === 'three' ? 'No editable 3D Take selected.' : 'No video Take selected.'}</p>}
 {dialogue && <audio ref={audio} src={url(dialogue)} onError={() => { setError('Dialogue media could not be read.'); onPause(); }}/>}
 {placements.map(layer => {
     const source = project.nodes[layer.nodeId]?.artifacts;
     const file = layer.kind === 'sound' ? source?.audioUrl : source?.alphaOverlayUrl ?? source?.mediaUrl;
     if (!file) return null;
     const setElement = (element: HTMLMediaElement | null) => {
         if (element) layerElements.current.set(layer.id, element);
         else layerElements.current.delete(layer.id);
     };
     const active = layer.time >= layer.offsetSec && layer.time < layer.offsetSec + layer.durationSec;
     return layer.kind === 'sound'
         ? <audio key={layer.id} ref={setElement} src={url(file)} />
         : <video key={layer.id} ref={setElement} src={url(file)} muted playsInline
             className={`pointer-events-none absolute inset-0 size-full object-contain ${active ? '' : 'invisible'}`} />;
 })}
 {safeAreas && <div aria-label="Safe area overlay" className="absolute pointer-events-none border border-yellow-400 inset-x-[10%] top-[10%] bottom-[20%]"/>}
 </div><div className="text-sm min-w-0"><p className="font-semibold">Active cut preview</p><p className="text-text-muted mt-1">{node?.title || 'Select a take'} · {project.aspectRatio}</p><p className="text-text-muted mt-1">{safeAreas ? 'Safe-area guides enabled' : 'Follows the active Working Cut.'}</p>{error && <p role="alert" className="text-red-500 mt-2">{error}</p>}</div>
 </div>;
}
