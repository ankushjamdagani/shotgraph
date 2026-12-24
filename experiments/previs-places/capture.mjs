import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { FPS, FRAMES, makeShot } from './shot.js';
import { runHostedPage } from './host.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const MAX_WORLD_BYTES = 1024 * 1024;

function parseArgs(argv) {
  const args = {
    world: null,
    previs: null,
    place: null,
    site: null,
    detail: null,
    out: null,
    stills: false,
    clip: false,
    check: false,
    fast: false,
    standIns: false,
    seed: 1,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--world') args.world = argv[++i];
    else if (a === '--previs') args.previs = argv[++i];
    else if (a === '--place') args.place = argv[++i];
    else if (a === '--site') args.site = argv[++i];
    else if (a === '--detail') args.detail = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--seed') args.seed = Number(argv[++i]);
    else if (a === '--stills') args.stills = true;
    else if (a === '--clip') args.clip = true;
    else if (a === '--check') args.check = true;
    else if (a === '--fast') args.fast = true;
    else if (a === '--stand-ins') args.standIns = true;
    else throw new Error(`Unknown argument: ${a}`);
  }

  if (!args.out) throw new Error('Missing required --out <dir>');
  const modeCount = [args.world, args.previs, args.place].filter(Boolean).length;
  if (modeCount === 0) throw new Error('Must specify --world <file>, --previs <layout.json>, or --place <dir>');
  if (modeCount > 1) throw new Error('Cannot specify more than one of --world, --previs, --place');
  if ((args.world || args.previs) && !args.site) {
    throw new Error('--site <dir> is required with --world and --previs');
  }
  if (args.place && args.site) {
    throw new Error('Cannot specify --site with --place (place uses its own site.json)');
  }
  if (args.previs && !['blocking', 'staging', 'look'].includes(args.detail)) {
    throw new Error('--previs requires --detail <blocking|staging|look>');
  }
  if (!args.stills && !args.clip && !args.check && !args.standIns) {
    args.stills = true;
  }
  return args;
}

function stripCommentsPreservingLines(src) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (inSingle) {
      out += ch;
      if (ch === '\\') { out += next ?? ''; i += 2; continue; }
      if (ch === '\'') inSingle = false;
      i += 1;
    } else if (inDouble) {
      out += ch;
      if (ch === '\\') { out += next ?? ''; i += 2; continue; }
      if (ch === '"') inDouble = false;
      i += 1;
    } else if (inTemplate) {
      out += ch;
      if (ch === '\\') { out += next ?? ''; i += 2; continue; }
      if (ch === '`') inTemplate = false;
      i += 1;
    } else if (ch === '\'' || ch === '"' || ch === '`') {
      out += ch;
      if (ch === '\'') inSingle = true;
      else if (ch === '"') inDouble = true;
      else inTemplate = true;
      i += 1;
    } else if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function validateJsWorld(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_WORLD_BYTES) {
    throw new Error(`World file exceeds 1 MB limit (${stat.size} bytes): ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const clean = stripCommentsPreservingLines(raw);
  const lines = clean.split('\n');

  const forbidden = [
    { name: 'dynamic import()', re: /\bimport\s*\(/ },
    { name: 'fetch', re: /\bfetch\b/ },
    { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
    { name: 'WebSocket', re: /\bWebSocket\b/ },
    { name: 'Worker', re: /\bWorker\b/ },
    { name: 'eval', re: /\beval\b/ },
    { name: 'new Function', re: /\bnew\s+Function\b/ },
    { name: 'Date.now', re: /\bDate\.now\b/ },
    { name: 'performance.now', re: /\bperformance\.now\b/ },
    { name: 'Math.random', re: /\bMath\.random\b/ },
  ];

  const importRe = /^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    const line = lines[idx];

    for (const rule of forbidden) {
      if (rule.re.test(line)) {
        throw new Error(`Forbidden ${rule.name} on line ${lineNum} of ${filePath}`);
      }
    }

    const m = line.match(importRe);
    if (m) {
      const spec = m[1];
      const allowed = spec === 'three' || spec === 'kit' || spec.startsWith('three/addons/');
      if (!allowed) {
        throw new Error(`Forbidden import specifier "${spec}" on line ${lineNum} of ${filePath}`);
      }
    }
  }

  return raw;
}

async function bundlePrevis() {
  const cameraSplinePath = path.resolve(REPO_ROOT, 'client/src/utils/three/cameraSpline.ts');
  const result = await esbuild.build({
    stdin: {
      contents: `export { setupPrevisScene, configurePrevisRenderer, applyRehearsalBlocking, updatePrevisSubjectMarkers } from ${JSON.stringify(cameraSplinePath)};`,
      resolveDir: REPO_ROOT,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    external: ['three', 'three/addons/*'],
  });
  return result.outputFiles[0].text;
}

function runFfmpegSheet(imagePaths, outSheetPath) {
  return new Promise((resolve, reject) => {
    const args = ['-y'];
    for (const p of imagePaths) {
      args.push('-i', p);
    }
    const n = imagePaths.length;
    const scaleFilters = imagePaths.map((_, i) => `[${i}:v]scale=640:-1[v${i}]`).join(';');
    const concatInputs = imagePaths.map((_, i) => `[v${i}]`).join('');
    const rows = Math.ceil(n / 3);
    const filterComplex = `${scaleFilters};${concatInputs}concat=n=${n}:v=1:a=0,tile=3x${rows}`;
    args.push('-filter_complex', filterComplex, '-frames:v', '1', '-q:v', '3', outSheetPath);

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg sheet exited with code ${code}: ${stderr.slice(-500)}`));
    });
  });
}

async function renderClip(page, outVideoPath) {
  const args = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-framerate', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-crf', '16',
    '-movflags', '+faststart',
    outVideoPath,
  ];
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const closePromise = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg clip exited with code ${code}: ${stderr.slice(-500)}`));
    });
  });

  let frameCount = 0;
  for (let i = 0; i < FRAMES; i += 1) {
    const t = i / FPS;
    const dataUrl = await page.evaluate((timeSec) => window.renderTrackJpeg(timeSec, 0.92), t);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const buf = Buffer.from(base64, 'base64');
    frameCount += 1;
    if (!proc.stdin.write(buf)) {
      await new Promise((res) => proc.stdin.once('drain', res));
    }
  }
  proc.stdin.end();
  await closePromise;

  if (frameCount !== 192) {
    throw new Error(`Expected 192 frames for clip, got ${frameCount}`);
  }
  return frameCount;
}

function writeDataUrlPng(dataUrl, outPath) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  fs.writeFileSync(outPath, Buffer.from(base64, 'base64'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });

  const worldLabel = args.previs
    ? `${path.resolve(args.previs)} (${args.detail})`
    : args.place
      ? path.resolve(args.place)
      : path.resolve(args.world);

  let harnessConfig;
  const extraRoutes = {};
  let placeDir = null;

  try {
    const siteDir = args.place ? path.resolve(args.place) : path.resolve(args.site);
    const sitePath = path.join(siteDir, 'site.json');
    if (!fs.existsSync(sitePath)) {
      throw new Error(`Missing site.json in ${siteDir}`);
    }
    const site = JSON.parse(fs.readFileSync(sitePath, 'utf8'));
    const shot = makeShot(site);
    if (args.standIns && !shot.standIns) {
      throw new Error(`--stand-ins requested, but ${sitePath} has no standIns`);
    }

    if (args.previs) {
      const layoutPath = path.resolve(args.previs);
      const layout = JSON.parse(fs.readFileSync(layoutPath, 'utf8'));
      const previsBundleSource = await bundlePrevis();
      extraRoutes['/previs-bundle.js'] = {
        contentType: 'application/javascript; charset=utf-8',
        body: previsBundleSource,
      };
      harnessConfig = { mode: 'previs', layout, detailLevel: args.detail, site };
    } else if (args.place) {
      placeDir = path.resolve(args.place);
      const manifestPath = path.join(placeDir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        throw new Error(`Missing manifest.json in place: ${placeDir}`);
      }
      harnessConfig = { mode: 'place', site };
    } else {
      const worldPath = path.resolve(args.world);
      if (worldPath.endsWith('.js')) {
        const jsWorldSource = validateJsWorld(worldPath);
        extraRoutes['/world.js'] = {
          contentType: 'application/javascript; charset=utf-8',
          body: jsWorldSource,
        };
        harnessConfig = { mode: 'js', seed: args.seed, site };
      } else if (worldPath.endsWith('.json')) {
        const worldJson = JSON.parse(fs.readFileSync(worldPath, 'utf8'));
        harnessConfig = { mode: 'json', worldJson, seed: args.seed, site };
      } else {
        throw new Error(`Unsupported world extension (expected .js or .json): ${worldPath}`);
      }
    }

    await runHostedPage({
      entryScript: '/page.js',
      extraRoutes,
      placeDir,
      task: async (page, errors) => {
        await page.waitForFunction(() => typeof window.initHarness === 'function');
        await page.evaluate((cfg) => window.initHarness(cfg), harnessConfig);

        const metrics = await page.evaluate(() => window.collectMetrics());
        const frameMs = await page.evaluate((n) => window.benchmarkFrames(n), args.fast ? 5 : 30);

        let check = null;
        if (args.check) {
          check = await page.evaluate(() => window.runDeterminismCheck());
        }

        if (args.stills) {
          const sheetInputs = [];
          for (const name of Object.keys(shot.scouts)) {
            const dataUrl = await page.evaluate((n) => window.renderScoutPng(n), name);
            const outPath = path.join(outDir, `scout-${name}.png`);
            writeDataUrlPng(dataUrl, outPath);
            sheetInputs.push(outPath);
          }
          for (const t of shot.trackTimes) {
            const dataUrl = await page.evaluate((timeSec) => window.renderTrackPng(timeSec), t);
            const outPath = path.join(outDir, `track-${t.toFixed(2)}.png`);
            writeDataUrlPng(dataUrl, outPath);
            sheetInputs.push(outPath);
          }
          await runFfmpegSheet(sheetInputs, path.join(outDir, 'sheet.jpg'));
        }

        if (args.standIns) {
          const standInInputs = [];
          for (const name of Object.keys(shot.scouts)) {
            const dataUrl = await page.evaluate((n) => window.renderScoutStandInsPng(n), name);
            const outPath = path.join(outDir, `stand-in-scout-${name}.png`);
            writeDataUrlPng(dataUrl, outPath);
            standInInputs.push(outPath);
          }
          for (const t of shot.trackTimes) {
            const dataUrl = await page.evaluate((timeSec) => window.renderTrackStandInsPng(timeSec), t);
            const outPath = path.join(outDir, `stand-in-track-${t.toFixed(2)}.png`);
            writeDataUrlPng(dataUrl, outPath);
            standInInputs.push(outPath);
          }
          await runFfmpegSheet(standInInputs, path.join(outDir, 'stand-ins.jpg'));
        }

        let clipFrames = null;
        if (args.clip) {
          clipFrames = await renderClip(page, path.join(outDir, 'track.mp4'));
        }

        const report = {
          world: worldLabel,
          ok: errors.length === 0,
          errors,
          renderer: metrics.renderer,
          triangles: metrics.triangles,
          drawCalls: metrics.drawCalls,
          textures: metrics.textures,
          geometries: metrics.geometries,
          objects: metrics.objects,
          lights: metrics.lights,
          ids: metrics.ids,
          missingIds: metrics.missingIds,
          duplicateIds: metrics.duplicateIds,
          boundsBelowGround: metrics.boundsBelowGround,
          buildMs: Number(metrics.buildMs.toFixed(2)),
          frameMs: Number(frameMs.toFixed(2)),
          check,
        };
        if (metrics.disabledShadowLights > 0) {
          report.disabledShadowLights = metrics.disabledShadowLights;
        }
        if (clipFrames !== null) {
          report.clipFrames = clipFrames;
        }

        fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));

        const checkStr = check
          ? (check.identical ? 'identical' : `maxDiff=${check.maxChannelDiff}`)
          : 'skipped';
        console.log(
          `ok=${report.ok} renderer="${report.renderer}" tris=${report.triangles} calls=${report.drawCalls} ` +
          `build=${report.buildMs}ms frame=${report.frameMs}ms ids=${report.ids.length} missing=${report.missingIds.length} ` +
          `errors=${report.errors.length} check=${checkStr}`
        );

        if (!report.ok) {
          process.exitCode = 1;
        }
      },
    });
  } catch (err) {
    const errReport = {
      world: worldLabel,
      ok: false,
      errors: [],
      message: err?.message || String(err),
      stack: err?.stack || '',
    };
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(errReport, null, 2));
    console.error(`FAILED: ${errReport.message}`);
    process.exitCode = 1;
  }
}

main();
