import fs from 'node:fs';
import path from 'node:path';
import { runHostedPage } from './host.mjs';
import {
  assertValidCost,
  assertZoneId,
  atomicWriteFile,
  BUDGET,
  checkBudget,
  commitBakedFiles,
  computeZoneSourceHash,
  importPlace,
  lockZone,
  readSite,
  readSource,
  resolveZoneGlbPath,
  sha256Hex,
  stableStringify,
  sumZoneCosts,
  unlockZone,
  validateAndPrepareProposal,
  validateEnvironment,
  validatePartialBakePreconditions,
} from './placeStore.mjs';

function writeDataUrlPng(dataUrl, outPath) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  atomicWriteFile(outPath, Buffer.from(base64, 'base64'));
}

function assertFiniteBounds(label, bounds) {
  if (
    !bounds ||
    !Array.isArray(bounds.min) ||
    !Array.isArray(bounds.max) ||
    bounds.min.length !== 3 ||
    bounds.max.length !== 3
  ) {
    throw new Error(`Missing bounds for ${label}`);
  }
  for (let i = 0; i < 3; i += 1) {
    if (!Number.isFinite(bounds.min[i]) || !Number.isFinite(bounds.max[i])) {
      throw new Error(`Non-finite bounds for ${label}`);
    }
  }
}

function checkBoundsLimit(zoneId, oldBounds, newBounds, maxExtend = 0.5) {
  assertFiniteBounds(`old zone "${zoneId}"`, oldBounds);
  assertFiniteBounds(`new zone "${zoneId}"`, newBounds);
  const axes = ['x', 'y', 'z'];
  for (let i = 0; i < 3; i += 1) {
    if (newBounds.min[i] < oldBounds.min[i] - maxExtend) {
      throw new Error(
        `Zone "${zoneId}" bounds min.${axes[i]} (${newBounds.min[i].toFixed(3)}) extends more than ${maxExtend}m beyond old bounds (${oldBounds.min[i].toFixed(3)})`
      );
    }
    if (newBounds.max[i] > oldBounds.max[i] + maxExtend) {
      throw new Error(
        `Zone "${zoneId}" bounds max.${axes[i]} (${newBounds.max[i].toFixed(3)}) extends more than ${maxExtend}m beyond old bounds (${oldBounds.max[i].toFixed(3)})`
      );
    }
  }
}

async function runBake(placeDir, { onlyZones = null, sourceDocOverride = null, oldBoundsByZone = null, sourceContentToWrite = null, enforceBudget = false } = {}) {
  const resolvedPlace = path.resolve(placeDir);
  const sourceDoc = sourceDocOverride ?? readSource(resolvedPlace).doc;
  const { site, hash: siteHash } = readSite(resolvedPlace);
  const environment = validateEnvironment(sourceDoc.environment);
  const nodes = Array.isArray(sourceDoc.nodes) ? sourceDoc.nodes : [];
  const allZoneIds = nodes.map((n) => assertZoneId(n?.id));
  const seed = sourceDoc.seed ?? 1;

  const isPartial = Array.isArray(onlyZones) && onlyZones.length > 0;
  const expectedIds = isPartial ? onlyZones : allZoneIds;
  let oldManifest = null;
  const manifestPath = path.join(resolvedPlace, 'manifest.json');

  if (isPartial) {
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Cannot partially bake without existing manifest.json in ${resolvedPlace}`);
    }
    oldManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    validatePartialBakePreconditions(sourceDoc, oldManifest, onlyZones, siteHash);
    // Validate all kept zones (and target zones if enforceBudget) have complete finite costs
    sumZoneCosts(oldManifest, { onlyZones: enforceBudget ? null : onlyZones });
  }

  const baked = await runHostedPage({
    entryScript: '/placePage.js',
    task: async (page, errors) => {
      await page.waitForFunction(() => typeof window.bakePlace === 'function');
      const res = await page.evaluate(
        (cfg) => window.bakePlace(cfg),
        { sourceJson: sourceDoc, seed, onlyZones, site }
      );
      if (errors.length > 0) {
        throw new Error(`Browser error during bake: ${errors[0]}`);
      }
      return res;
    },
  });

  // Verify returned zone ids equal the requested ones, once each, before anything is written
  const returnedIds = baked.zones.map((z) => z.id);
  const expectedSet = new Set(expectedIds);
  const seenReturned = new Set();
  for (const id of returnedIds) {
    assertZoneId(id);
    if (seenReturned.has(id)) {
      throw new Error(`Browser returned duplicate baked zone "${id}"`);
    }
    if (!expectedSet.has(id)) {
      throw new Error(`Browser returned unexpected baked zone "${id}"`);
    }
    seenReturned.add(id);
  }
  for (const id of expectedIds) {
    if (!seenReturned.has(id)) {
      throw new Error(`Browser did not return requested baked zone "${id}"`);
    }
  }

  // On partial bake, fail if any other zone's shadow setting changed
  if (isPartial && oldManifest) {
    const onlySet = new Set(onlyZones);
    const oldLightsByZone = new Map();
    for (const l of oldManifest.lights || []) {
      if (!oldLightsByZone.has(l.zone)) oldLightsByZone.set(l.zone, []);
      oldLightsByZone.get(l.zone).push(!!l.castShadow);
    }
    for (const zId of allZoneIds) {
      if (onlySet.has(zId)) continue;
      const prevShadows = oldLightsByZone.get(zId) || [];
      const nextShadows = baked.shadowStatesByZone?.[zId] || [];
      if (
        prevShadows.length !== nextShadows.length ||
        prevShadows.some((v, idx) => v !== nextShadows[idx])
      ) {
        throw new Error(`Partial bake would change light shadow setting in another zone "${zId}"`);
      }
    }
  }

  if (oldBoundsByZone) {
    for (const bz of baked.zones) {
      checkBoundsLimit(bz.id, oldBoundsByZone[bz.id], bz.structure.bounds, 0.5);
    }
  }

  const glbWrites = [];
  const bakedMap = new Map();
  for (const bz of baked.zones) {
    resolveZoneGlbPath(resolvedPlace, bz.id);
    const glbBuf = Buffer.from(bz.glbBase64, 'base64');
    const relFile = `zones/${bz.id}.glb`;
    glbWrites.push({ zoneId: bz.id, buffer: glbBuf });

    const entry = {
      id: bz.id,
      file: relFile,
      sha256: sha256Hex(glbBuf),
      sourceHash: computeZoneSourceHash(sourceDoc, bz.id),
      bytes: glbBuf.length,
      draws: bz.structure.draws,
      triangles: bz.structure.triangles,
      meshes: bz.structure.meshes,
      instances: bz.structure.instances,
      cost: {
        draws: bz.structure.draws,
        triangles: bz.structure.triangles,
        bytes: glbBuf.length,
        lights: bz.lights.length,
      },
      bounds: bz.structure.bounds,
      objects: bz.structure.objects,
    };
    bakedMap.set(bz.id, { entry, lights: bz.lights, materials: bz.materials });
  }

  const oldZoneMap = oldManifest ? new Map((oldManifest.zones || []).map((z) => [z.id, z])) : new Map();
  const oldLightsByZone = new Map();
  if (oldManifest && Array.isArray(oldManifest.lights)) {
    for (const l of oldManifest.lights) {
      if (!oldLightsByZone.has(l.zone)) oldLightsByZone.set(l.zone, []);
      oldLightsByZone.get(l.zone).push(l);
    }
  }

  const zones = [];
  const lights = [];
  const materials = Object.create(null);

  for (const zId of allZoneIds) {
    if (bakedMap.has(zId)) {
      const b = bakedMap.get(zId);
      zones.push(b.entry);
      lights.push(...b.lights);
      materials[zId] = b.materials;
    } else {
      zones.push(oldZoneMap.get(zId));
      lights.push(...(oldLightsByZone.get(zId) || []));
      if (oldManifest?.materials && Object.prototype.hasOwnProperty.call(oldManifest.materials, zId)) {
        materials[zId] = oldManifest.materials[zId];
      }
    }
  }

  const totalCost = {
    draws: zones.reduce((s, z) => s + (z.cost?.draws ?? z.draws ?? 0), 0),
    triangles: zones.reduce((s, z) => s + (z.cost?.triangles ?? z.triangles ?? 0), 0),
    bytes: zones.reduce((s, z) => s + (z.cost?.bytes ?? z.bytes ?? 0), 0),
    lights: lights.length,
  };

  let prevTotalCost = null;
  let zoneContext = null;
  if (enforceBudget && isPartial && onlyZones.length === 1) {
    const zId = onlyZones[0];
    const oldEntry = oldZoneMap.get(zId);
    const newEntry = zones.find((z) => z.id === zId);
    prevTotalCost = sumZoneCosts(oldManifest);
    zoneContext = {
      zoneId: zId,
      oldZoneCost: assertValidCost(oldEntry?.cost, zId),
      newZoneCost: newEntry?.cost,
    };
  }

  const budgetCheck = checkBudget(totalCost, prevTotalCost, zoneContext);
  if (enforceBudget && !budgetCheck.ok) {
    throw new Error(`Budget exceeded: ${budgetCheck.violations.join('; ')}`);
  }

  const manifest = {
    version: 1,
    seed,
    siteHash,
    environment,
    cost: totalCost,
    zones,
    lights,
    materials,
    bookmarks: isPartial && oldManifest?.bookmarks ? oldManifest.bookmarks : baked.bookmarks,
  };

  const manifestContent = stableStringify(manifest, { indent: 2, roundDecimals: 6 });
  commitBakedFiles({
    placeDir: resolvedPlace,
    glbWrites,
    manifestContent,
    sourceContent: sourceContentToWrite,
  });

  return { manifest, bakedZones: baked.zones.map((z) => z.id), budgetCheck };
}

async function runApply(placeDir, proposalPath) {
  const resolvedPlace = path.resolve(placeDir);
  const resolvedProposal = path.resolve(proposalPath);
  const { zone, nextSource } = validateAndPrepareProposal(resolvedPlace, resolvedProposal);

  const manifestPath = path.join(resolvedPlace, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Cannot apply proposal without existing manifest.json in ${resolvedPlace}`);
  }
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const entry = (m.zones || []).find((z) => z.id === zone);
  assertFiniteBounds(`old zone "${zone}"`, entry?.bounds);

  const sourceContentToWrite = JSON.stringify(nextSource, null, 2) + '\n';
  return await runBake(resolvedPlace, {
    onlyZones: [zone],
    sourceDocOverride: nextSource,
    oldBoundsByZone: { [zone]: entry.bounds },
    sourceContentToWrite,
    enforceBudget: true,
  });
}

async function runCheck(placeDir, breakMode = null) {
  const resolvedPlace = path.resolve(placeDir);
  const { doc: sourceDoc } = readSource(resolvedPlace);
  const { site, hash: siteHash } = readSite(resolvedPlace);
  const manifestPath = path.join(resolvedPlace, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in ${resolvedPlace}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.siteHash !== siteHash) {
    throw new Error('site.json changed since manifest was made; run a full bake');
  }
  const totalBytes = fs.statSync(manifestPath).size +
    (manifest.zones || []).reduce((sum, z) => sum + fs.statSync(path.join(resolvedPlace, z.file)).size, 0);

  const checkDir = path.join(resolvedPlace, 'check');
  fs.mkdirSync(checkDir, { recursive: true });

  const result = await runHostedPage({
    entryScript: '/placePage.js',
    placeDir: resolvedPlace,
    task: async (page, errors) => {
      await page.waitForFunction(() => typeof window.runPlaceCheck === 'function');
      const res = await page.evaluate(
        (cfg) => window.runPlaceCheck(cfg),
        { sourceJson: sourceDoc, seed: sourceDoc.seed ?? 1, breakMode, site }
      );
      if (errors.length > 0) {
        res.errors = errors;
        res.ok = false;
      } else {
        res.errors = [];
      }
      return res;
    },
  });

  const viewSummaries = [];
  for (const p of result.pictures) {
    writeDataUrlPng(p.aPng, path.join(checkDir, `a-${p.view}.png`));
    writeDataUrlPng(p.bPng, path.join(checkDir, `b-${p.view}.png`));
    writeDataUrlPng(p.diffPng, path.join(checkDir, `diff-${p.view}.png`));
    viewSummaries.push({
      view: p.view,
      meanAbsDiff: p.meanAbsDiff,
      shareOver16Pct: p.shareOver16Pct,
      passed: p.passed,
    });
  }

  const report = {
    ok: result.ok,
    breakMode,
    structureOk: result.structureOk,
    picturesOk: result.picturesOk,
    structureDiffs: result.structureDiffs,
    loadMs: result.loadMs,
    totalBytes,
    errors: result.errors,
    views: viewSummaries,
  };

  atomicWriteFile(path.join(checkDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd) {
    throw new Error('Usage: place.mjs <import|bake|lock|unlock|apply|check> ...');
  }

  if (cmd === 'import') {
    const [, worldJsonPath, placeDir] = argv;
    let siteDir = null;
    for (let i = 3; i < argv.length; i += 1) {
      if (argv[i] === '--site') {
        siteDir = argv[++i];
        if (!siteDir) throw new Error('Missing directory after --site');
      } else {
        throw new Error(`Unknown argument: ${argv[i]}`);
      }
    }
    if (!worldJsonPath || !placeDir || !siteDir) {
      throw new Error('Usage: place.mjs import <world.json> <place> --site <dir>');
    }
    importPlace(path.resolve(worldJsonPath), path.resolve(placeDir), path.resolve(siteDir));
    console.log(`imported into ${placeDir}; cost is known after bake`);
    return;
  }

  if (cmd === 'environment') {
    const [, placeDir, envPath] = argv;
    if (!placeDir || !envPath) {
      throw new Error('Usage: place.mjs environment <place> <file.json>');
    }
    const resolvedPlace = path.resolve(placeDir);
    const envInput = JSON.parse(fs.readFileSync(path.resolve(envPath), 'utf8'));
    const validEnv = validateEnvironment(envInput);
    const { doc: sourceDoc } = readSource(resolvedPlace);
    const nextSource = structuredClone(sourceDoc);
    nextSource.environment = validEnv;
    const sourceContentToWrite = JSON.stringify(nextSource, null, 2) + '\n';
    const res = await runBake(resolvedPlace, {
      sourceDocOverride: nextSource,
      sourceContentToWrite,
    });
    const c = res.manifest.cost;
    console.log(
      `environment updated; baked=${res.bakedZones.length} draws=${c.draws}/${BUDGET.draws} ` +
      `tris=${c.triangles}/${BUDGET.triangles} bytes=${c.bytes}/${BUDGET.bytes} lights=${c.lights}/${BUDGET.lights}`
    );
    return;
  }

  if (cmd === 'same') {
    const [, dirA, dirB] = argv;
    if (!dirA || !dirB) throw new Error('Usage: place.mjs same <dirA> <dirB>');
    const resolvedA = path.resolve(dirA);
    const resolvedB = path.resolve(dirB);
    const pngsA = fs.readdirSync(resolvedA).filter((f) => f.endsWith('.png')).sort();
    const pngsB = fs.readdirSync(resolvedB).filter((f) => f.endsWith('.png')).sort();
    const setA = new Set(pngsA);
    const setB = new Set(pngsB);
    const all = [...new Set([...pngsA, ...pngsB])].sort();
    const diffs = [];
    for (const name of all) {
      if (!setA.has(name)) {
        diffs.push(`${name}: missing in ${dirA}`);
      } else if (!setB.has(name)) {
        diffs.push(`${name}: missing in ${dirB}`);
      } else {
        const bufA = fs.readFileSync(path.join(resolvedA, name));
        const bufB = fs.readFileSync(path.join(resolvedB, name));
        if (Buffer.compare(bufA, bufB) !== 0) {
          diffs.push(`${name}: differs`);
        }
      }
    }
    if (diffs.length > 0) {
      for (const d of diffs) console.log(d);
      process.exitCode = 1;
    } else {
      console.log(`same: ${all.length} PNGs identical`);
    }
    return;
  }

  if (cmd === 'lock') {
    const [, placeDir, zoneId] = argv;
    if (!placeDir || !zoneId) throw new Error('Usage: place.mjs lock <place> <zone>');
    const res = lockZone(path.resolve(placeDir), zoneId);
    console.log(`locked=${res.locked.join(',')}`);
    return;
  }

  if (cmd === 'unlock') {
    const [, placeDir, zoneId] = argv;
    if (!placeDir || !zoneId) throw new Error('Usage: place.mjs unlock <place> <zone>');
    const res = unlockZone(path.resolve(placeDir), zoneId);
    console.log(`locked=${res.locked.join(',')}`);
    return;
  }

  if (cmd === 'bake') {
    const placeDir = argv[1];
    if (!placeDir) throw new Error('Usage: place.mjs bake <place> [--zone <id>]...');
    const onlyZones = [];
    for (let i = 2; i < argv.length; i += 1) {
      if (argv[i] === '--zone') {
        const z = argv[++i];
        if (!z) throw new Error('Missing zone id after --zone');
        onlyZones.push(z);
      } else {
        throw new Error(`Unknown argument: ${argv[i]}`);
      }
    }
    const res = await runBake(placeDir, { onlyZones: onlyZones.length > 0 ? onlyZones : null });
    const c = res.manifest.cost;
    console.log(
      `baked=${res.bakedZones.length} zones=[${res.bakedZones.join(',')}] ` +
      `totalZones=${res.manifest.zones.length} draws=${c.draws}/${BUDGET.draws} ` +
      `tris=${c.triangles}/${BUDGET.triangles} bytes=${c.bytes}/${BUDGET.bytes} lights=${c.lights}/${BUDGET.lights}`
    );
    if (!res.budgetCheck.ok) {
      console.warn(`WARNING: budget exceeded: ${res.budgetCheck.violations.join('; ')}`);
    }
    return;
  }

  if (cmd === 'cost') {
    const placeDir = argv[1];
    if (!placeDir) throw new Error('Usage: place.mjs cost <place> [--zone <id>]');
    let zoneId = null;
    for (let i = 2; i < argv.length; i += 1) {
      if (argv[i] === '--zone') {
        zoneId = argv[++i];
        if (!zoneId) throw new Error('Missing zone id after --zone');
      } else {
        throw new Error(`Unknown argument: ${argv[i]}`);
      }
    }
    const manifestPath = path.join(path.resolve(placeDir), 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Missing manifest.json in ${placeDir}`);
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const zones = manifest.zones || [];
    const total = sumZoneCosts(manifest);

    if (zoneId !== null) {
      assertZoneId(zoneId);
      const z = zones.find((entry) => entry.id === zoneId);
      if (!z) throw new Error(`Unknown zone "${zoneId}"`);
      const zc = assertValidCost(z.cost, z.id);
      const remaining = {
        draws: BUDGET.draws - (total.draws - zc.draws),
        triangles: BUDGET.triangles - (total.triangles - zc.triangles),
        bytes: BUDGET.bytes - (total.bytes - zc.bytes),
        lights: BUDGET.lights - (total.lights - zc.lights),
      };
      console.log(JSON.stringify(remaining));
      return;
    }

    const sorted = [...zones].sort((a, b) => b.cost.draws - a.cost.draws);
    console.log(`${'zone'.padEnd(24)} ${'draws'.padStart(8)} ${'triangles'.padStart(11)} ${'bytes'.padStart(11)} ${'lights'.padStart(7)}`);
    for (const z of sorted) {
      const zc = z.cost;
      console.log(
        `${z.id.padEnd(24)} ${String(zc.draws).padStart(8)} ${String(zc.triangles).padStart(11)} ` +
        `${String(zc.bytes).padStart(11)} ${String(zc.lights).padStart(7)}`
      );
    }
    console.log('-'.repeat(65));
    console.log(
      `${'TOTAL'.padEnd(24)} ${String(total.draws).padStart(8)} ${String(total.triangles).padStart(11)} ` +
      `${String(total.bytes).padStart(11)} ${String(total.lights).padStart(7)}`
    );
    console.log(
      `${'LIMIT'.padEnd(24)} ${String(BUDGET.draws).padStart(8)} ${String(BUDGET.triangles).padStart(11)} ` +
      `${String(BUDGET.bytes).padStart(11)} ${String(BUDGET.lights).padStart(7)}`
    );
    return;
  }

  if (cmd === 'apply') {
    const [, placeDir, proposalPath] = argv;
    if (!placeDir || !proposalPath) throw new Error('Usage: place.mjs apply <place> <proposal.json>');
    const res = await runApply(placeDir, proposalPath);
    console.log(`applied zone=${res.bakedZones[0]}`);
    return;
  }

  if (cmd === 'check') {
    const placeDir = argv[1];
    if (!placeDir) throw new Error('Usage: place.mjs check <place> [--break light|zone|id|color|shadow|normals|piece]');
    let breakMode = null;
    for (let i = 2; i < argv.length; i += 1) {
      if (argv[i] === '--break') {
        breakMode = argv[++i];
        if (!['light', 'zone', 'id', 'color', 'shadow', 'normals', 'piece'].includes(breakMode)) {
          throw new Error(`Invalid --break mode "${breakMode}" (expected light|zone|id|color|shadow|normals|piece)`);
        }
      } else {
        throw new Error(`Unknown argument: ${argv[i]}`);
      }
    }
    const report = await runCheck(placeDir, breakMode);
    const maxMean = Math.max(...report.views.map((v) => v.meanAbsDiff));
    const maxShare = Math.max(...report.views.map((v) => v.shareOver16Pct));
    console.log(
      `ok=${report.ok} structureOk=${report.structureOk} picturesOk=${report.picturesOk} ` +
      `diffs=${report.structureDiffs.length} maxMean=${maxMean.toFixed(4)} maxShare=${maxShare.toFixed(4)}% ` +
      `load=${report.loadMs}ms bytes=${report.totalBytes}`
    );
    if (!report.ok) {
      const reason = report.structureDiffs[0] ||
        report.views.filter((v) => !v.passed).map((v) => `${v.view}(mean=${v.meanAbsDiff},share=${v.shareOver16Pct}%)`)[0] ||
        report.errors[0] ||
        'check failed';
      console.error(`CHECK FAILED: ${reason}`);
      process.exitCode = 1;
    }
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  const line = (err?.message || String(err)).split('\n')[0];
  console.error(`ERROR: ${line}`);
  process.exit(1);
});
