import * as os from 'node:os';
import { describe, expect, it } from 'vitest';
import { sanitizeOutbound, scrubPaths } from '../../src/observability/redact.js';

describe('scrubPaths', () => {
  it('replaces the project root, the home dir and absolute local paths with [PATH]', () => {
    const home = os.homedir();
    expect(scrubPaths('see /work/My Film/assets/a.png now', '/work/My Film')).toBe('see [PATH] now');
    expect(scrubPaths(`open ${home}/Desktop/x.txt`)).toBe('open [PATH]');
    expect(scrubPaths('a /Users/x/project/frame.png b')).toBe('a [PATH] b');
    expect(scrubPaths('/home/bob/f /private/var/t /tmp/z /var/folders/q')).toBe('[PATH] [PATH] [PATH] [PATH]');
    expect(scrubPaths('win C:\\Users\\bob\\file.png and d:/data/x')).toBe('win [PATH] and [PATH]');
    expect(scrubPaths('img file:///Users/x/a.png and file:///tmp/b.png')).toBe('img [PATH] and [PATH]');
    expect(scrubPaths('FILE://localhost/home/bob/c.txt')).toBe('[PATH]');
    expect(scrubPaths('file:///work/proj/d.png', '/work/proj')).toBe('[PATH]');
    expect(scrubPaths('file:///C:/Users/bob/e.png')).toBe('[PATH]');
  });

  it('leaves URLs, relative paths and other absolute paths alone', () => {
    expect(scrubPaths('http://localhost:3300/tmp/x and https://h.test/Users/y')).toBe('http://localhost:3300/tmp/x and https://h.test/Users/y');
    expect(scrubPaths('assets/frame.png and /api/public/scores and 16:9')).toBe('assets/frame.png and /api/public/scores and 16:9');
    expect(scrubPaths('/Usersx/not-a-home')).toBe('/Usersx/not-a-home');
    expect(scrubPaths('file:///etc/hosts')).toBe('file:///etc/hosts');
  });
});

describe('sanitizeOutbound', () => {
  it('redacts, scrubs, truncates, then hashes in hashes mode', () => {
    expect(sanitizeOutbound('key sk-ABCDEFGHIJKLMNOPQRSTUV in /tmp/a', undefined, { env: {} })).toBe('key [REDACTED] in [PATH]');
    expect(sanitizeOutbound('x'.repeat(50), undefined, { env: {}, maxChars: 10 })).toBe('x'.repeat(10));
    const hashed = sanitizeOutbound('secret story', undefined, { env: { STUDIO_TRACE_PAYLOADS: 'hashes' } });
    expect(hashed).toMatch(/^sha256:[0-9a-f]{64}$/);
    // Hash is computed over the sanitized text, so the same story hashes identically regardless of paths.
    expect(sanitizeOutbound('at /tmp/a', undefined, { env: { STUDIO_TRACE_PAYLOADS: 'hashes' } }))
      .toBe(sanitizeOutbound('at /tmp/b', undefined, { env: { STUDIO_TRACE_PAYLOADS: 'hashes' } }));
  });
});
