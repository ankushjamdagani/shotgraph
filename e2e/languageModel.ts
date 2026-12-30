import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Answers for the local language model (Ollama), which a node uses when its `modelEngine` is `ollama`, and for Codex (`e2e/bin/codex`). */
export async function fakeLanguageModel(port: number, answer: (prompt: string) => object | Promise<object>) {
  const prompts: string[] = [], images: string[][] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('Content-Type', 'application/json');
    if (req.url !== '/api/generate') return res.end(JSON.stringify({ models: [{ name: 'qwen3:4b' }] }));
    const { prompt, images: sent = [] } = JSON.parse(body) as { prompt: string; images?: string[] };
    prompts.push(prompt);
    images.push(sent);
    try {
      res.end(JSON.stringify({ model: 'fake', response: JSON.stringify(await answer(prompt)) }));
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(error) }));
    }
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return {
    prompts, images, port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

/** Alice walks through the yard, seen from the front. */
export const aliceWalks = {
  objects: [{
    name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [-1, 0.85, 1], facingDeg: 0,
    motion: [{ at: 0, position: [-1, 0.85, 1] }, { at: 1, position: [1, 0.85, 1] }],
  }],
  camera: { subjects: ['Alice'], angle: 'eye', side: 'front' },
  needsFromSet: [],
};
