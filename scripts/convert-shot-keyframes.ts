import { appendFile, copyFile, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ShotKeyframes, StoryboardFrame, ShotPlan } from '../server/src/domain/storyboard.js';
import { parseLedger, isFailedAttemptEntry } from '../server/src/services/generationLedger.js';
import { createShot } from '../server/src/services/shotCreation.js';
import { planSignature } from '../server/src/domain/shotBundleReadiness.js';
import type { FilmProject } from '../server/src/services/projectService.js';

type OldPanel = Omit<ShotPlan, 'endFrame' | 'action'> & { beat?: string } & { endFrame?: StoryboardFrame; keyframeApproval?: ShotKeyframes['approval'] };

export function convertShotKeyframes(project: FilmProject) {
  const summary = { panels: 0, shotsCreated: 0, moved: 0, approvals: 0 };
  for (const board of Object.values(project.nodes)) {
    if (String(board.stage) !== 'storyboard') continue;
    for (const panel of (board as { storyboardPanels?: OldPanel[] }).storyboardPanels ?? []) {
      const all = new Map<string, StoryboardFrame>();
      for (const frame of [...(panel.frameTakes ?? []), panel.frame, panel.endFrame]) if (frame) all.set(frame.id, frame);
      const approval = panel.keyframeApproval;
      const takes: StoryboardFrame[] = [];
      const sketches: StoryboardFrame[] = [];
      for (const frame of all.values()) {
        const end = frame.which === 'end' || panel.endFrame?.id === frame.id;
        const moved = end || frame.compositionSource || frame.kind === 'keyframe';
        if (moved || approval?.startFrameId === frame.id || approval?.endFrameId === frame.id) {
          takes.push({ ...frame, kind: 'keyframe', which: end || approval?.endFrameId === frame.id ? 'end' : 'start' });
        }
        if (!moved) {
          const sketch = { ...frame };
          delete sketch.which;
          delete sketch.kind;
          delete sketch.compositionSource;
          sketches.push(sketch);
        }
      }
      if (!approval && !takes.length && !('endFrame' in panel) && !('keyframeApproval' in panel) &&
          ![...all.values()].some(frame => frame.which || frame.kind) && panel.frame?.id === sketches.at(-1)?.id) continue;
      summary.panels++;
      delete panel.endFrame;
      delete panel.keyframeApproval;
      panel.frameTakes = sketches;
      panel.frame = sketches.at(-1);
      if (approval || takes.length) {
        const existed = project.nodes[panel.linkedShotId ?? '']?.stage === 'shot';
        const { endFrame: _end, beat, ...rest } = panel;
        const plan = { ...rest, action: beat ?? '' };
        const shot = createShot(project, board, plan);
        panel.linkedShotId = shot.id;
        if (!existed) summary.shotsCreated++;
        const keys: ShotKeyframes = shot.keyframes ??= { takes: [], selection: {} };
        for (const take of takes) {
          if (!keys.takes.some(entry => entry.id === take.id)) { keys.takes.push(take); summary.moved++; }
        }
        if (approval) {
          summary.approvals++;
          keys.approval = { ...approval, planSignature: planSignature(project, board, plan), rehearsalId: shot.sourceRehearsal?.id };
        }
        const latest = (which: 'start' | 'end') => keys.takes.filter(t => t.which === which).at(-1)?.id;
        keys.selection = { startFrameId: keys.approval?.startFrameId ?? latest('start'), endFrameId: keys.approval?.endFrameId ?? latest('end') };
        keys.endFrame = latest('end') ? 'wanted' : 'none';
      }
    }
  }
  return summary;
}

export async function convertRoot(root: string, apply = false) {
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const relative of ['project.json', '.studio/project.json']) {
      const file = join(root, dir.name, relative);
      const raw = await readFile(file, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!raw) continue;
      const project = JSON.parse(raw) as FilmProject;
      const summary = convertShotKeyframes(project);
      console.log(file, apply ? 'apply' : 'dry run', summary);
      if (!apply || !summary.panels) continue;
      // Supersede moved rows by id in the append-only ledger. A copied sketch still belongs to the board.
      const projectRoot = join(root, dir.name);
      const ledger = await readFile(join(projectRoot, '.studio/generations.jsonl'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return '';
      });
      const rows = parseLedger(ledger.replace(/"panelId"\s*:/g, '"planId":')).flatMap(entry => {
        if (entry.kind !== 'frame' || isFailedAttemptEntry(entry) || !entry.nodeId || !entry.ref?.frameId) return [];
        const panel = (project.nodes[entry.nodeId] as { storyboardPanels?: OldPanel[] })?.storyboardPanels?.find(p => p.id === entry.ref?.planId);
        if (!panel?.linkedShotId || panel.frameTakes?.some(t => t.id === entry.ref?.frameId)) return [];
        const frame = project.nodes[panel.linkedShotId]?.keyframes?.takes.find(t => t.id === entry.ref?.frameId);
        if (!frame) return [];
        return [{ ...entry, nodeId: panel.linkedShotId, ref: { ...entry.ref, which: frame.which }, restore: { ...entry.restore, frame } }];
      });
      await copyFile(file, file + '.pre-shotflow.bak', constants.COPYFILE_EXCL);
      const temp = file + '.shotflow.tmp';
      await writeFile(temp, JSON.stringify(project, null, 2) + '\n', { flag: 'wx' });
      if (rows.length) await appendFile(join(projectRoot, '.studio/generations.jsonl'), '\n' + rows.map(row => JSON.stringify(row)).join('\n') + '\n');
      await rename(temp, file);
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  await convertRoot(args.find(arg => arg !== '--apply') ?? join(homedir(), 'Movies/VS_Projects'), args.includes('--apply'));
}
