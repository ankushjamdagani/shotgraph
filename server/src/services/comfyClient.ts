import { z } from 'zod';

const pathPart = z.string().min(1).max(255).refine(
  (value) => value !== '.' && value !== '..' && !/[\\/\u0000-\u001f]/.test(value),
  'Invalid ComfyUI file path',
);
const outputSchema = z.object({
  filename: pathPart,
  subfolder: z.string().default('').refine(
    (value) => value === '' || value.split('/').every((part) => pathPart.safeParse(part).success),
    'Invalid ComfyUI output folder',
  ),
  type: z.literal('output'),
});
export type ComfyOutput = z.infer<typeof outputSchema>;

/** ComfyUI answered, and said no. */
export class ComfyRefusal extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export class ComfyClient {
  private readonly origin: string;

  constructor(endpoint = 'http://127.0.0.1:8188') {
    const url = new URL(endpoint);
    if (
      url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash
    ) {
      throw new Error('Use a loopback ComfyUI URL such as http://127.0.0.1:8188.');
    }
    this.origin = url.origin;
  }

  private async request(path: string, init: RequestInit = {}) {
    const timeout = AbortSignal.timeout(30_000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const response = await fetch(this.origin + path, { ...init, signal, redirect: 'error' });
    if (!response.ok) {
      throw new ComfyRefusal(`ComfyUI returned HTTP ${response.status} for ${path.split('?')[0]}.`, response.status);
    }
    return response;
  }

  async inspect(signal?: AbortSignal) {
    const response = await this.request('/object_info', { signal });
    return z.record(z.unknown()).parse(await response.json());
  }

  async uploadInput(file: Blob, filename: string, signal?: AbortSignal) {
    const form = new FormData();
    form.set('image', file, pathPart.parse(filename));
    form.set('type', 'input');
    form.set('overwrite', 'false');
    const response = await this.request('/upload/image', { method: 'POST', body: form, signal });
    const uploaded = z.object({
      name: pathPart,
      subfolder: z.literal('').default(''),
      type: z.literal('input'),
    }).parse(await response.json());
    return uploaded.name;
  }

  async submit(workflow: Record<string, unknown>, clientId: string, signal?: AbortSignal) {
    const response = await this.request('/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: clientId }),
      signal,
    });
    return z.object({ prompt_id: z.string().uuid() }).parse(await response.json()).prompt_id;
  }

  async queuePosition(promptId: string, signal?: AbortSignal) {
    const response = await this.request('/queue', { signal });
    const queue = z.object({
      queue_running: z.array(z.array(z.unknown())),
      queue_pending: z.array(z.array(z.unknown())),
    }).parse(await response.json());
    if (queue.queue_running.some((entry) => entry[1] === promptId)) return 'running';
    if (queue.queue_pending.some((entry) => entry[1] === promptId)) return 'queued';
    return 'unknown';
  }

  async history(promptId: string, signal?: AbortSignal) {
    const response = await this.request('/history/' + z.string().uuid().parse(promptId), { signal });
    return z.record(z.object({
      status: z.object({ status_str: z.string(), completed: z.boolean() }),
      outputs: z.record(z.record(z.unknown())).default({}),
    })).parse(await response.json())[promptId];
  }

  async view(output: ComfyOutput, signal?: AbortSignal) {
    const query = new URLSearchParams(outputSchema.parse(output));
    return this.request('/view?' + query.toString(), { signal });
  }
}
