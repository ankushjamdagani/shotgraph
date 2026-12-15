import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateProject } from '../server/src/services/projectValidation.js';
import { canonicalJson, lineageSnapshotSchema, panelInputsSchema } from '../server/src/observability/lineageSnapshot.js';
import { mergeAndNormalizePlans, shotPlanSchema, shotPlanSignature, type ShotPlan } from '../server/src/domain/storyboard.js';
import { variantLabel } from '../server/src/domain/variantFamilies.js';
import type { FilmProject } from '../server/src/services/projectService.js';

// Legacy data stays confined to the converter. Never substitute IDs in user text or media paths.
type Row = Record<string, any>;
// Translate only a matching historical digest. Re-signing every take would bless stale approvals.
function migrateSignatures(project: Row, scene: Row, old: Row, plan: ShotPlan) {
  const translate = (signature: string | undefined, aspectRatio: string, style = '', styleHash = '') => {
    if (!signature) return signature;
    const payload = JSON.stringify({
      coverage: old.coverage, beat: old.beat ?? '', viewpoint: old.viewpoint, viewpointSubject: old.viewpointSubject,
      shotSize: old.shotSize ?? '', lens: old.lens ?? '', movement: old.movement ?? '', look: old.look ?? '',
      lookTarget: old.lookTarget ?? '', travel: old.travel ?? '', notes: old.notes ?? '', dialogueCue: old.dialogueCue ?? '',
      reference: old.reference ?? '', referenceAssetId: old.referenceAssetId ?? '', referenceVariantId: old.referenceVariantId ?? '',
      subjectAssetIds: [...(old.subjectAssetIds ?? [])].sort(), aspectRatio, style, styleHash,
    });
    let hash = 0x811c9dc5;
    for (let i = 0; i < payload.length; i++) hash = Math.imul(hash ^ payload.charCodeAt(i), 0x01000193) >>> 0;
    return signature === 'sbf_' + hash.toString(16).padStart(8, '0')
      ? shotPlanSignature(plan, { aspectRatio, style, styleHash }) : signature;
  };
  const ratio = plan.aspectRatio || scene.artifacts.metadata?.aspectRatio || project.aspectRatio;
  const keys = project.nodes[plan.linkedShotId ?? '']?.keyframes;
  for (const frame of [plan.frame, ...plan.frameTakes ?? [], ...keys?.takes ?? []]) {
    if (frame?.panelSignature) frame.panelSignature = translate(frame.panelSignature, frame.aspectRatio || ratio, frame.style, frame.styleHash);
  }
  if (keys?.approval?.planSignature) keys.approval.planSignature = translate(keys.approval.planSignature, ratio);
  for (const node of Object.values(project.nodes) as Row[]) {
    if (node.sceneId !== scene.sceneId) continue;
    for (const snap of [node.approvedRehearsal, node.sourceRehearsal]) {
      const intent = snap?.context?.panel;
      if (intent?.id !== plan.id || !intent.signature) continue;
      const [sig, duration, transition] = JSON.parse(intent.signature);
      intent.signature = JSON.stringify([translate(sig, snap.aspectRatio), duration, transition]);
    }
  }
}

const fields = new Map(Object.entries({
  beat: 'action', panelSnapshot: 'planSnapshot', storyboardPanelId: 'planId', panelId: 'planId', panelIds: 'planIds', completedPanelIds: 'completedPlanIds',
  fromPanelId: 'fromPlanId', toPanelId: 'toPlanId', cameraAxisNote: 'directionNote',
  storyboardId: 'sceneNodeId', boardId: 'sceneNodeId', storyboardNodeId: 'sceneNodeId',
  'studio.panel.id': 'studio.plan.id', 'studio.storyboard.id': 'studio.scene_node.id',
}));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
function rewrite(value: any, ids: Map<string,string>, key = ''): any {
  if (Array.isArray(value)) return value.map(v => rewrite(v, ids, key));
  if (!value || typeof value !== 'object') {
    if (typeof value !== 'string') return value;
    if (key === 'stage' && value === 'storyboard') return 'scene';
    if (key === 'registry' && value === 'storyboard') return 'plan';
    if (key === 'skillId' && value === 'skill-storyboard-planner') return 'shotListPlanner';
    if (key === 'path') return value.replace(/^storyboardPanels\[/, 'shotList[').replace(/\]\.beat$/, '].action');
    if (/^(?:.*[nN]odeIds?|ownerId|parentId|chain|snapshot|studio\..+)$/.test(key)) return ids.get(value) ?? value;
    return value;
  }
  const out: Row = Object.fromEntries(Object.entries(value).map(([k,v]) => {
    const name = fields.get(k) ?? k;
    return [name, rewrite(v, ids, name)];
  }));

  // Pre-split snapshots (before look/travel) still carry `eyeline`; it became `look`.
  if ('eyeline' in out) {
    if (out.look === undefined && typeof out.eyeline === 'string' && out.eyeline.trim()) out.look = out.eyeline;
    delete out.eyeline;
  }
  if ('dialogueCue' in out) {
    const cue = out.dialogueCue?.trim();
    const note = 'composition' in out ? 'composition' : 'notes';
    if (cue) out[note] = [out[note], 'Dialogue: ' + cue].filter(Boolean).join('\n');
    delete out.dialogueCue;
  }
  return out;
}

export function convertSceneShotList(project: Row) {
  const nodes: Row[] = Object.values(project.nodes);
  const boards = nodes.filter(n => n.stage === 'storyboard');
  const owners = new Map<string,string>();
  const summary = { boards: boards.length, variants: 0, plans: 0, reparented: 0, adoptedShots: 0 };
  const edges: Row[] = Object.values(project.edges ?? {});
  const choices: Record<string,Record<string,string>> = project.variantChoices ?? {};
  const extraEdges: Row[] = [];
  const scenes = nodes.filter(n => n.stage === 'scene');
  const signatures: Array<() => void> = [];
  const familySizes = new Map<string, number>();
  for (const scene of scenes) {
    const children = boards.filter(b => b.parentId === scene.id);
    const template = structuredClone(scene);
    const selected = [project.activeWorkingCutId, scene.id, project.activeScriptId, 'project', ...Object.keys(choices)]
      .flatMap(scope => Object.values(choices[scope] ?? {}));
    const populated = children.filter(b => b.storyboardPanels?.length).sort((a,b) => {
      const rank = (id: string) => selected.includes(id) ? selected.indexOf(id) : Infinity;
      return rank(a.id) - rank(b.id) || a.metadata.createdAt.localeCompare(b.metadata.createdAt);
    });
    scene.shotList ??= [];
    scene.sketchSelections ??= {};
    for (const child of children) owners.set(child.id, scene.id);
    const family = scene.variantFamilyId ?? scene.id;
    let count = familySizes.get(family) ?? scenes.filter(s => (s.variantFamilyId ?? s.id) === family).length;
    for (const [index, board] of populated.entries()) {
      let target = scene;
      if (index) {
        const label = variantLabel(count++);
        const id = 'scene_variant_' + board.id;
        const sceneId = 'production_' + id;
        if (project.nodes[id] || project.scenes.some((s: Row) => s.id === sceneId)) throw Error('Variant ID collision: ' + id);
        target = project.nodes[id] = { ...structuredClone(template), id, sceneId, versionOfId: scene.id,
          variantFamilyId: family, variantLabel: label, title: scene.title + ' (' + label + ')' };
        if (target.position) target.position.y += 480 * index;
        const production = project.scenes.find((s: Row) => s.id === scene.sceneId);
        if (!production) throw Error('Missing production scene for ' + scene.id);
        project.scenes.push({ ...structuredClone(production), id: sceneId, name: target.title, order: project.scenes.length + 1 });
        for (const edge of edges.filter(e => e.targetNodeId === scene.id)) {
          extraEdges.push({ ...edge, id: id + '_' + edge.id, targetNodeId: id });
        }
        familySizes.set(family, count);
        summary.variants++;
      }
      owners.set(board.id, target.id);
      const plans = board.storyboardPanels.map((p: Row) => shotPlanSchema.parse(rewrite(p, owners)));
      target.shotList = mergeAndNormalizePlans(plans, plans);
      target.sketchSelections = { ...board.storyboardFrameSelections };
      for (const plan of target.shotList) {
        const old = board.storyboardPanels.find((p: Row) => p.id === plan.id);
        signatures.push(() => migrateSignatures(project, target, old, plan));
        const pick = target.sketchSelections[plan.id];
        if (pick && pick !== plan.frame?.id) {
          plan.frame = plan.frameTakes?.find((f: Row) => f.id === pick);
          if (!plan.frame) throw Error('Missing selected sketch for ' + plan.id);
        }
        if (plan.frame) target.sketchSelections[plan.id] = plan.frame.id;
      }
      summary.plans += plans.length;
      const bindings = new Map<string,Row>();
      for (const binding of [...sceneBindings(template), ...sceneBindings(board)]) bindings.set(binding.assetId, binding);
      target.assetBindings = [...bindings.values()];
      const excluded = new Set(template.excludedAssetIds ?? []);
      for (const binding of sceneBindings(board)) excluded.delete(binding.assetId);
      for (const id of board.excludedAssetIds ?? []) excluded.add(id);
      target.excludedAssetIds = [...excluded];
      target.direction = { ...template.direction, ...board.direction };
      if (board.artifacts.metadata) target.artifacts.metadata = { ...target.artifacts.metadata, ...board.artifacts.metadata };
      for (const child of nodes.filter(n => n.parentId === board.id)) {
        child.parentId = target.id;
        summary.reparented++;
        const queue = [child];
        const visited = new Set<string>();
        while (queue.length) {
          const node = queue.pop()!;
          if (visited.has(node.id)) continue;
          visited.add(node.id);
          node.sceneId = target.sceneId;
          queue.push(...nodes.filter(n => n.parentId === node.id || n.shotId === node.id));
        }
      }
    }
  }
  if (owners.size !== boards.length) throw Error('Storyboard has no owning scene');
  for (const migrate of signatures) migrate();
  for (const board of boards) delete project.nodes[board.id];
  const nextEdges: Row = {};
  // Apply specific overrides last, including an override of a single-input style connection.
  for (const edge of [...edges, ...extraEdges].sort((a,b) => Number(owners.has(a.targetNodeId)) - Number(owners.has(b.targetNodeId)))) {
    const targetId = owners.get(edge.targetNodeId);
    if (targetId && project.nodes[edge.sourceNodeId]?.stage === 'scene') continue;
    const next: Row = { ...edge, sourceNodeId: owners.get(edge.sourceNodeId) ?? edge.sourceNodeId, targetNodeId: targetId ?? edge.targetNodeId };
    if (targetId) {
      const target = project.nodes[targetId];
      const port = boards.find(b => b.id === edge.targetNodeId)?.inputPorts?.[edge.targetPortId];
      if (port) (target.inputPorts ??= {})[edge.targetPortId] = port;
      for (const prior of Object.values(nextEdges) as Row[]) {
        if (prior.targetNodeId === targetId && prior.targetPortId === edge.targetPortId &&
          (!port?.allowMultiple || prior.sourceNodeId === next.sourceNodeId && prior.sourcePortId === next.sourcePortId)) delete nextEdges[prior.id];
      }
    }
    if (nextEdges[edge.id]) throw Error('Duplicate edge ' + edge.id);
    nextEdges[edge.id] = next;
  }
  project.edges = nextEdges;
  const remapped: typeof choices = {};
  for (const [scope, entries] of Object.entries(choices)) {
    for (const [family, selected] of Object.entries(entries)) {
      const owner = project.nodes[owners.get(selected) ?? ''];
      const newScope = owner?.id === scope || boards.some(b => b.id === selected && b.parentId === scope)
        ? owner.parentId ?? 'project' : owners.get(scope) ?? scope;
      const key = owner?.variantFamilyId ?? owner?.id ?? family;
      if (owner && entries[key] && entries[key] !== owner.id && !owners.has(entries[key])) continue;
      (remapped[newScope] ??= {})[key] = owner?.id ?? selected;
    }
  }
  if (project.variantChoices && boards.length) project.variantChoices = remapped;
  Object.assign(project, rewrite(project, owners));
  for (const node of Object.values(project.nodes) as Row[]) {
    if (node.filmTimelineSource?.kind === 'panel' && node.sceneId)
      node.sceneId = project.nodes[node.filmTimelineSource.ownerId]?.sceneId ?? node.sceneId;
  }
  for (const doc of Object.values(project.timelines) as Row[]) {
    for (const clip of doc.sequence) {
      const owner = project.nodes[clip.shotId] ?? project.nodes[clip.panelOrigin?.ownerId];
      if (owner?.sceneId) clip.sceneId = owner.sceneId;
    }
  }
  // Shots made directly under a scene before plans existed get a plan of their own.
  for (const shot of Object.values(project.nodes) as Row[]) {
    const scene = project.nodes[shot.parentId ?? ''];
    if (shot.stage !== 'shot' || scene?.stage !== 'scene') continue;
    const metadata = (shot.artifacts ??= {}).metadata ??= {};
    if (metadata.planId && scene.shotList?.some((p: Row) => p.id === metadata.planId)) continue;
    const id = 'plan_' + shot.id;
    if (scene.shotList?.some((p: Row) => p.id === id)) throw Error('Plan ID collision: ' + id);
    const plan = shotPlanSchema.parse({ id, label: shot.title || undefined, action: String(shot.prompt ?? '').slice(0, 2000), notes: '', linkedShotId: shot.id });
    scene.shotList = [...(scene.shotList ?? []), plan];
    scene.sketchSelections ??= {};
    metadata.planId = id;
    summary.plans++;
    summary.adoptedShots++;
  }
  validateProject(project as FilmProject);
  return { owners, summary };
}
function sceneBindings(node: Row): Row[] { return node.assetBindings ?? []; }

async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const result: string[] = [];
  for (const item of entries) {
    const file = join(dir, item.name);
    if (item.isDirectory()) result.push(...await files(file));
    else if (item.isFile()) result.push(file);
  }
  return result;
}

async function convertFile(root: string, file: string, raw: string, apply: boolean) {
  let project = JSON.parse(raw);
  const before = JSON.stringify(project);
  const { owners, summary } = convertSceneShotList(project);
  const changes = new Map<string,string>();
  if (JSON.stringify(project) !== before) {
    const studio = join(root, '.studio');
    for (const path of await files(join(studio, 'lineage'))) {
      const sha = path.split('/').at(-1)!.split('.')[0];
      if (!path.endsWith('.json') || !/^[a-f0-9]{64}$/.test(sha)) continue;
      const original = await readFile(path, 'utf8');
      if (hash(original) !== sha) throw Error('Invalid lineage digest ' + sha);
      const snapshot = rewrite(JSON.parse(original), owners);
      // Historical snapshots can hold panel fields that no longer exist (eyeline, keyframeApproval, ...).
      if (snapshot.panel) snapshot.panel = Object.fromEntries(Object.entries(snapshot.panel).filter(([k]) => k in panelInputsSchema.shape));
      const content = canonicalJson(lineageSnapshotSchema.parse(snapshot));
      const digest = hash(content);
      if (digest !== sha) {
        owners.set(sha, digest);
        changes.set(join(studio, 'lineage', digest + '.json'), content);
      }
    }
    project = rewrite(project, owners);
    const logs = [join(studio, 'generations.jsonl'), ...await files(join(studio, 'runs')), ...await files(join(studio, 'jobs'))];
    for (const path of logs.filter(p => p.endsWith('.jsonl') || p.endsWith('.json'))) {
      const source = await readFile(path, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (!source) continue;
      const convert = (line: string) => line.trim() ? JSON.stringify(rewrite(JSON.parse(line), owners)) : line;
      const result = path.endsWith('.json') ? convert(source) : source.split('\n').map(convert).join('\n');
      if (result !== source) changes.set(path, result);
    }
    validateProject(project);
    changes.set(file, JSON.stringify(project, null, 2) + '\n');
  }
  console.log(file, apply ? 'apply' : 'dry run', summary, 'files changed', changes.size);
  if (!apply || !changes.size) return;
  for (const path of changes.keys()) {
    if (path.includes('/lineage/')) continue;
    await copyFile(path, path + '.pre-scene-shotlist.bak', constants.COPYFILE_EXCL);
  }
  for (const [path, content] of changes) {
    const temp = path + '.scene-shotlist.tmp';
    await writeFile(temp, content, { flag: 'wx' });
    await rename(temp, path);
  }
}

export async function convertRoot(root: string, apply = false) {
  let failures = 0;
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const relative of ['project.json', '.studio/project.json']) {
      const path = join(root, dir.name, relative);
      try {
        const raw = await readFile(path, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; });
        if (raw) await convertFile(join(root, dir.name), path, raw, apply);
      } catch (error) {
        failures++;
        console.error(path, 'skipped:', error instanceof Error ? error.message : error);
      }
    }
  }
  return failures;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const root = args.find(a => a !== '--apply');
  if (!root) throw Error('Usage: convert-scene-shotlist.ts <projectsRoot> [--apply]');
  if (await convertRoot(root, args.includes('--apply'))) process.exitCode = 1;
}
