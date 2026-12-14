import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FilmProject } from '../../src/services/projectService.js';

vi.mock('../../src/services/projectService.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/projectService.js')>('../../src/services/projectService.js');
  return { ...actual, ProjectService: { loadProject: vi.fn(), saveProject: vi.fn() } };
});

const { initTracing } = await import('../../src/observability/otel.js');
const { registerTracing } = await import('../../src/observability/fastifyTracing.js');
const { registerStoryboardRoutes } = await import('../../src/routes/storyboardRoutes.js');
const { ImageProviderRegistry } = await import('../../src/services/imageProviders.js');
const { ProjectService } = await import('../../src/services/projectService.js');
const { loadTrace, lineage } = await import('../../src/observability/traceStore.js');
const { ATTR } = await import('../../src/observability/trace.js');
import type { SpanNode } from '../../src/observability/traceStore.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function makeProject(projectRoot: string): FilmProject {
  const base = { versionLabel: 'v1', modelEngine: 'antigravity-cli', prompt: '', metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'idle' } };
  return {
    id: 'project_1', name: 'Trace test', projectRoot, revision: 0, aspectRatio: '16:9', assets: {}, scenes: [], edges: {}, timelines: {},
    nodes: {
      idea: { ...base, id: 'idea', stage: 'ideation', parentId: null, title: 'Idea', artifacts: { metadata: { lastTraceId: 'f'.repeat(32), lastSkillId: 'skill-idea-sharpen' } } },
      scene_1: {
        ...base, id: 'scene_1', stage: 'scene', parentId: 'idea', sceneId: 'prod_1', title: 'Scene',
        artifacts: { environment: { locationLook: 'Rain alley', timeAndWeather: 'Night', lightingSetup: 'Neon rim' } },
      },
      sb_1: {
        ...base, id: 'sb_1', stage: 'storyboard', parentId: 'scene_1', sceneId: 'prod_1', title: 'Board', artifacts: {},
        storyboardPanels: [{ id: 'p1', beat: 'Mara enters.', shotSize: 'MCU', lens: '50mm', movement: 'Push-In', notes: '', duration: 4 }],
      },
    },
  } as unknown as FilmProject;
}

const flatten = (nodes: SpanNode[]): SpanNode[] => nodes.flatMap(node => [node, ...flatten(node.children)]);

describe('storyboard frame request trace (end to end through Fastify)', () => {
  let app: FastifyInstance;
  let tempRoot: string;
  let project: FilmProject;
  let fail = false;
  let tracing: ReturnType<typeof initTracing>;

  beforeAll(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'storyboard-trace-'));
    tracing = initTracing({ env: {} as NodeJS.ProcessEnv });
    const provider = {
      id: 'fake', modelPolicy: 'catalog', label: 'Fake', defaultModelId: 'fake-1', models: [{ id: 'fake-1', label: 'Fake 1' }],
      capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 1, aspectRatios: ['16:9'] },
      availability: async () => ({ status: 'ready' as const }),
      generate: async (request: { modelId: string }) => {
        if (fail) throw Object.assign(new Error('Provider exploded'), { cause: new Error('HTTP 500 from upstream') });
        return { images: [{ bytes: Buffer.from(PNG_1X1, 'base64'), mimeType: 'image/png' }], providerId: 'fake', modelId: request.modelId };
      },
    };
    app = Fastify();
    registerTracing(app, { resolveProjectRoot: async () => tempRoot });
    app.setErrorHandler((error: any, _request, reply) => { reply.code(error.statusCode || 500).send({ success: false, error: error.message }); });
    registerStoryboardRoutes(app, {
      imageRegistry: new ImageProviderRegistry([provider as any]),
      resolveProjectRoot: async () => ({ projectRoot: tempRoot, project: structuredClone(project) }),
    });
    await app.ready();
  });
  beforeEach(() => {
    project = makeProject(tempRoot);
    fail = false;
    (ProjectService.loadProject as any).mockImplementation(async () => structuredClone(project));
    (ProjectService.saveProject as any).mockImplementation(async (next: FilmProject) => { project = structuredClone(next); });
  });
  afterAll(async () => {
    await app.close();
    await tracing.shutdown();
    if (!process.env.KEEP_TRACE_DIR) await fs.rm(tempRoot, { recursive: true, force: true });
    else {
      await fs.mkdir(path.join(tempRoot, '.studio'), { recursive: true });
      await fs.writeFile(path.join(tempRoot, '.studio', 'project.json'), JSON.stringify(project, null, 2));
      console.log('trace test project kept at', tempRoot);
    }
  });

  async function generate() {
    const start = await app.inject({
      method: 'POST', url: '/api/projects/project_1/nodes/sb_1/storyboard-panels/p1/frames',
      headers: { 'x-studio-action': 'storyboard.frame.generate' },
      payload: { providerId: 'fake', style: 'storyboard_sketch' },
    });
    expect(start.statusCode).toBe(202);
    const traceId = start.headers['x-trace-id'] as string;
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const job = (await app.inject({ method: 'GET', url: `/api/projects/project_1/nodes/sb_1/storyboard-jobs/${start.json().job.id}` })).json().job;
      if (job.status === 'complete' || job.status === 'failed') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    await tracing.flush();
    return traceId;
  }

  it('records request → stage → prompt (with sections) → image call → persist, and stamps the frame', async () => {
    const traceId = await generate();
    const loaded = await loadTrace(tempRoot, traceId);
    expect(loaded, 'trace file under <project>/.studio/runs').toBeDefined();
    const spans = flatten(loaded!.tree);
    const names = spans.map(span => span.name);
    expect(names).toEqual(expect.arrayContaining(['storyboard.frame.generate', 'storyboard.frame', 'prompt.assemble storyboard-frame', 'image.call fake', 'persist storyboard-frame']));
    const root = loaded!.tree[0]!;
    expect(root.attributes[ATTR.action]).toBe('storyboard.frame.generate');
    expect(root.attributes[ATTR.panelId]).toBe('p1');
    const stage = spans.find(span => span.name === 'storyboard.frame')!;
    expect(stage.children.map(child => child.name)).toEqual(['prompt.assemble storyboard-frame', 'image.call fake', 'persist storyboard-frame']);
    const prompt = spans.find(span => span.name === 'prompt.assemble storyboard-frame')!;
    const sections = prompt.attributes[ATTR.promptSections] as any[];
    expect(sections.find(section => section.key === 'lighting').source).toMatchObject({ stage: 'scene', nodeId: 'scene_1' });
    const image = spans.find(span => span.name === 'image.call fake')!;
    expect(image.attributes[ATTR.prompt]).toBe(prompt.attributes[ATTR.prompt]);
    expect(image.kind).toBe('image');

    const frame = project.nodes.sb_1!.storyboardPanels![0]!.frame!;
    expect(frame.traceId).toBe(traceId);
    const chain = await lineage(project, 'sb_1', 'p1');
    expect(chain!.steps.map(step => step.nodeId)).toEqual(['sb_1', 'scene_1', 'idea']);
    expect(chain!.steps[0]!.panel).toMatchObject({ id: 'p1', frameTraceId: traceId });
    expect(chain!.steps[0]!.panel!.frameTrace?.imageCalls).toBe(1);
    expect(chain!.steps[2]).toMatchObject({ traceId: 'f'.repeat(32), skillId: 'skill-idea-sharpen' });
  });

  it('keeps the provider failure and its cause on the image span', async () => {
    fail = true;
    const traceId = await generate();
    const spans = flatten((await loadTrace(tempRoot, traceId))!.tree);
    const image = spans.find(span => span.name === 'image.call fake')!;
    expect(image.status).toBe('error');
    const detail = image.attributes[ATTR.errorDetail] as any;
    expect(detail.message).toBe('Provider exploded');
    expect(detail.cause.message).toBe('HTTP 500 from upstream');
    expect(spans.find(span => span.name === 'storyboard.frame')!.status).toBe('error');
  });
});
