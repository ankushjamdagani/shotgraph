import { planBoxes } from './planBoxes.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractPlaceInput } from './planInput.mjs';
import { checkPlan } from './planCheck.mjs';
import { buildSiteArtifacts } from './planSite.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function cmdInput(args) {
  const projectPath = args[0];
  if (!projectPath || projectPath.startsWith('-')) {
    throw new Error('Usage: plan.mjs input <project.json> --places <id,id> --out <dir>');
  }
  let placesArg = null;
  let outDir = null;
  for (let i = 1; i < args.length; i += 1) {
    if (args[i] === '--places') placesArg = args[++i];
    else if (args[i] === '--out') outDir = args[++i];
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  if (!placesArg) throw new Error('Missing --places <id,id>');
  if (!outDir) throw new Error('Missing --out <dir>');

  const placeIds = placesArg.split(',').map((s) => s.trim()).filter(Boolean);
  const project = readJson(path.resolve(projectPath));
  const input = extractPlaceInput(project, placeIds);

  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });
  fs.writeFileSync(path.join(absOut, 'input.json'), JSON.stringify(input, null, 2) + '\n');
}

function runCheck(dir) {
  const absDir = path.resolve(dir);
  const input = readJson(path.join(absDir, 'input.json'));
  const plan = readJson(path.join(absDir, 'plan.json'));
  const problems = checkPlan(input, plan);
  fs.writeFileSync(path.join(absDir, 'problems.json'), JSON.stringify(problems, null, 2) + '\n');
  for (const p of problems) {
    console.log(p.message);
  }
  return { input, plan, problems };
}

function cmdCheck(args) {
  const dir = args[0];
  if (!dir) throw new Error('Usage: plan.mjs check <dir>');
  const { problems } = runCheck(dir);
  if (problems.length > 0) {
    process.exitCode = 1;
  }
}

function cmdSite(args) {
  const [dir, name] = args;
  if (!dir || !name) throw new Error('Usage: plan.mjs site <dir> <name>');
  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(name)) {
    throw new Error(`Invalid site name "${name}"`);
  }
  const { input, plan, problems } = runCheck(dir);
  if (problems.length > 0) {
    process.exitCode = 1;
    return;
  }

  const { site, brief } = buildSiteArtifacts(input, plan);
  const siteDir = path.join(__dirname, 'sites', name);
  fs.mkdirSync(siteDir, { recursive: true });
  fs.writeFileSync(path.join(siteDir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  fs.writeFileSync(path.join(siteDir, 'input.json'), JSON.stringify(input, null, 2) + '\n');
  fs.writeFileSync(path.join(siteDir, 'brief.md'), brief);
  fs.writeFileSync(path.join(siteDir, 'site.json'), JSON.stringify(site, null, 2) + '\n');
}

function cmdBoxes(args) {
  const [dir, out] = args;
  if (!dir || !out) throw new Error('Usage: plan.mjs boxes <dir> <world.json>');
  const { plan, problems } = runCheck(dir);
  if (problems.length > 0) {
    process.exitCode = 1;
    return;
  }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(path.resolve(out), JSON.stringify(planBoxes(plan)) + '\n');
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'input') cmdInput(rest);
  else if (cmd === 'check') cmdCheck(rest);
  else if (cmd === 'site') cmdSite(rest);
  else if (cmd === 'boxes') cmdBoxes(rest);
  else {
    throw new Error('Usage: plan.mjs <input|check|site|boxes> ...');
  }
}

try {
  main();
} catch (err) {
  console.error(err?.message || String(err));
  process.exitCode = 1;
}
