import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';

let spawnMode: 'ok' | 'fail' = 'ok';
vi.mock('node:child_process', async () => {
  const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return {
    ...actual,
    spawn: vi.fn((cmd: string, args: string[], opts: any) => {
      if (cmd !== 'ffmpeg' || !args.includes('image2pipe')) return actual.spawn(cmd, args, opts);
      const proc = new EventEmitter() as any;
      proc.stdin = new PassThrough();
      proc.stdout = new PassThrough();
      proc.stderr = new PassThrough();
      proc.kill = vi.fn();
      proc.stdin.on('finish', async () => {
        if (spawnMode === 'fail') {
          proc.stderr.emit('data', Buffer.from('ffmpeg mock error: invalid encoder option'));
          proc.emit('close', 1);
          return;
        }
        const outPath = args[args.length - 1]!;
        await fs.writeFile(outPath, Buffer.from('mock-video-bytes'));
        proc.emit('close', 0);
      });
      return proc;
    }),
  };
});
vi.mock('playwright', () => ({
  chromium: {
    launch: vi.fn(async () => ({
      newPage: async () => ({
        goto: async () => undefined,
        waitForFunction: async () => undefined,
        evaluate: async () => undefined,
        screenshot: async () => Buffer.from('png'),
      }),
      close: async () => undefined,
    })),
  },
}));
vi.mock('esbuild', () => ({
  build: vi.fn(async ({ outfile }: { outfile: string }) => {
    await fs.writeFile(outfile, '// mock player');
  }),
}));
vi.mock('../../src/services/mediaService.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/mediaService.js')>('../../src/services/mediaService.js');
  return {
    ...actual,
    probeMedia: vi.fn(async () => ({ duration: 0.25, hasVideo: true, hasAudio: false, video: { width: 1280, height: 720, codec: 'h264', fps: 24 } })),
  };
});

const { initTracing } = await import('../../src/observability/otel.js');
const { ATTR } = await import('../../src/observability/trace.js');
const { currentMotionJob, startMotionJob } = await import('../../src/services/motionRuntime.js');
const { renderTimeline } = await import('../../src/services/timelineRuntime.js');
const { ProjectService } = await import('../../src/services/projectService.js');
const { emptyTimeline } = await import('../../src/domain/timeline.js');

const memory = new InMemorySpanExporter();
let handle: ReturnType<typeof initTracing>;
const tempDirs: string[] = [];

beforeAll(() => {
  handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'off' } as NodeJS.ProcessEnv });
});
afterEach(async () => {
  memory.reset();
  spawnMode = 'ok';
  await Promise.all(tempDirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});
afterAll(async () => {
  await handle.shutdown();
});

const byName = (spans: ReadableSpan[], name: string) => spans.find(s => s.name === name);

async function setupExportProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'export-trace-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Export Trace', { initGit: false, basePresetId: 'naturalist_doc' });
  const shot = Object.values(project.nodes).find(n => n.stage === 'shot')!;
  const mediaRel = 'assets/renders/shot_1.mp4';
  await fs.mkdir(path.join(root, 'assets/renders'), { recursive: true });
  await fs.writeFile(path.join(root, mediaRel), Buffer.from('fake-mp4'));
  const footageId = 'node_footage_1';
  project.nodes[footageId] = {
    id: footageId,
    type: 'source.footage',
    stage: 'footage',
    parentId: shot.id,
    shotId: shot.id,
    sceneId: shot.sceneId,
    versionLabel: 'Take 1',
    title: 'Take 1',
    modelEngine: 'external',
    prompt: '',
    inputPorts: {},
    outputPorts: {},
    artifacts: { mediaUrl: mediaRel, metadata: { durationSec: 2 } },
    metadata: { createdAt: new Date().toISOString(), status: 'ready' },
  };
  const timelineId = 'node_editor_video';
  project.nodes[timelineId] = {
    id: timelineId,
    type: 'editor.video',
    stage: 'assembly',
    parentId: null,
    versionLabel: 'v1',
    title: 'Video Cut',
    modelEngine: 'external',
    prompt: '',
    inputPorts: {},
    outputPorts: {},
    artifacts: {},
    metadata: { createdAt: new Date().toISOString(), status: 'idle' },
  };
  // Timelines render at the project's FPS.
  project.fps = 24;
  const doc = emptyTimeline(24);
  doc.deliveryProfile = 'prores_422_hq';
  doc.colorSpace = 'rec709';
  doc.sequence = [{ id: 'c1', sourceId: footageId, shotId: shot.id, sceneId: shot.sceneId ?? 'scene_1', frames: 3, sourceStartSec: 0, volume: 1 }];
  project.timelines[timelineId] = doc as any;
  await ProjectService.saveProject(project);
  return { root, project: await ProjectService.loadProject(root, { trackOpened: false }), timelineId };
}

async function waitForMotionJob(projectId: string, nodeId: string) {
  for (let i = 0; i < 200; i += 1) {
    const job = currentMotionJob(projectId, nodeId);
    if (job && job.status !== 'running') return job;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for motion job.');
}

describe('timeline export tracing', () => {
  it('converts PNG screenshots to the same Rec.709 matrix declared in the H.264 master', async () => {
    const { project, timelineId } = await setupExportProject();
    startMotionJob(project, timelineId, 'render', (job, signal) =>
      renderTimeline(project, timelineId, job, signal, { profile:'h264_review', intent:'master_conform' }),
    );
    const result = await waitForMotionJob(project.id, timelineId);
    expect(result.status, result.message).toBe('complete');
    await handle.flush();
    const encoder = byName(memory.getFinishedSpans(), 'process.exec')!;
    const args = JSON.parse(String(encoder.attributes['process.command_args'])) as string[];
    expect(args[args.indexOf('-vf') + 1]).toContain('scale=out_color_matrix=bt709:out_range=tv');
    for (const tag of ['-color_trc', '-color_primaries', '-colorspace']) {
      expect(args[args.indexOf(tag) + 1]).toBe('bt709');
    }
  });

  it('records export attributes on the real motion job span and nests the spawn encoder span under it', async () => {
    const { project, timelineId } = await setupExportProject();

    startMotionJob(project, timelineId, 'render', (job, signal) =>
      renderTimeline(project, timelineId, job, signal),
    );
    const finished = await waitForMotionJob(project.id, timelineId);
    expect(finished.status).toBe('complete');
    await handle.flush();

    const spans = memory.getFinishedSpans();
    const jobSpan = byName(spans, 'motion.job render')!;
    expect(jobSpan.attributes['studio.export.profile']).toBe('prores_422_hq');
    expect(jobSpan.attributes['studio.export.fps']).toBe(24);
    expect(jobSpan.attributes['studio.export.frames']).toBe(3);
    expect(jobSpan.attributes['studio.export.color_space']).toBe('rec709');

    const encodeSpan = byName(spans, 'process.exec')!;
    expect(encodeSpan.parentSpanContext?.spanId).toBe(jobSpan.spanContext().spanId);
    expect(encodeSpan.attributes['process.command']).toBe('ffmpeg');
    expect(JSON.parse(String(encodeSpan.attributes['process.command_args']))).toEqual(expect.arrayContaining(['-c:v', 'prores_ks']));
    expect(encodeSpan.attributes['process.exit_code']).toBe(0);
  });

  it('captures stderr tail on the spawn encoder span when encoding fails', async () => {
    spawnMode = 'fail';
    const { project, timelineId } = await setupExportProject();

    startMotionJob(project, timelineId, 'render', (job, signal) =>
      renderTimeline(project, timelineId, job, signal),
    );
    const finished = await waitForMotionJob(project.id, timelineId);
    expect(finished.status).toBe('failed');
    await handle.flush();

    const spans = memory.getFinishedSpans();
    const jobSpan = byName(spans, 'motion.job render')!;
    const encodeSpan = byName(spans, 'process.exec')!;
    expect(encodeSpan.parentSpanContext?.spanId).toBe(jobSpan.spanContext().spanId);
    expect(encodeSpan.status.code).toBe(2);
    expect(encodeSpan.attributes['process.exit_code']).toBe(1);
    expect(String(encodeSpan.attributes[ATTR.output])).toContain('invalid encoder option');
  });
});
