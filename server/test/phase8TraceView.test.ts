import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadTrace, readTraceBlob } from '../src/observability/traceStore.js';
import { renderTraceViewerHtml } from '../src/observability/traceViewerHtml.js';

describe('Phase 8 local HTML trace viewer', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('renders self-contained HTML with span tree, collapsible attributes, errors highlighted, blob links, and Langfuse link', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'p8-trace-'));
    dirs.push(root);

    const traceId = '0123456789abcdef0123456789abcdef';
    const blobContent = 'Large spilled prompt payload';
    const blobSha = createHash('sha256').update(blobContent).digest('hex');

    const runsDir = path.join(root, '.studio', 'runs', '2026-12-15');
    const blobsDir = path.join(root, '.studio', 'runs', 'blobs');
    await fs.mkdir(runsDir, { recursive: true });
    await fs.mkdir(blobsDir, { recursive: true });
    await fs.writeFile(path.join(blobsDir, `${blobSha}.txt`), blobContent, 'utf8');

    const rootSpan = {
      traceId,
      spanId: 'span_root',
      name: 'storyboard.plan',
      kind: 'server',
      start: '2026-12-15T10:00:00.000Z',
      end: '2026-12-15T10:00:01.200Z',
      durationMs: 1200,
      status: 'error',
      statusMessage: 'Child failed',
      attributes: {
        'studio.action': 'storyboard.plan',
        'studio.prompt': { $blob: blobSha, bytes: blobContent.length },
      },
      events: [],
      links: [],
    };
    const childSpan = {
      traceId,
      spanId: 'span_child',
      parentSpanId: 'span_root',
      name: 'llm.generate',
      kind: 'llm',
      start: '2026-12-15T10:00:00.100Z',
      end: '2026-12-15T10:00:01.100Z',
      durationMs: 1000,
      status: 'error',
      statusMessage: 'Model timeout',
      attributes: { 'studio.provider': 'gemini' },
      events: [],
      links: [],
    };

    await fs.writeFile(
      path.join(runsDir, `${traceId}.jsonl`),
      `${JSON.stringify(rootSpan)}\n${JSON.stringify(childSpan)}\n`,
      'utf8',
    );

    const loaded = await loadTrace(root, traceId, { inlineBlobs: false });
    expect(loaded).toBeDefined();

    const html = renderTraceViewerHtml({
      traceId,
      projectId: 'proj_1',
      summary: loaded!.summary,
      tree: loaded!.tree,
      langfuseUrl: `https://langfuse.local/project/p1/traces/${traceId}`,
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('storyboard.plan');
    expect(html).toContain('llm.generate');
    expect(html).toContain('1200ms');
    expect(html).toContain('1000ms');
    expect(html).toContain('span-error');
    expect(html).toContain('Model timeout');
    expect(html).toContain('<details class="attrs">');
    expect(html).toContain(`/api/traces/${traceId}/blobs/${blobSha}?projectId=proj_1`);
    expect(html).toContain(`https://langfuse.local/project/p1/traces/${traceId}`);
    expect(html).toContain('Open in Langfuse');

    const blob = await readTraceBlob(root, traceId, blobSha);
    expect(blob).toBe(blobContent);
  });
});
