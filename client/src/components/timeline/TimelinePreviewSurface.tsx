import { useEffect, useRef, useState } from 'react';
import { secondsToFrames, type TimelineDocument, type TimelineSource } from '../../../../server/src/domain/timeline';
import { toast } from '../../services/toastService';

export const PREVIEW_HANDSHAKE_TIMEOUT_MS = 15_000;

export type PreviewOverlayState =
  | { kind: 'ready' }
  | { kind: 'idle'; message: string; canRetry: false }
  | { kind: 'preparing'; message: string; canRetry: false }
  | { kind: 'error'; message: string; canRetry: boolean }
  | { kind: 'timeout'; message: string; canRetry: boolean };

export function resolvePreviewOverlayState(input: {
  url?: string;
  ready: boolean;
  preparing?: boolean;
  error?: string;
  timedOut?: boolean;
  canRetry?: boolean;
}): PreviewOverlayState {
  if (input.error) {
    return { kind: 'error', message: input.error, canRetry: Boolean(input.canRetry) };
  }
  if (input.timedOut && input.url && !input.ready) {
    return {
      kind: 'timeout',
      message: 'Timeline preview did not respond within 15s.',
      canRetry: Boolean(input.canRetry ?? true),
    };
  }
  if (input.preparing || (input.url && !input.ready)) {
    return { kind: 'preparing', message: 'Preparing timeline preview…', canRetry: false };
  }
  if (!input.url) {
    return {
      // The preview prepares itself once a shot has media; there is nothing to start by hand.
      kind: 'idle',
      message: 'Nothing to play yet. The preview starts once a shot has a picture or sound.',
      canRetry: false,
    };
  }
  return { kind: 'ready' };
}

export function TimelinePreviewSurface({
  url,
  document,
  time,
  playing,
  onPause,
  onReadyChange,
  sources,
  safeAreas = false,
  preparing = false,
  prepareError,
  onRetryPrepare,
  handshakeTimeoutMs = PREVIEW_HANDSHAKE_TIMEOUT_MS,
}: {
  url?: string;
  document: TimelineDocument;
  time: number;
  playing: boolean;
  onPause: () => void;
  onReadyChange?: (ready: boolean) => void;
  sources: TimelineSource[];
  safeAreas?: boolean;
  preparing?: boolean;
  prepareError?: string;
  onRetryPrepare?: () => void;
  handshakeTimeoutMs?: number;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [iframeError, setIframeError] = useState<string | undefined>();
  const [retryNonce, setRetryNonce] = useState(0);
  const current = useRef({ document, time, playing, sources, onPause, onReadyChange });
  current.current = { document, time, playing, sources, onPause, onReadyChange };
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const width = Math.min(element.clientWidth, (element.clientHeight * document.width) / document.height);
      setSize({ width, height: (width * document.height) / document.width });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [document.width, document.height]);

  const sent = useRef('');
  const send = () => {
    const value = current.current;
    const target = iframe.current?.contentWindow;
    if (!target) return;
    const signature = JSON.stringify([value.document, value.sources]);
    if (sent.current !== signature) {
      target.postMessage({ channel: 'shotgraph-timeline', type: 'document', document: value.document, sources: value.sources }, '*');
      sent.current = signature;
    }
    target.postMessage({ channel: 'shotgraph-timeline', type: 'seek', frame: secondsToFrames(value.time, value.document.fps), playing: value.playing }, '*');
  };

  useEffect(() => {
    setReady(false);
    setTimedOut(false);
    setIframeError(undefined);
    current.current.onReadyChange?.(false);
    sent.current = '';

    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.data?.channel !== 'shotgraph-timeline') return;
      if (event.data.type === 'ready') {
        setReady(true);
        setTimedOut(false);
        setIframeError(undefined);
        current.current.onReadyChange?.(true);
        send();
      }
      if (event.data.type === 'error') {
        const message = String(event.data.message || 'Timeline preview error.');
        setIframeError(message);
        current.current.onPause();
        toast.error(message);
      }
    };
    addEventListener('message', receive);
    return () => removeEventListener('message', receive);
  }, [url, retryNonce]);

  useEffect(() => {
    if (!url || ready) return;
    const timer = setTimeout(() => {
      setTimedOut(true);
    }, handshakeTimeoutMs);
    return () => clearTimeout(timer);
  }, [url, ready, retryNonce, handshakeTimeoutMs]);

  useEffect(() => {
    if (ready) send();
  }, [document, time, playing, sources, ready]);

  const overlay = resolvePreviewOverlayState({
    url,
    ready,
    preparing,
    error: prepareError ?? iframeError,
    timedOut,
    canRetry: Boolean(onRetryPrepare || url),
  });

  const handleRetry = () => {
    setTimedOut(false);
    setIframeError(undefined);
    setRetryNonce((n) => n + 1);
    onRetryPrepare?.();
  };

  return (
    <div ref={container} className="relative flex size-full items-center justify-center overflow-hidden bg-black">
      <div className="relative shrink-0" style={size}>
        {url && (
          <iframe
            key={`${url}:${retryNonce}`}
            ref={iframe}
            title="Timeline composition preview"
            src={url}
            // Local runtime pages load their own assets from 127.0.0.1; an opaque (sandboxed, no same-origin) frame is refused every loopback subresource by Chromium's local-network-access rules. allow-same-origin gives the frame its runtime's own origin (127.0.0.1:<port>), never the app's; the session cookie is HttpOnly and writes need the header.
            sandbox="allow-scripts allow-same-origin"
            allow="autoplay"
            className="absolute inset-0 size-full border-0"
          />
        )}
        {overlay.kind !== 'ready' && (
          <div
            role={overlay.kind === 'error' || overlay.kind === 'timeout' ? 'alert' : 'status'}
            data-preview-state={overlay.kind}
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center text-sm text-white/85"
          >
            <p className="max-w-xs">{overlay.message}</p>
            {overlay.canRetry && (
              <button
                type="button"
                onClick={handleRetry}
                className="rounded border border-white/25 bg-white/10 px-3 py-1 text-xs font-medium text-white hover:bg-white/20"
              >
                Retry
              </button>
            )}
          </div>
        )}
        {safeAreas && <div aria-label="Safe area overlay" className="pointer-events-none absolute inset-x-[10%] inset-y-[10%] border border-white/50" />}
      </div>
    </div>
  );
}
