import { getAIProviders } from './aiProviders.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { z } from 'zod';
import { effectiveDirection } from './directorSequence.js';
import { ComfyClient } from './comfyClient.js';
import { atomicWrite, containedPath } from './fileSafety.js';
import type { FilmProject } from './projectService.js';

const node = z.object({ class_type: z.string().min(1), inputs: z.record(z.unknown()) }).passthrough();
const binding = z.object({ nodeId: z.string().min(1), input: z.string().min(1) }).strict();
export const workflowSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['image', 'video']),
  workflow: z.record(node),
  prompt: binding,
  reference: binding.optional(),
  seed: binding.optional(),
  outputNodeId: z.string().min(1),
}).strict().superRefine((value, context) => {
  for (const field of ['prompt', 'reference', 'seed'] as const) {
    const map = value[field];
    if (map && !Object.hasOwn(value.workflow[map.nodeId]?.inputs ?? {}, map.input)) {
      context.addIssue({ code: 'custom', path: [field], message: 'Map an existing workflow input.' });
    }
  }
  if (!Object.hasOwn(value.workflow, value.outputNodeId)) {
    context.addIssue({ code: 'custom', path: ['outputNodeId'], message: 'Select an existing workflow output node.' });
  }
  if (value.kind === 'video' && !value.reference) {
    context.addIssue({ code: 'custom', path: ['reference'], message: 'Map the image input for image-to-video.' });
  }
});
type Workflow = z.infer<typeof workflowSchema> & { id: string };
export type MediaJob = {
  id: string;
  nodeId: string;
  workflowId: string;
  prompt: string;
  reference?: string;
  seed?: number;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed';
  startedAt: number;
  endpoint?: string;
  phase?: 'queued' | 'running' | 'unknown';
  promptId?: string;
  media?: string;
  error?: string;
  cancellationRequested?: boolean;
  shotPlan?: string;
};

async function client(endpoint?: string) { return new ComfyClient(endpoint ?? (await getAIProviders()).comfyEndpoint); }
function directory(project: FilmProject) { return join(project.projectRoot, '.studio', 'comfy'); }
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
async function writeJson(file: string, value: unknown) {
  await atomicWrite(file, JSON.stringify(value));
}

export async function saveWorkflow(project: FilmProject, input: z.infer<typeof workflowSchema>) {
  const nodeTypes = await (await client()).inspect();
  for (const entry of Object.values(input.workflow)) {
    if (!Object.hasOwn(nodeTypes, entry.class_type)) throw new Error(`ComfyUI node is unavailable: ${entry.class_type}`);
  }
  const saved = { ...input, id: hash(input) };
  const folder = directory(project);
  await mkdir(folder, { recursive: true });
  const file = join(folder, 'workflow-' + saved.id + '.json');
  await writeJson(file, saved);
  return saved;
}

export async function listWorkflows(project: FilmProject) {
  const base = directory(project);
  let files: string[];
  try { files = await readdir(base); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(files.filter((file) => /^workflow-[a-f0-9]{64}\.json$/.test(file))
    .map((file) => readJson<Workflow>(join(base, file))));
}

const pending = new Map<string, Promise<MediaJob | undefined>>();
const fileFor = (project: FilmProject, id: string) =>
  join(directory(project), 'job-' + z.string().regex(/^[a-f0-9]{64}$/).parse(id) + '.json');

type MediaJobInput = { nodeId: string; workflowId: string; prompt: string; reference?: string; seed?: number; fresh?: boolean };

export function mediaGenerationPlan(project: FilmProject, nodeId: string) {
  const target = project.nodes[nodeId];
  if (!target) return undefined;
  const style = effectiveDirection(project, target);
  const assets = Object.values(project.nodes).filter(asset => asset.stage === 'assets' && target.boundAssetIds?.includes(asset.id))
    .map(asset => ({ id: asset.id, description: asset.prompt, metadata: asset.assetMetadata, media: asset.artifacts.mediaUrl }));
  return JSON.stringify({
    brief: target.prompt, duration: target.plannedDurationSec, camera: target.shotContextOverrides, direction: style, assets,
  });
}

async function prepareMediaJob(project: FilmProject, input: MediaJobInput) {
  const workflow = (await listWorkflows(project)).find((item) => item?.id === input.workflowId);
  const target = project.nodes[input.nodeId];
  if (!workflow || !target || (workflow.kind === 'image' ? target.stage !== 'assets' : target.stage !== 'shot')) {
    throw new Error('Select a compatible workflow for this node.');
  }
  if (workflow.reference && !input.reference) throw new Error('Select a project reference image.');
  const direction = effectiveDirection(project, target);
  const prompt = [input.prompt, ...Object.entries(direction).map(([field, value]) => `${field}: ${value}`)].join('\n');
  const referencePath = input.reference ? await realpath(containedPath(project.projectRoot, input.reference)) : undefined;
  if (referencePath) {
    containedPath(await realpath(project.projectRoot), referencePath);
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extname(referencePath).toLowerCase())) {
      throw new Error('Choose a PNG, JPEG, or WebP reference image.');
    }
  }
  if (referencePath && (await stat(referencePath)).size > 32 * 1024 * 1024) throw new Error('Reference image exceeds 32 MB.');
  const referenceBytes = referencePath ? await readFile(referencePath) : undefined;
  const referenceHash = referenceBytes ? createHash('sha256').update(referenceBytes).digest('hex') : undefined;
  const seed = input.seed ?? 0;
  const newSeed = input.fresh && workflow.seed ? Math.floor(Math.random() * 2 ** 32) : seed;
  const { comfyEndpoint } = await getAIProviders();
  const shotPlan = mediaGenerationPlan(project, input.nodeId);
  const id = hash([input.nodeId, workflow.id, comfyEndpoint, prompt, referenceHash, newSeed, shotPlan, input.fresh ? randomUUID() : undefined]);
  return { id, workflow, prompt, referenceBytes, referencePath, newSeed, comfyEndpoint, shotPlan };
}

export async function inspectMediaJob(project: FilmProject, input: MediaJobInput) {
  const { id, workflow, prompt } = await prepareMediaJob(project, { ...input, fresh: false });
  const job = await readJson<MediaJob>(fileFor(project, id));
  const cached = job?.status === 'complete' && job.media &&
    await stat(containedPath(project.projectRoot, job.media)).then(file => file.isFile(), () => false);
  return {
    workflowName: workflow.name, prompt, reference: input.reference, seed: workflow.seed ? input.seed ?? 0 : undefined,
    cachedJob: cached ? job : undefined,
  };
}

export async function startMediaJob(project: FilmProject, input: MediaJobInput) {
  const { id, workflow, prompt, referenceBytes, referencePath, newSeed, comfyEndpoint, shotPlan } = await prepareMediaJob(project, input);
  const path = fileFor(project, id);
  const existingPending = pending.get(path);
  if (existingPending) {
    const result = await existingPending;
    if (result) return result;
  }
  const run = (async (): Promise<MediaJob> => {
    const existing = await readJson<MediaJob>(path);
    if (existing && existing.status !== 'failed') {
      if (existing.status !== 'complete' || (existing.media &&
        await stat(containedPath(project.projectRoot, existing.media)).then((file) => file.isFile(), () => false))) {
        return existing;
      }
    }
    const job: MediaJob = { id, nodeId: input.nodeId, workflowId: workflow.id, prompt,
      reference: input.reference, seed: workflow.seed ? newSeed : undefined, status: 'preparing', startedAt: Date.now(), endpoint: comfyEndpoint, shotPlan };
    await writeJson(path, job);
    const comfy = await client(job.endpoint);
    const graph = structuredClone(workflow.workflow);
    const set = (map: z.infer<typeof binding>, value: unknown) => { graph[map.nodeId].inputs[map.input] = value; };
    try {
      set(workflow.prompt, prompt);
      if (workflow.seed) set(workflow.seed, newSeed);
      if (workflow.reference && referenceBytes && referencePath) {
        const filename = await comfy.uploadImage(new Blob([new Uint8Array(referenceBytes)]), id + extname(referencePath));
        set(workflow.reference, filename);
      }
      job.status = 'submitting';
      await writeJson(path, job);
      job.promptId = await comfy.submit(graph, randomUUID());
      job.status = 'waiting';
    } catch (error) {
      if (job.status !== 'submitting') job.status = 'failed';
      job.error = job.status === 'submitting'
        ? 'Submission status is unknown. Check the ComfyUI queue before starting another job.'
        : error instanceof Error ? error.message : 'Could not prepare the request.';
    }
    await writeJson(path, job);
    return job;
  })();
  pending.set(path, run);
  try { return await run; }
  finally { pending.delete(path); }
}

export async function listMediaJobs(project: FilmProject) {
  const root = directory(project);
  const files = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const jobs = await Promise.all(files.filter((file) => /^job-[a-f0-9]{64}\.json$/.test(file))
    .map((file) => readJson<MediaJob>(join(root, file))));
  return jobs.filter((job): job is MediaJob => !!job)
    .sort((left, right) => right.startedAt - left.startedAt);
}

export async function latestMediaJob(project: FilmProject, nodeId: string) {
  return (await listMediaJobs(project)).find(job => job.nodeId === nodeId);
}

export async function requestJobCancellation(project: FilmProject, id: string) {
  const path = fileFor(project, id);
  while (pending.has(path)) await pending.get(path);
  const write = (async () => {
    const job = await readJson<MediaJob>(path);
    if (!job || job.status !== 'waiting') return job;
    job.cancellationRequested = true;
    await writeJson(path, job);
    return job;
  })();
  pending.set(path, write);
  try { return await write; }
  finally { pending.delete(path); }
}

export async function getMediaJob(project: FilmProject, id: string) {
  const path = fileFor(project, id);
  const current = pending.get(path);
  if (current) {
    const job = await current;
    if (!job) throw Object.assign(new Error('Generation job not found.'), { statusCode: 404 });
    return job;
  }
  const poll = (async () => {
    const job = await readJson<MediaJob>(path);
    if (job?.status === 'preparing') {
      job.status = 'failed';
      job.error = 'The service restarted before this job was submitted. Generate again to retry.';
      await writeJson(path, job);
    }
    if (!job?.promptId || job.status !== 'waiting') return job;
    const workflow = (await listWorkflows(project)).find((item) => item?.id === job.workflowId);
    if (!workflow) return job;
    const comfy = await client(job.endpoint);
    const result = await comfy.history(job.promptId);
    if (!result) {
      job.phase = await comfy.queuePosition(job.promptId);
      return job;
    }
    if (result.status.status_str === 'error') {
      job.status = 'failed';
      job.error = 'ComfyUI could not complete this workflow.';
    } else if (result.status.completed) {
      const outputs = result.outputs[workflow.outputNodeId] ?? {};
      const candidates = Object.values(outputs).flatMap((value) => Array.isArray(value) ? value : []);
      const extensions = workflow.kind === 'image' ? ['.png', '.webp', '.jpg', '.jpeg'] : ['.mp4', '.webm', '.mov'];
      const output = candidates.find((candidate) => candidate?.type === 'output' &&
        typeof candidate.filename === 'string' && extensions.includes(extname(candidate.filename).toLowerCase()));
      if (!output) {
        job.status = 'failed';
        job.error = 'The mapped output node did not produce a supported file.';
      } else {
        const response = await comfy.view(output);
        if (!response.body) throw new Error('ComfyUI returned an empty download.');
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          size += chunk.byteLength;
          if (size > 256 * 1024 * 1024) throw new Error('Generated file exceeds 256 MB.');
          chunks.push(chunk);
        }
        if (!size) throw new Error('ComfyUI returned an empty download.');
        const bytes = Buffer.concat(chunks);
        const relative = 'assets/generated/' + id + extname(basename(output.filename)).toLowerCase();
        const destination = containedPath(project.projectRoot, relative);
        await mkdir(join(project.projectRoot, 'assets', 'generated'), { recursive: true });
        containedPath(await realpath(project.projectRoot), await realpath(join(project.projectRoot, 'assets', 'generated')));
        const staging = destination + '.' + randomUUID();
        await writeFile(staging, bytes, { flag: 'wx' });
        await rename(staging, destination);
        job.media = relative;
        job.status = 'complete';
      }
    }
    await writeJson(path, job);
    return job;
  })();
  // Poll and submit each persist a single transition for a job.
  const entry = poll.then((job) => {
    if (!job) throw Object.assign(new Error('Generation job not found.'), { statusCode: 404 });
    return job;
  });
  pending.set(path, entry);
  try { return await entry; }
  finally { pending.delete(path); }
}
