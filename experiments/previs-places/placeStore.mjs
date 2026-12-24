import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_ENVIRONMENT, validateEnvironment } from './environment.js';
import { makeShot } from './shot.js';

export { DEFAULT_ENVIRONMENT, validateEnvironment };

export const MAX_PROPOSAL_BYTES = 1024 * 1024;
export const MAX_EXPANDED_NODES = 200000;
export const BUDGET = {
  draws: 1500,
  triangles: 2500000,
  bytes: 40000000,
  lights: 32,
};

export function assertValidCost(cost, zoneId) {
  if (!cost || typeof cost !== 'object') {
    throw new Error(`Zone "${zoneId}" is missing cost in manifest.json; run a full bake first`);
  }
  for (const key of Object.keys(BUDGET)) {
    const v = cost[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      throw new Error(`Zone "${zoneId}" has invalid cost.${key} in manifest.json; run a full bake first`);
    }
  }
  return cost;
}

export function sumZoneCosts(manifest, { onlyZones = null } = {}) {
  const zones = Array.isArray(manifest?.zones) ? manifest.zones : [];
  const onlySet = Array.isArray(onlyZones) ? new Set(onlyZones) : null;
  const total = { draws: 0, triangles: 0, bytes: 0, lights: 0 };
  for (const z of zones) {
    if (onlySet && onlySet.has(z.id)) continue;
    const c = assertValidCost(z.cost, z.id);
    total.draws += c.draws;
    total.triangles += c.triangles;
    total.bytes += c.bytes;
    total.lights += c.lights;
  }
  return total;
}

export function checkBudget(totalCost, prevTotalCost = null, zoneContext = null) {
  const violations = [];
  for (const key of Object.keys(BUDGET)) {
    const limit = BUDGET[key];
    const total = totalCost?.[key] ?? 0;
    if (total <= limit) continue;
    if (prevTotalCost && prevTotalCost[key] > limit && total <= prevTotalCost[key]) {
      continue;
    }
    if (zoneContext && zoneContext.zoneId && zoneContext.newZoneCost && zoneContext.oldZoneCost) {
      violations.push(
        `${key} ${total} of ${limit} (${zoneContext.zoneId} ${zoneContext.newZoneCost[key] ?? 0}, was ${zoneContext.oldZoneCost[key] ?? 0})`
      );
    } else {
      violations.push(`${key} ${total} of ${limit}`);
    }
  }
  return { ok: violations.length === 0, violations };
}
const ALLOWED_PROPOSAL_KEYS = new Set(['zone', 'node', 'materials', 'components']);
const ZONE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

export function assertZoneId(id) {
  if (typeof id !== 'string' || !ZONE_ID_RE.test(id)) {
    throw new Error(`Invalid zone id "${id}": must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`);
  }
  if (id.includes('..')) {
    throw new Error(`Invalid zone id "${id}": cannot contain ".."`);
  }
  if (id.endsWith('.')) {
    throw new Error(`Invalid zone id "${id}": cannot end with "."`);
  }
  if (RESERVED_IDS.has(id.toLowerCase())) {
    throw new Error(`Invalid zone id "${id}": reserved name`);
  }
  return id;
}

export function resolveZoneGlbPath(placeDir, zoneId) {
  assertZoneId(zoneId);
  const zonesDir = path.resolve(placeDir, 'zones');
  const target = path.resolve(zonesDir, `${zoneId}.glb`);
  if (path.dirname(target) !== zonesDir || path.basename(target) !== `${zoneId}.glb`) {
    throw new Error(`Zone GLB path escapes zones/ directory for "${zoneId}"`);
  }
  return target;
}

export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function roundNumber(n, decimals = 6) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return n;
  const factor = 10 ** decimals;
  const r = Math.round(n * factor) / factor;
  return Object.is(r, -0) ? 0 : r;
}

export function canonicalize(value, roundDecimals = null) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number') {
    return roundDecimals !== null ? roundNumber(value, roundDecimals) : (Object.is(value, -0) ? 0 : value);
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item, roundDecimals));
  }
  const out = Object.create(null);
  const keys = Object.keys(value).sort();
  for (const k of keys) {
    if (value[k] !== undefined) {
      out[k] = canonicalize(value[k], roundDecimals);
    }
  }
  return out;
}

export function stableStringify(value, { indent = 2, roundDecimals = null } = {}) {
  return JSON.stringify(canonicalize(value, roundDecimals), null, indent) + (indent > 0 ? '\n' : '');
}

export function atomicWriteFile(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`);
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

/**
 * Commit GLBs, manifest.json, and optionally source.json atomically:
 * 1. Write all temporary files first (nothing on disk changes if any fails).
 * 2. Rename GLBs, then manifest.json, then source.json.
 * 3. If any rename (or injected failure) throws, restore all previous files.
 */
export function commitBakedFiles({
  placeDir,
  glbWrites,
  manifestContent,
  sourceContent = null,
  injectFailure = null,
}) {
  const resolvedPlace = path.resolve(placeDir);
  const ops = [];

  for (const { zoneId, buffer } of glbWrites) {
    const targetPath = resolveZoneGlbPath(resolvedPlace, zoneId);
    ops.push({ targetPath, data: buffer, label: `zones/${zoneId}.glb` });
  }
  ops.push({
    targetPath: path.join(resolvedPlace, 'manifest.json'),
    data: manifestContent,
    label: 'manifest.json',
  });
  if (sourceContent !== null) {
    ops.push({
      targetPath: path.join(resolvedPlace, 'source.json'),
      data: sourceContent,
      label: 'source.json',
    });
  }

  const suffix = `.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  const prepared = [];

  try {
    for (const op of ops) {
      fs.mkdirSync(path.dirname(op.targetPath), { recursive: true });
      const tmpPath = path.join(path.dirname(op.targetPath), `.${path.basename(op.targetPath)}${suffix}`);
      const existed = fs.existsSync(op.targetPath);
      const prevData = existed ? fs.readFileSync(op.targetPath) : null;
      fs.writeFileSync(tmpPath, op.data);
      prepared.push({ ...op, tmpPath, existed, prevData, renamed: false });
    }
  } catch (err) {
    for (const p of prepared) {
      try { if (fs.existsSync(p.tmpPath)) fs.unlinkSync(p.tmpPath); } catch {}
    }
    throw err;
  }

  try {
    for (const p of prepared) {
      if (injectFailure) {
        injectFailure('rename', p.label);
      }
      fs.renameSync(p.tmpPath, p.targetPath);
      p.renamed = true;
    }
  } catch (err) {
    for (const p of prepared) {
      try { if (fs.existsSync(p.tmpPath)) fs.unlinkSync(p.tmpPath); } catch {}
      if (p.renamed) {
        try {
          if (p.existed) {
            atomicWriteFile(p.targetPath, p.prevData);
          } else if (fs.existsSync(p.targetPath)) {
            fs.unlinkSync(p.targetPath);
          }
        } catch {}
      }
    }
    throw err;
  }
}

export function readSource(placeDir) {
  const sourcePath = path.join(placeDir, 'source.json');
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing source.json in ${placeDir}`);
  }
  const raw = fs.readFileSync(sourcePath, 'utf8');
  const doc = JSON.parse(raw);
  const nodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
  const seenLower = new Set();
  for (let i = 0; i < nodes.length; i += 1) {
    const id = nodes[i]?.id;
    assertZoneId(id);
    const lower = id.toLowerCase();
    if (seenLower.has(lower)) {
      throw new Error(`Duplicate zone id (case-insensitive): "${id}"`);
    }
    seenLower.add(lower);
  }
  return { raw, doc, path: sourcePath };
}

export function readLocks(placeDir) {
  const locksPath = path.join(placeDir, 'locks.json');
  if (!fs.existsSync(locksPath)) {
    return { locked: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(locksPath, 'utf8'));
  const locked = Array.isArray(parsed?.locked) ? [...parsed.locked].sort() : [];
  return { locked };
}

export function writeLocks(placeDir, locked) {
  const sorted = [...new Set(locked)].sort();
  atomicWriteFile(path.join(placeDir, 'locks.json'), JSON.stringify({ locked: sorted }, null, 2) + '\n');
  return { locked: sorted };
}

export function lockZone(placeDir, zoneId) {
  assertZoneId(zoneId);
  const { doc } = readSource(placeDir);
  const zones = Array.isArray(doc.nodes) ? doc.nodes.map((n) => n?.id) : [];
  if (!zones.includes(zoneId)) {
    throw new Error(`Unknown zone "${zoneId}"`);
  }
  const { locked } = readLocks(placeDir);
  if (!locked.includes(zoneId)) locked.push(zoneId);
  return writeLocks(placeDir, locked);
}

export function unlockZone(placeDir, zoneId) {
  assertZoneId(zoneId);
  const { doc } = readSource(placeDir);
  const zones = Array.isArray(doc.nodes) ? doc.nodes.map((n) => n?.id) : [];
  if (!zones.includes(zoneId)) {
    throw new Error(`Unknown zone "${zoneId}"`);
  }
  const { locked } = readLocks(placeDir);
  return writeLocks(placeDir, locked.filter((z) => z !== zoneId));
}

function expandRepeatCount(repeatSpec, pathLabel) {
  const specs = Array.isArray(repeatSpec) ? repeatSpec : [repeatSpec];
  let countTotal = 1;
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    if (
      !spec ||
      typeof spec !== 'object' ||
      typeof spec.count !== 'number' ||
      !Number.isFinite(spec.count) ||
      !Number.isInteger(spec.count) ||
      spec.count < 0
    ) {
      throw new Error(`${pathLabel}.repeat[${i}]: count must be a finite whole number >= 0`);
    }
    countTotal *= spec.count;
    if (countTotal > MAX_EXPANDED_NODES) {
      throw new Error(`${pathLabel}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }
  }
  return countTotal;
}

/**
 * Expand components and repeats the way `describe.js` does, enforcing MAX_EXPANDED_NODES
 * before allocating and returning all `id` values in traversal order (including duplicates).
 */
export function expandNodeIds(doc, nodesSubset = null) {
  const components = doc?.components || {};
  const nodes = nodesSubset ?? (Array.isArray(doc?.nodes) ? doc.nodes : []);
  const allIds = [];
  const counter = { count: 0 };

  function bumpCount(amount, pathLabel) {
    counter.count += amount;
    if (counter.count > MAX_EXPANDED_NODES) {
      throw new Error(`${pathLabel}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }
  }

  function expandSingle(node, pathLabel, compStack) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error(`${pathLabel}: node must be an object`);
    }
    bumpCount(1, pathLabel);

    const ownId = (node.id !== undefined && node.id !== null && node.id !== '') ? String(node.id) : null;
    let rootId = ownId;
    const childIds = [];

    if (node.type === 'use') {
      const compName = node.component;
      if (!compName || !Object.prototype.hasOwnProperty.call(components, compName)) {
        throw new Error(`${pathLabel}: unknown component "${compName}"`);
      }
      if (compStack.has(compName)) {
        throw new Error(`${pathLabel}: component cycle detected (${[...compStack, compName].join(' -> ')})`);
      }
      const nextStack = new Set(compStack);
      nextStack.add(compName);
      const compRes = expandNode(components[compName], `${pathLabel}<${compName}>`, nextStack);
      if (rootId === null && compRes.rootId !== null) {
        rootId = compRes.rootId;
      }
      for (const cid of compRes.extraIds) {
        childIds.push(cid);
      }
    }

    if (Array.isArray(node.children)) {
      for (let i = 0; i < node.children.length; i += 1) {
        const res = expandNode(node.children[i], `${pathLabel}.children[${i}]`, compStack);
        if (res.rootId !== null) childIds.push(res.rootId);
        for (const cid of res.extraIds) childIds.push(cid);
      }
    }

    return { rootId, extraIds: childIds };
  }

  function expandNode(node, pathLabel, compStack) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error(`${pathLabel}: node must be an object`);
    }
    if (!node.repeat) {
      return expandSingle(node, pathLabel, compStack);
    }

    const count = expandRepeatCount(node.repeat, pathLabel);
    const isSimplePrim =
      (node.type === 'box' || node.type === 'cylinder' || node.type === 'sphere') &&
      (!node.children || node.children.length === 0) &&
      !node.id;

    if (isSimplePrim && count > 1) {
      bumpCount(count, pathLabel);
      return { rootId: null, extraIds: [] };
    }

    if (counter.count + count > MAX_EXPANDED_NODES) {
      throw new Error(`${pathLabel}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }

    const extraIds = [];
    for (let i = 0; i < count; i += 1) {
      const res = expandSingle({ ...node, repeat: undefined }, `${pathLabel}[${i}]`, compStack);
      if (res.rootId !== null) extraIds.push(res.rootId);
      for (const cid of res.extraIds) extraIds.push(cid);
    }
    return { rootId: null, extraIds };
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const res = expandNode(nodes[i], `nodes[${i}]`, new Set());
    if (res.rootId !== null) allIds.push(res.rootId);
    for (const cid of res.extraIds) allIds.push(cid);
  }
  return allIds;
}

export function findCaseInsensitiveDuplicates(ids) {
  const seen = new Map();
  const dups = [];
  for (const id of ids) {
    const lower = id.toLowerCase();
    if (seen.has(lower)) {
      dups.push(id);
    } else {
      seen.set(lower, id);
    }
  }
  return [...new Set(dups)];
}

export function collectReachableRefs(rootNode, doc) {
  const materials = new Set();
  const components = new Set();
  const visitedComps = new Set();

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (typeof node.material === 'string') {
      materials.add(node.material);
    }
    if (node.override && typeof node.override.material === 'string') {
      materials.add(node.override.material);
    }
    if (node.type === 'use' && typeof node.component === 'string') {
      components.add(node.component);
      if (!visitedComps.has(node.component)) {
        visitedComps.add(node.component);
        const compDef = doc?.components && Object.prototype.hasOwnProperty.call(doc.components, node.component)
          ? doc.components[node.component]
          : null;
        if (compDef) walk(compDef);
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        walk(child);
      }
    }
  }

  walk(rootNode);
  return { materials, components };
}

export function computeZoneSourceHash(doc, zoneId) {
  const nodes = Array.isArray(doc?.nodes) ? doc.nodes : [];
  const zoneNode = nodes.find((n) => n && n.id === zoneId);
  if (!zoneNode) {
    throw new Error(`Unknown zone "${zoneId}"`);
  }
  const refs = collectReachableRefs(zoneNode, doc);
  const mats = Object.create(null);
  for (const name of [...refs.materials].sort()) {
    if (doc.materials && Object.prototype.hasOwnProperty.call(doc.materials, name)) {
      mats[name] = doc.materials[name];
    }
  }
  const comps = Object.create(null);
  for (const name of [...refs.components].sort()) {
    if (doc.components && Object.prototype.hasOwnProperty.call(doc.components, name)) {
      comps[name] = doc.components[name];
    }
  }
  const payload = { node: zoneNode, materials: mats, components: comps };
  return sha256Hex(stableStringify(payload, { indent: 0 }));
}

export function readSite(placeDir) {
  const sitePath = path.join(placeDir, 'site.json');
  if (!fs.existsSync(sitePath)) {
    throw new Error(`Missing site.json in ${placeDir}`);
  }
  const raw = fs.readFileSync(sitePath, 'utf8');
  const site = JSON.parse(raw);
  makeShot(site);
  return { raw, site, hash: sha256Hex(raw), path: sitePath };
}

export function validatePartialBakePreconditions(sourceDoc, oldManifest, onlyZones, siteHash = null) {
  const nodes = Array.isArray(sourceDoc?.nodes) ? sourceDoc.nodes : [];
  const allZoneIds = nodes.map((n) => n?.id);
  const sourceSeed = sourceDoc.seed ?? 1;

  for (const z of onlyZones) {
    assertZoneId(z);
    if (!allZoneIds.includes(z)) {
      throw new Error(`Unknown zone "${z}"`);
    }
  }

  if (siteHash && oldManifest?.siteHash !== siteHash) {
    throw new Error('Partial bake failed: site.json changed since manifest was made; run a full bake');
  }

  const srcEnv = stableStringify(validateEnvironment(sourceDoc?.environment), { indent: 0 });
  const manEnv = stableStringify(validateEnvironment(oldManifest?.environment), { indent: 0 });
  if (srcEnv !== manEnv) {
    throw new Error('Partial bake failed: environment changed since manifest was made; run a full bake');
  }

  const manifestZoneIds = (oldManifest?.zones || []).map((z) => z.id);
  if (
    allZoneIds.length !== manifestZoneIds.length ||
    allZoneIds.some((id, idx) => id !== manifestZoneIds[idx])
  ) {
    throw new Error(
      `Partial bake requires identical zone ids in the same order as manifest.json ` +
      `(source=[${allZoneIds.join(',')}], manifest=[${manifestZoneIds.join(',')}])`
    );
  }

  const manifestSeed = oldManifest?.seed ?? 1;
  if (sourceSeed !== manifestSeed) {
    throw new Error(`Partial bake requires matching seed (source=${sourceSeed}, manifest=${manifestSeed})`);
  }

  const oldZoneMap = new Map((oldManifest.zones || []).map((z) => [z.id, z]));
  const onlySet = new Set(onlyZones);

  for (const zId of allZoneIds) {
    if (onlySet.has(zId)) continue;
    const entry = oldZoneMap.get(zId);
    if (!entry) {
      throw new Error(`Zone "${zId}" is missing from manifest.json`);
    }
    const currentHash = computeZoneSourceHash(sourceDoc, zId);
    if (currentHash !== entry.sourceHash) {
      throw new Error(`Other zone "${zId}" source hash no longer matches manifest.json`);
    }
  }
}

export function importPlace(worldJsonPath, placeDir, siteDir) {
  if (!siteDir) {
    throw new Error('import requires --site <dir>');
  }
  const resolvedSiteDir = path.resolve(siteDir);
  const siteJsonPath = path.join(resolvedSiteDir, 'site.json');
  if (!fs.existsSync(siteJsonPath)) {
    throw new Error(`Missing site.json in ${resolvedSiteDir}`);
  }
  const siteRaw = fs.readFileSync(siteJsonPath, 'utf8');
  makeShot(JSON.parse(siteRaw));

  if (fs.existsSync(placeDir)) {
    throw new Error(`Place already exists: ${placeDir}`);
  }
  const raw = fs.readFileSync(worldJsonPath, 'utf8');
  const doc = JSON.parse(raw);
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.nodes)) {
    throw new Error(`Invalid world JSON: missing nodes array in ${worldJsonPath}`);
  }
  validateEnvironment(doc.environment);

  // Collect all existing ids across the entire place (including nested ids)
  const existingAllIds = expandNodeIds(doc, doc.nodes);
  const usedLower = new Set();
  for (const id of existingAllIds) {
    usedLower.add(id.toLowerCase());
  }

  for (const node of doc.nodes) {
    if (!node || typeof node !== 'object') {
      throw new Error('Top-level node must be an object');
    }
    if (node.id !== undefined && node.id !== null && String(node.id).trim() !== '') {
      assertZoneId(node.id);
    } else {
      const base = (node.type === 'use' && typeof node.component === 'string' && node.component.trim())
        ? node.component.trim()
        : (typeof node.type === 'string' && node.type.trim() ? node.type.trim() : 'zone');
      let k = 1;
      let candidate = `${base}.${k}`;
      while (usedLower.has(candidate.toLowerCase())) {
        k += 1;
        candidate = `${base}.${k}`;
      }
      assertZoneId(candidate);
      node.id = candidate;
      usedLower.add(candidate.toLowerCase());
    }
  }

  // Check entire place for duplicate ids (case-insensitive) after generation
  const finalAllIds = expandNodeIds(doc, doc.nodes);
  const duplicates = findCaseInsensitiveDuplicates(finalAllIds);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate id(s) in imported place: ${duplicates.join(', ')}`);
  }

  atomicWriteFile(path.join(placeDir, 'source.json'), JSON.stringify(doc, null, 2) + '\n');
  atomicWriteFile(path.join(placeDir, 'site.json'), siteRaw);
  const briefPath = path.join(resolvedSiteDir, 'brief.md');
  if (fs.existsSync(briefPath)) {
    atomicWriteFile(path.join(placeDir, 'brief.md'), fs.readFileSync(briefPath));
  }
  writeLocks(placeDir, []);
  return { placeDir, zones: doc.nodes.map((n) => n.id) };
}

export function validateAndPrepareProposal(placeDir, proposalPath) {
  const stat = fs.statSync(proposalPath);
  if (stat.size > MAX_PROPOSAL_BYTES) {
    throw new Error(`Proposal file exceeds 1 MB limit (${stat.size} bytes)`);
  }

  const proposal = JSON.parse(fs.readFileSync(proposalPath, 'utf8'));
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
    throw new Error('Proposal must be a JSON object');
  }

  for (const key of Object.keys(proposal)) {
    if (!ALLOWED_PROPOSAL_KEYS.has(key)) {
      throw new Error(`Unexpected top-level key in proposal: "${key}"`);
    }
  }

  assertZoneId(proposal.zone);
  const zone = proposal.zone;

  if (!proposal.node || typeof proposal.node !== 'object' || Array.isArray(proposal.node)) {
    throw new Error('Proposal missing valid "node" object');
  }
  if (proposal.node.id !== zone) {
    throw new Error(`Proposal node.id "${proposal.node.id}" differs from zone "${zone}"`);
  }

  const { raw: prevSourceRaw, doc: source } = readSource(placeDir);
  const { locked } = readLocks(placeDir);
  if (locked.includes(zone)) {
    throw new Error(`Zone "${zone}" is locked`);
  }

  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const zoneIdx = nodes.findIndex((n) => n && n.id === zone);
  if (zoneIdx === -1) {
    throw new Error(`Unknown zone "${zone}"`);
  }

  const otherMats = new Set();
  const otherComps = new Set();
  for (let i = 0; i < nodes.length; i += 1) {
    if (i === zoneIdx) continue;
    const refs = collectReachableRefs(nodes[i], source);
    for (const m of refs.materials) otherMats.add(m);
    for (const c of refs.components) otherComps.add(c);
  }

  const prefix = `${zone}.`;

  if (proposal.materials !== undefined) {
    if (!proposal.materials || typeof proposal.materials !== 'object' || Array.isArray(proposal.materials)) {
      throw new Error('Proposal "materials" must be an object');
    }
    for (const name of Object.keys(proposal.materials)) {
      if (!name.startsWith(prefix)) {
        throw new Error(`Proposal material "${name}" must start with "${prefix}"`);
      }
      if (otherMats.has(name)) {
        throw new Error(`Proposal material "${name}" would replace a material used by another zone`);
      }
    }
  }

  if (proposal.components !== undefined) {
    if (!proposal.components || typeof proposal.components !== 'object' || Array.isArray(proposal.components)) {
      throw new Error('Proposal "components" must be an object');
    }
    for (const name of Object.keys(proposal.components)) {
      if (!name.startsWith(prefix)) {
        throw new Error(`Proposal component "${name}" must start with "${prefix}"`);
      }
      if (otherComps.has(name)) {
        throw new Error(`Proposal component "${name}" would replace a component used by another zone`);
      }
    }
  }

  const nextSource = structuredClone(source);
  nextSource.nodes[zoneIdx] = structuredClone(proposal.node);

  if (proposal.materials) {
    nextSource.materials = { ...(nextSource.materials || {}), ...structuredClone(proposal.materials) };
  }
  if (proposal.components) {
    nextSource.components = { ...(nextSource.components || {}), ...structuredClone(proposal.components) };
  }

  const newZoneRefs = collectReachableRefs(nextSource.nodes[zoneIdx], nextSource);

  if (nextSource.materials) {
    for (const name of Object.keys(nextSource.materials)) {
      if (name.startsWith(prefix) && !newZoneRefs.materials.has(name) && !otherMats.has(name)) {
        delete nextSource.materials[name];
      }
    }
  }
  if (nextSource.components) {
    for (const name of Object.keys(nextSource.components)) {
      if (name.startsWith(prefix) && !newZoneRefs.components.has(name) && !otherComps.has(name)) {
        delete nextSource.components[name];
      }
    }
  }

  const oldZoneIds = new Set(expandNodeIds(source, [source.nodes[zoneIdx]]));
  const newZoneIds = new Set(expandNodeIds(nextSource, [nextSource.nodes[zoneIdx]]));
  const missingIds = [...oldZoneIds].filter((id) => !newZoneIds.has(id));
  if (missingIds.length > 0) {
    throw new Error(`Proposal removes existing id(s) in zone "${zone}": ${missingIds.join(', ')}`);
  }

  const allIds = expandNodeIds(nextSource, nextSource.nodes);
  const duplicates = findCaseInsensitiveDuplicates(allIds);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate id(s) in place: ${duplicates.join(', ')}`);
  }

  return { zone, prevSourceRaw, nextSource };
}
