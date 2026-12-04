import { mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { atomicWrite } from './fileSafety.js';

const media = z.enum(['Text', 'Image', 'Video', 'Voice', 'Sound effects', 'Music']);
const modelKey = z.string().regex(/^(engine:(antigravity-cli|codex-cli|claude-cli|ollama)|workflow:[a-f0-9]{64})$/);
const access = z.object({ enabled: z.boolean(), allowed: z.array(media).max(6) }).strict();
const ollamaTag = z.string().min(1).max(200).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/);
const schema = z.object({ ollamaModel: ollamaTag.optional(), models: z.record(modelKey, access), defaults: z.record(media, modelKey) }).strict();
export const providerPreferencePatch = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ollama'), model: ollamaTag.nullable() }).strict(),
  z.object({ kind: z.literal('access'), id: modelKey, access }).strict(),
  z.object({ kind: z.literal('default'), media, id: modelKey.nullable() }).strict(),
]);
type Preferences = z.infer<typeof schema>;

function matchesMedia(id: string, output: z.infer<typeof media>) {
  return id.startsWith('engine:') ? output === 'Text' : output === 'Image' || output === 'Video';
}
const home = () => process.env.STUDIO_HOME || join(homedir(), '.studio');
const file = () => join(home(), 'provider-preferences.json');
let pending: Promise<unknown> = Promise.resolve();

export async function getProviderPreferences(): Promise<Preferences> {
  try {
    return schema.parse(JSON.parse(await readFile(file(), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { models: {}, defaults: {} };
    throw error;
  }
}

export function patchProviderPreferences(patch: z.infer<typeof providerPreferencePatch>) {
  const update = pending.then(async () => {
    const preferences = await getProviderPreferences();
    if (patch.kind === 'access' && !patch.access.allowed.every(output => matchesMedia(patch.id, output))
      || patch.kind === 'default' && patch.id && !matchesMedia(patch.id, patch.media)) {
      throw Object.assign(new Error('This model does not support that media type.'), { statusCode: 400 });
    }
    if (patch.kind === 'ollama') {
      if (patch.model) preferences.ollamaModel = patch.model;
      else delete preferences.ollamaModel;
    } else if (patch.kind === 'access') preferences.models[patch.id] = patch.access;
    else if (patch.id === null) delete preferences.defaults[patch.media];
    else preferences.defaults[patch.media] = patch.id;
    await mkdir(home(), { recursive: true, mode: 0o700 });
    await atomicWrite(file(), JSON.stringify(preferences));
    return preferences;
  });
  pending = update.catch(() => undefined);
  return update;
}

export async function requireProviderAccess(id: string, output: z.infer<typeof media>) {
  const access = (await getProviderPreferences()).models[id];
  if (access && (!access.enabled || !access.allowed.includes(output))) {
    throw Object.assign(new Error(`This model is disabled for ${output.toLowerCase()} in AI Providers.`), { statusCode: 403 });
  }
}
