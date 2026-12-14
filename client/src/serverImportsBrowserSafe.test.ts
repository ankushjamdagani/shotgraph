import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The client bundles some server/src modules directly. Any runtime import chain from the client
// into a module that loads a Node built-in crashes the app in the browser ("externalized for
// browser compatibility"), and type-checks and unit tests do not notice. Walk the chain.

const clientRoot = path.resolve(__dirname);
const NODE_BUILTIN = /^(node:|fs$|fs\/|path$|crypto$|child_process$|os$|stream$|url$|util$|zlib$|http$|https$|net$)/;
const IMPORT_RE = /^\s*(import|export)\s+(?!type\b)([^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

function runtimeSpecifiers(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const specs: string[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const clause = match[2] ?? '';
    // `import { type A, type B } from` is type-only too.
    const braces = clause.match(/\{([^}]*)\}/);
    if (braces && !clause.replace(braces[0], '').trim().replace(/from$/, '').trim()) {
      const parts = braces[1].split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0 && parts.every((p) => p.startsWith('type '))) continue;
    }
    specs.push(match[3]);
  }
  return specs;
}

function resolveTs(from: string, spec: string): string | null {
  const base = path.resolve(path.dirname(from), spec.replace(/\.js$/, ''));
  for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

describe('client bundle', () => {
  it('reaches no Node built-in through server modules', () => {
    const offenders: string[] = [];
    const seen = new Set<string>();
    const stack: Array<{ file: string; chain: string[] }> = walk(clientRoot).map((file) => ({ file, chain: [file] }));
    while (stack.length > 0) {
      const { file, chain } = stack.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const spec of runtimeSpecifiers(file)) {
        if (NODE_BUILTIN.test(spec)) {
          if (file.includes(`${path.sep}server${path.sep}src${path.sep}`)) {
            offenders.push([...chain, spec].map((p) => path.relative(path.resolve(clientRoot, '../..'), p)).join(' -> '));
          }
          continue;
        }
        if (!spec.startsWith('.')) continue;
        const next = resolveTs(file, spec);
        if (next && !seen.has(next)) stack.push({ file: next, chain: [...chain, next] });
      }
    }
    expect(offenders).toEqual([]);
  });
});
