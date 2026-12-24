import { PLACE_BUDGET, type BuiltPlaceCost } from '../../domain/builtPlace.js';

export const MAX_PROPOSAL_BYTES = 1024 * 1024;
export const MAX_EXPANDED_NODES = 200_000;

const ALLOWED_PROPOSAL_KEYS = new Set(['zone', 'node', 'materials', 'components']);
const ZONE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

export function assertZoneId(id: unknown): string {
  if (typeof id !== 'string' || !ZONE_ID_RE.test(id)) {
    throw new Error(`Invalid zone id "${String(id)}": must match ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`);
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

function expandRepeatCount(repeatSpec: unknown, pathLabel: string): number {
  const specs = Array.isArray(repeatSpec) ? repeatSpec : [repeatSpec];
  let countTotal = 1;
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i] as Record<string, unknown> | undefined;
    const count = spec?.count;
    if (
      !spec ||
      typeof spec !== 'object' ||
      typeof count !== 'number' ||
      !Number.isFinite(count) ||
      !Number.isInteger(count) ||
      count < 0
    ) {
      throw new Error(`${pathLabel}.repeat[${i}]: count must be a finite whole number >= 0`);
    }
    countTotal *= count;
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
export function expandNodeIds(
  doc: Record<string, unknown>,
  nodesSubset: unknown[] | null = null,
): string[] {
  const components = (doc?.components as Record<string, unknown>) || {};
  const nodes = nodesSubset ?? (Array.isArray(doc?.nodes) ? doc.nodes : []);
  const allIds: string[] = [];
  const counter = { count: 0 };

  function bumpCount(amount: number, pathLabel: string): void {
    counter.count += amount;
    if (counter.count > MAX_EXPANDED_NODES) {
      throw new Error(`${pathLabel}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }
  }

  function expandSingle(
    nodeObj: unknown,
    pathLabel: string,
    compStack: Set<string>,
  ): { rootId: string | null; extraIds: string[] } {
    if (!nodeObj || typeof nodeObj !== 'object' || Array.isArray(nodeObj)) {
      throw new Error(`${pathLabel}: node must be an object`);
    }
    const node = nodeObj as Record<string, unknown>;
    bumpCount(1, pathLabel);

    const ownId = node.id !== undefined && node.id !== null && node.id !== '' ? String(node.id) : null;
    let rootId = ownId;
    const childIds: string[] = [];

    if (node.type === 'use') {
      const compName = node.component;
      if (typeof compName !== 'string' || !compName || !Object.prototype.hasOwnProperty.call(components, compName)) {
        throw new Error(`${pathLabel}: unknown component "${String(compName)}"`);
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

  function expandNode(
    nodeObj: unknown,
    pathLabel: string,
    compStack: Set<string>,
  ): { rootId: string | null; extraIds: string[] } {
    if (!nodeObj || typeof nodeObj !== 'object' || Array.isArray(nodeObj)) {
      throw new Error(`${pathLabel}: node must be an object`);
    }
    const node = nodeObj as Record<string, unknown>;
    if (!node.repeat) {
      return expandSingle(node, pathLabel, compStack);
    }

    const count = expandRepeatCount(node.repeat, pathLabel);
    const isSimplePrim =
      (node.type === 'box' || node.type === 'cylinder' || node.type === 'sphere') &&
      (!Array.isArray(node.children) || node.children.length === 0) &&
      !node.id;

    if (isSimplePrim && count > 1) {
      bumpCount(count, pathLabel);
      return { rootId: null, extraIds: [] };
    }

    if (counter.count + count > MAX_EXPANDED_NODES) {
      throw new Error(`${pathLabel}: exceeded maximum ${MAX_EXPANDED_NODES} expanded nodes`);
    }

    const extraIds: string[] = [];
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

export function findCaseInsensitiveDuplicates(ids: readonly string[]): string[] {
  const seen = new Map<string, string>();
  const dups: string[] = [];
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

export function collectReachableRefs(
  rootNode: unknown,
  doc: Record<string, unknown>,
): { materials: Set<string>; components: Set<string> } {
  const materials = new Set<string>();
  const components = new Set<string>();
  const visitedComps = new Set<string>();
  const docComps = doc?.components as Record<string, unknown> | undefined;

  function walk(nodeObj: unknown): void {
    if (!nodeObj || typeof nodeObj !== 'object') return;
    const node = nodeObj as Record<string, unknown>;
    if (typeof node.material === 'string') {
      materials.add(node.material);
    }
    const override = node.override as Record<string, unknown> | undefined;
    if (override && typeof override.material === 'string') {
      materials.add(override.material);
    }
    if (node.type === 'use' && typeof node.component === 'string') {
      components.add(node.component);
      if (!visitedComps.has(node.component)) {
        visitedComps.add(node.component);
        const compDef =
          docComps && Object.prototype.hasOwnProperty.call(docComps, node.component)
            ? docComps[node.component]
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

export function validateAndPrepareProposal(
  source: Record<string, unknown>,
  lockedZones: readonly string[],
  proposalRaw: unknown,
): { zone: string; nextSource: Record<string, unknown> } {
  if (!proposalRaw || typeof proposalRaw !== 'object' || Array.isArray(proposalRaw)) {
    throw new Error('Proposal must be a JSON object');
  }
  const proposal = proposalRaw as Record<string, unknown>;

  for (const key of Object.keys(proposal)) {
    if (!ALLOWED_PROPOSAL_KEYS.has(key)) {
      throw new Error(`Unexpected top-level key in proposal: "${key}"`);
    }
  }

  const zone = assertZoneId(proposal.zone);

  if (!proposal.node || typeof proposal.node !== 'object' || Array.isArray(proposal.node)) {
    throw new Error('Proposal missing valid "node" object');
  }
  const proposalNode = proposal.node as Record<string, unknown>;
  if (proposalNode.id !== zone) {
    throw new Error(`Proposal node.id "${String(proposalNode.id)}" differs from zone "${zone}"`);
  }

  if (lockedZones.includes(zone)) {
    throw new Error(`Zone "${zone}" is locked`);
  }

  const nodes = Array.isArray(source.nodes) ? (source.nodes as Array<Record<string, unknown>>) : [];
  const zoneIdx = nodes.findIndex((n) => n && n.id === zone);
  if (zoneIdx === -1) {
    throw new Error(`Unknown zone "${zone}"`);
  }

  const otherMats = new Set<string>();
  const otherComps = new Set<string>();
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
  const nextNodes = nextSource.nodes as Array<Record<string, unknown>>;
  nextNodes[zoneIdx] = structuredClone(proposalNode);

  if (proposal.materials) {
    nextSource.materials = {
      ...((nextSource.materials as Record<string, unknown>) || {}),
      ...structuredClone(proposal.materials as Record<string, unknown>),
    };
  }
  if (proposal.components) {
    nextSource.components = {
      ...((nextSource.components as Record<string, unknown>) || {}),
      ...structuredClone(proposal.components as Record<string, unknown>),
    };
  }

  const newZoneRefs = collectReachableRefs(nextNodes[zoneIdx], nextSource);

  if (nextSource.materials && typeof nextSource.materials === 'object') {
    const mats = nextSource.materials as Record<string, unknown>;
    for (const name of Object.keys(mats)) {
      if (name.startsWith(prefix) && !newZoneRefs.materials.has(name) && !otherMats.has(name)) {
        delete mats[name];
      }
    }
  }
  if (nextSource.components && typeof nextSource.components === 'object') {
    const comps = nextSource.components as Record<string, unknown>;
    for (const name of Object.keys(comps)) {
      if (name.startsWith(prefix) && !newZoneRefs.components.has(name) && !otherComps.has(name)) {
        delete comps[name];
      }
    }
  }

  const oldZoneIds = new Set(expandNodeIds(source, [nodes[zoneIdx]]));
  const newZoneIds = new Set(expandNodeIds(nextSource, [nextNodes[zoneIdx]]));
  const missingIds = [...oldZoneIds].filter((id) => !newZoneIds.has(id));
  if (missingIds.length > 0) {
    throw new Error(`Proposal removes existing id(s) in zone "${zone}": ${missingIds.join(', ')}`);
  }

  const allIds = expandNodeIds(nextSource, nextNodes);
  const duplicates = findCaseInsensitiveDuplicates(allIds);
  if (duplicates.length > 0) {
    throw new Error(`Duplicate id(s) in place: ${duplicates.join(', ')}`);
  }

  return { zone, nextSource };
}

export interface ZoneBounds {
  min: number[];
  max: number[];
}

export function assertFiniteBounds(label: string, bounds: ZoneBounds | undefined | null): asserts bounds is ZoneBounds {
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

export function checkBoundsLimit(
  zoneId: string,
  oldBounds: ZoneBounds | undefined | null,
  newBounds: ZoneBounds | undefined | null,
  maxExtend = 0.5,
): void {
  assertFiniteBounds(`old zone "${zoneId}"`, oldBounds);
  assertFiniteBounds(`new zone "${zoneId}"`, newBounds);
  const axes = ['x', 'y', 'z'] as const;
  for (let i = 0; i < 3; i += 1) {
    if (newBounds.min[i] < oldBounds.min[i] - maxExtend) {
      throw new Error(
        `Zone "${zoneId}" bounds min.${axes[i]} (${newBounds.min[i].toFixed(3)}) extends more than ${maxExtend}m beyond old bounds (${oldBounds.min[i].toFixed(3)})`,
      );
    }
    if (newBounds.max[i] > oldBounds.max[i] + maxExtend) {
      throw new Error(
        `Zone "${zoneId}" bounds max.${axes[i]} (${newBounds.max[i].toFixed(3)}) extends more than ${maxExtend}m beyond old bounds (${oldBounds.max[i].toFixed(3)})`,
      );
    }
  }
}

export function checkProposalBudget(
  totalCost: BuiltPlaceCost,
  prevTotalCost: BuiltPlaceCost | null = null,
  zoneContext: { zoneId: string; oldZoneCost: BuiltPlaceCost; newZoneCost: BuiltPlaceCost } | null = null,
): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const key of ['draws', 'triangles', 'bytes', 'lights'] as const) {
    const limit = PLACE_BUDGET[key];
    const total = totalCost[key] ?? 0;
    if (total <= limit) continue;
    if (prevTotalCost && prevTotalCost[key] > limit && total <= prevTotalCost[key]) {
      continue;
    }
    if (zoneContext) {
      violations.push(
        `${key} ${total} of ${limit} (${zoneContext.zoneId} ${zoneContext.newZoneCost[key] ?? 0}, was ${zoneContext.oldZoneCost[key] ?? 0})`,
      );
    } else {
      violations.push(`${key} ${total} of ${limit}`);
    }
  }
  return { ok: violations.length === 0, violations };
}

export function remainingZoneBudget(
  totalCost: BuiltPlaceCost,
  zoneCost: BuiltPlaceCost,
): BuiltPlaceCost {
  return {
    draws: PLACE_BUDGET.draws - (totalCost.draws - zoneCost.draws),
    triangles: PLACE_BUDGET.triangles - (totalCost.triangles - zoneCost.triangles),
    bytes: PLACE_BUDGET.bytes - (totalCost.bytes - zoneCost.bytes),
    lights: PLACE_BUDGET.lights - (totalCost.lights - zoneCost.lights),
  };
}
