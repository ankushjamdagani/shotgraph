import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { ComfyClient } from './comfyClient.js';
import { atomicWrite } from './fileSafety.js';

const settingsSchema = z.object({ comfyEndpoint: z.string().url() }).strict();
const studioHome = () => process.env.STUDIO_HOME || join(homedir(), '.studio');
const defaultEndpoint = 'http://127.0.0.1:8188';

export async function getAIProviders() {
  const override = process.env.STUDIO_COMFYUI_URL;
  if (override) return { comfyEndpoint: override, managedByEnvironment: true };
  const raw = await readFile(join(studioHome(), 'ai-providers.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  });
  if (raw === undefined) return { comfyEndpoint: defaultEndpoint, managedByEnvironment: false };
  try {
    const saved = settingsSchema.parse(JSON.parse(raw));
    new ComfyClient(saved.comfyEndpoint);
    return { ...saved, managedByEnvironment: false };
  } catch {
    return {
      comfyEndpoint: defaultEndpoint,
      managedByEnvironment: false,
      warning: 'The saved ComfyUI address could not be read. Connect and save to replace it with a verified address.',
    };
  }
}

export async function connectComfyProvider(endpoint: string, signal?: AbortSignal) {
  const configuration = await getAIProviders();
  const target = configuration.managedByEnvironment ? configuration.comfyEndpoint : endpoint;
  const nodes = await new ComfyClient(target).inspect(signal);
  if (!Object.keys(nodes).length) throw new Error('ComfyUI did not return any installed nodes.');
  if (!configuration.managedByEnvironment) {
    await mkdir(studioHome(), { recursive: true, mode: 0o700 });
    await atomicWrite(join(studioHome(), 'ai-providers.json'), JSON.stringify({ comfyEndpoint: target }));
  }
  return { comfyEndpoint: target, managedByEnvironment: configuration.managedByEnvironment, nodeCount: Object.keys(nodes).length };
}
