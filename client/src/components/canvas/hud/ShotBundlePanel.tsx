import { useEffect, useState } from 'react';
import { Tabs } from 'radix-ui';
import type { AdapterId, AdapterRendering } from '../../../../../server/src/services/videoAdapters/types';
import type { ShotBundle, BundleDifference } from '../../../../../server/src/domain/shotBundle';
import { apiFetch } from '../../../services/api';
import { parseVideoWorkflowId, useAiAction } from '../../ai/useAiAction';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { bundleFieldRows, bundleUrl, diffRows, noteLines, prettyJson, sourceLabel } from '../../../utils/shotBundleView';
import type { FilmProject, VersionNode } from '../../../types';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';

interface BundleResponse {
  success: boolean;
  ready: boolean;
  blockers: string[];
  warnings: string[];
  bundle: ShotBundle | null;
  hash: string | null;
  path: string | null;
  renderings: Record<AdapterId, AdapterRendering> | null;
  capabilities: Record<AdapterId, { label: string }>;
  previous: { takeId: string; bundle: ShotBundle; changes: BundleDifference[] } | null;
}

const PROVIDERS: AdapterId[] = ['higgsfield', 'kling', 'veo', 'comfyui'];

/** Read-only view of the provider-neutral bundle a Shot would send, per provider, and what changed since the last take. */
export function ShotBundlePanel({ project, node, onFocusNode }: {
  project: FilmProject;
  node: VersionNode;
  onFocusNode?: (nodeId: string) => void;
}) {
  const [data, setData] = useState<BundleResponse>();
  const [error, setError] = useState('');
  const [provider, setProvider] = useState<AdapterId>('higgsfield');
  const takeAction = useAiAction(project, 'take.generate');
  const workflowId = parseVideoWorkflowId(takeAction.model?.id);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void apiFetch(bundleUrl(project.id, node.id, workflowId ? { workflowId } : {}), { signal: controller.signal, errorToast: false })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Could not build the bundle.');
        if (!controller.signal.aborted) setData(body);
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not build the bundle.'); });
    return () => controller.abort();
  }, [project.id, project.revision, node.id, workflowId]);

  if (error) return <p role="alert" className="text-xs text-danger">{error}</p>;
  if (!data) return <p role="status" className="text-xs text-text-muted">Building the bundle…</p>;
  if (!data.ready || !data.bundle) {
    return (
      <section aria-label="Bundle blockers" className="space-y-2 text-xs">
        <p className="font-medium">This Shot is not ready to bundle.</p>
        <ul className="list-disc space-y-1 pl-4 text-text-secondary">{data.blockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>
      </section>
    );
  }
  const { bundle, renderings, previous } = data;
  const rendering = renderings?.[provider];
  const rows = bundleFieldRows(bundle);
  const frames = [
    { label: 'Start frame', url: bundle.images.startFrame.url },
    ...(bundle.images.endFrame ? [{ label: 'End frame', url: bundle.images.endFrame.url }] : []),
  ];
  const jump = (nodeId?: string) => nodeId && project.nodes[nodeId] && onFocusNode ? nodeId : undefined;
  return (
    <div className="space-y-4 text-xs">
      <p className="flex flex-wrap items-center gap-2 text-text-muted">
        <span>Bundle</span><code className="font-mono" title={data.path ?? undefined}>{bundle.hash.slice(0, 12)}</code>
        <span>· read-only</span>
      </p>
      {data.warnings.length > 0 && <ul aria-label="Bundle warnings" className="list-disc space-y-1 pl-4 text-text-secondary">{data.warnings.map(w => <li key={w}>{w}</li>)}</ul>}

      <section aria-label="Bundle images" className="space-y-2">
        <h3 className="font-semibold">Images</h3>
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {frames.map(frame => <li key={frame.label} className="w-24 shrink-0 space-y-1">
            <img src={resolveMediaPreviewSrc(project.id, frame.url)} alt={frame.label} className="aspect-video w-full rounded border border-subtle bg-black object-contain" />
            <span className="block text-text-muted">{frame.label}</span>
          </li>)}
          {bundle.images.references.map((reference, index) => <li key={reference.source === 'asset' ? `${reference.assetId}:${reference.variantId}` : `${reference.treatmentNodeId}:${reference.imageId}:${index}`} className="w-24 shrink-0 space-y-1">
            <img src={resolveMediaPreviewSrc(project.id, reference.url)} alt={`${reference.name} reference`} className="aspect-video w-full rounded border border-subtle bg-black object-contain" />
            <span className="block truncate" title={reference.name}>{reference.name}</span>
            <Badge>{reference.role}</Badge>
          </li>)}
        </ul>
      </section>

      <section aria-label="Move clip" className="space-y-2">
        <h3 className="font-semibold">Move clip</h3>
        {bundle.motion.reference ? (
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {[
              { label: 'With stand-ins', url: bundle.motion.reference.standInsUrl },
              { label: 'Without people', url: bundle.motion.reference.cleanUrl },
            ].map(clip => (
              <li key={clip.label} className="w-32 shrink-0 space-y-1">
                <video
                  src={resolveMediaPreviewSrc(project.id, clip.url)}
                  aria-label={`Move clip ${clip.label.toLowerCase()}`}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="aspect-video w-full rounded border border-subtle bg-black object-contain"
                />
                <span className="block text-text-muted">{clip.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">This shot has no move clip yet. Capture it in Previs so a video model can follow the move.</p>
        )}
      </section>

      <section aria-label="Bundle fields" className="space-y-2">
        <h3 className="font-semibold">Fields</h3>
        <dl className="space-y-2">
          {rows.map(row => {
            const target = jump(row.source?.nodeId);
            return (
              <div key={row.path} className="space-y-0.5">
                <dt className="flex flex-wrap items-center gap-2 text-text-muted">
                  {row.label}
                  {row.source && (target
                    ? <Button size="sm" variant="quiet" className="h-5 px-1.5" aria-label={`Open source of ${row.label}: ${sourceLabel(row.source)}`} onClick={() => onFocusNode!(target)}>{sourceLabel(row.source)}</Button>
                    : <Badge title="Source node unavailable">{sourceLabel(row.source)}</Badge>)}
                </dt>
                <dd className="whitespace-pre-wrap break-words">{row.value}</dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section aria-label="Request preview" className="space-y-2">
        <h3 className="font-semibold">Request preview</h3>
        <p className="text-text-muted">What each provider would receive. Parameter names are not yet checked against live providers, and nothing is submitted from here.</p>
        <Tabs.Root value={provider} onValueChange={value => setProvider(value as AdapterId)}>
          <Tabs.List aria-label="Video provider" className="flex flex-wrap gap-3 border-b border-subtle">
            {PROVIDERS.map(id => <Tabs.Trigger key={id} value={id} className="border-b-2 border-transparent py-1 text-text-muted data-[state=active]:border-focus data-[state=active]:text-text-primary">
              {data.capabilities[id]?.label ?? id}
            </Tabs.Trigger>)}
          </Tabs.List>
        </Tabs.Root>
        {rendering && <div className="space-y-2" role="region" aria-label={`${provider} request`}>
          {bundle.motion.reference && <p className="text-text-muted">{rendering.dropped.some(note => note.field === 'motion.reference') ? 'Cannot follow the move clip' : 'Follows the move clip'}</p>}
          {rendering.error ? (
            <p role="alert" className="text-danger font-medium">{rendering.error}</p>
          ) : (
            <p className="text-text-muted">Generates {rendering.generateDurationSec}s, keeps {rendering.trim.inSec}s to {rendering.trim.outSec}s.</p>
          )}
          {rendering.actionMarks && rendering.actionMarks.length > 0 && (
            <p className="text-text-muted">
              Action marks (generated time): {rendering.actionMarks.map(mark => `${mark.atGeneratedSec.toFixed(2)}s ${mark.label}`).join(' · ')}
            </p>
          )}
          {rendering.dropped.length > 0 && <div role="alert" className="space-y-1 text-danger"><p className="font-medium">Dropped</p><ul className="list-disc pl-4">{noteLines(rendering.dropped).map(line => <li key={line}>{line}</li>)}</ul></div>}
          {rendering.degraded.length > 0 && <div className="space-y-1 text-text-secondary"><p className="font-medium">Degraded</p><ul className="list-disc pl-4">{noteLines(rendering.degraded).map(line => <li key={line}>{line}</li>)}</ul></div>}
          <div><p className="mb-1 text-text-muted">Final prompt</p><pre tabIndex={0} aria-label="Final prompt" className="max-h-40 overflow-auto whitespace-pre-wrap rounded border border-subtle bg-canvas p-2 font-mono">{rendering.prompt}</pre></div>
          <div><p className="mb-1 text-text-muted">Request JSON</p><pre tabIndex={0} aria-label="Request JSON" className="max-h-60 overflow-auto rounded border border-subtle bg-canvas p-2 font-mono">{prettyJson(rendering.request)}</pre></div>
        </div>}
      </section>

      <section aria-label="Changes since previous take" className="space-y-2">
        <h3 className="font-semibold">Since the previous take</h3>
        {!previous ? <p className="text-text-muted">No earlier take has a bundle to compare with.</p>
          : previous.changes.length === 0 ? <p className="text-text-muted">Identical to the previous take&apos;s bundle.</p>
          : <ul className="space-y-1.5">{diffRows(previous.changes).map(row => <li key={row.path} className="space-y-0.5">
              <code className="font-mono text-text-muted">{row.path}</code> <Badge>{row.kind}</Badge>
              <div className="break-words text-text-secondary line-through">{row.before}</div>
              <div className="break-words">{row.after}</div>
            </li>)}</ul>}
      </section>
    </div>
  );
}
