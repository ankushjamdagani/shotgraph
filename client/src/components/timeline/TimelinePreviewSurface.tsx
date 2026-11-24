import { useEffect, useRef, useState } from 'react';
import { secondsToFrames, type TimelineDocument, type TimelineSource } from '../../../../server/src/domain/timeline';
import { toast } from '../../services/toastService';
export function TimelinePreviewSurface({ url, document, time, playing, onPause, onReadyChange, sources, safeAreas = false }: {
    url?: string;
    document: TimelineDocument;
    time: number;
    playing: boolean;
    onPause: () => void;
    onReadyChange?: (ready: boolean) => void;
    sources: TimelineSource[];
    safeAreas?: boolean;
}) {
    const iframe = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), current = useRef({ document, time, playing, sources, onPause, onReadyChange });
    current.current = { document, time, playing, sources, onPause, onReadyChange };
    const container = useRef<HTMLDivElement>(null), [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => { const element = container.current; if (!element)
        return; const observer = new ResizeObserver(() => { const width = Math.min(element.clientWidth, element.clientHeight * document.width / document.height); setSize({ width, height: width * document.height / document.width }); }); observer.observe(element); return () => observer.disconnect(); }, [document.width, document.height]);
    const sent = useRef('');
    const send = () => { const value = current.current, target = iframe.current?.contentWindow; if (!target)
        return; const signature = JSON.stringify([value.document, value.sources]); if (sent.current !== signature) {
        target.postMessage({ channel: 'shotgraph-timeline', type: 'document', document: value.document, sources: value.sources }, '*');
        sent.current = signature;
    } target.postMessage({ channel: 'shotgraph-timeline', type: 'seek', frame: secondsToFrames(value.time, value.document.fps), playing: value.playing }, '*'); };
    useEffect(() => { setReady(false); current.current.onReadyChange?.(false); sent.current = ''; const receive = (event: MessageEvent) => { if (event.source !== iframe.current?.contentWindow || event.data?.channel !== 'shotgraph-timeline')
        return; if (event.data.type === 'ready') {
        setReady(true);
        current.current.onReadyChange?.(true);
        send();
    } if (event.data.type === 'error') {
        current.current.onPause();
        toast.error(String(event.data.message));
    } }; addEventListener('message', receive); return () => removeEventListener('message', receive); }, [url]);
    useEffect(() => { if (ready)
        send(); }, [document, time, playing, sources, ready]);
    return <div ref={container} className="relative flex size-full items-center justify-center overflow-hidden bg-black">
  <div className="relative shrink-0" style={size}>
  {url ? <iframe ref={iframe} title="Timeline composition preview" src={url} sandbox="allow-scripts" allow="autoplay" className="absolute inset-0 size-full border-0"/> : <p className="max-w-xs px-6 text-center text-sm text-white/70">Add sources and prepare the timeline preview.</p>}
  {safeAreas && <div aria-label="Safe area overlay" className="pointer-events-none absolute inset-x-[10%] inset-y-[10%] border border-white/50"/>}
 </div></div>;
}
