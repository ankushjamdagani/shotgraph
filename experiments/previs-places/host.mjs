import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const THREE_BUILD_DIR = path.resolve(REPO_ROOT, 'node_modules/three/build');
const THREE_ADDONS_DIR = path.resolve(REPO_ROOT, 'node_modules/three/examples/jsm');

export const DEFAULT_TIMEOUT_MS = 120_000;

export function safeResolveInside(baseDir, relPath) {
  const cleaned = relPath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function mimeTypeFor(filePath) {
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

export function defaultHtmlBody(entryScript = '/page.js') {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<link rel="icon" href="data:,">
<script type="importmap">
{
  "imports": {
    "three": "/three/three.module.js",
    "three/addons/": "/addons/",
    "kit": "/kit.js"
  }
}
</script>
</head>
<body>
<script type="module" src="${entryScript}"></script>
</body>
</html>`;
}

/**
 * Launch headless Chromium, serve only mapped routes (blocking all other network),
 * collect console/page errors, enforce an overall timeout, and run `task(page, errors)`.
 */
export async function runHostedPage({
  entryScript = '/page.js',
  htmlBody = null,
  extraRoutes = null,
  placeDir = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  viewport = { width: 1280, height: 720 },
  task,
}) {
  const errors = [];
  let browser = null;
  let timeoutId = null;

  const timedOutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(async () => {
      if (browser) {
        try { await browser.close(); } catch {}
      }
      reject(new Error(`Browser host timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    timeoutId.unref?.();
  });

  const html = htmlBody ?? defaultHtmlBody(entryScript);
  const resolvedPlaceDir = placeDir ? path.resolve(placeDir) : null;

  const runPromise = (async () => {
    const launchArgs = process.platform === 'darwin'
      ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']
      : [];

    browser = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      args: launchArgs,
    });

    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport,
      deviceScaleFactor: 1,
    });

    await context.route('**/*', async (route) => {
      const urlStr = route.request().url();
      let parsed;
      try {
        parsed = new URL(urlStr);
      } catch {
        errors.push(`Blocked invalid URL: ${urlStr}`);
        return route.abort();
      }

      if (parsed.origin !== 'http://world.test') {
        errors.push(`Blocked external request: ${urlStr}`);
        return route.abort();
      }

      const p = parsed.pathname;

      if (p === '/' || p === '/index.html') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      }

      if (extraRoutes && Object.prototype.hasOwnProperty.call(extraRoutes, p)) {
        const entry = extraRoutes[p];
        if (entry && entry.body !== undefined) {
          return route.fulfill({
            status: 200,
            contentType: entry.contentType || 'application/octet-stream',
            body: entry.body,
          });
        }
      }

      if (p === '/page.js' || p === '/placePage.js' || p === '/mergeZone.js' || p === '/environment.js' || p === '/shot.js' || p === '/kit.js' || p === '/describe.js') {
        const filePath = path.join(__dirname, p.slice(1));
        if (!fs.existsSync(filePath)) {
          errors.push(`Missing ${p.slice(1)} for request: ${urlStr}`);
          return route.abort();
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: fs.readFileSync(filePath),
        });
      }

      if (resolvedPlaceDir && p === '/place/manifest.json') {
        const manifestPath = path.join(resolvedPlaceDir, 'manifest.json');
        if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json; charset=utf-8',
            body: fs.readFileSync(manifestPath),
          });
        }
      }

      if (resolvedPlaceDir && p.startsWith('/place/zones/')) {
        const rel = p.slice('/place/'.length);
        const resolved = safeResolveInside(resolvedPlaceDir, rel);
        if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fs.readFileSync(resolved),
          });
        }
      }

      if (p.startsWith('/three/')) {
        const resolved = safeResolveInside(THREE_BUILD_DIR, p.slice('/three/'.length));
        if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fs.readFileSync(resolved),
          });
        }
      }

      if (p.startsWith('/addons/')) {
        const resolved = safeResolveInside(THREE_ADDONS_DIR, p.slice('/addons/'.length));
        if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fs.readFileSync(resolved),
          });
        }
      }

      errors.push(`Blocked unmapped request: ${urlStr}`);
      return route.abort();
    });

    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto('http://world.test/index.html', { waitUntil: 'domcontentloaded' });
    return await task(page, errors);
  })();

  try {
    return await Promise.race([runPromise, timedOutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (browser) {
      try { await browser.close(); } catch {}
    }
  }
}
