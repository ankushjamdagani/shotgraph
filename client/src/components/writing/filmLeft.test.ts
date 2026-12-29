import { describe, expect, it } from 'vitest';
import type { ProjectReadinessReport } from '../../../../server/src/domain/readiness';
import type { FilmProject } from '../../types';
import type { CastEntry } from '../cast/castModel';
import { leftToDo } from './filmLeft';
import type { PipelineFlowModel } from './pipelineFlowModel';
import { openSteps, type StepFacts } from './stepChecks';

const emptyFacts: StepFacts = {
  hasStory: false,
  hasTreatment: false,
  hasScript: false,
  hasShots: false,
  hasPlannedScene: false,
  hasCut: false,
};

const emptyReport: ProjectReadinessReport = {
  readyForExport: true,
  blockerCount: 0,
  warningCount: 0,
  items: [],
  limits: {
    maxTimelinePlacements: 1000,
    maxMotionDurationSec: 3600,
    scope: 'Local single-user studio.',
  },
};

function makeProject(nodes: FilmProject['nodes'] = {}): FilmProject {
  return {
    id: 'p1',
    name: 'Test Film',
    projectRoot: '/tmp/test',
    aspectRatio: '16:9',
    fps: 24,
    nodes,
    scenes: [{ id: 'sc1', name: 'Scene 1', order: 0 }],
    timelines: {},
    assets: {},
  } as unknown as FilmProject;
}

function makeModel(scenes: object[][] = []): PipelineFlowModel {
  return {
    scenes: scenes.map((shots, index) => ({
      index,
      shots,
      uncoveredBeats: [],
      scriptScene: { id: `sc${index + 1}`, slugline: `INT. ROOM ${index + 1}`, elements: [] },
    })),
  } as unknown as PipelineFlowModel;
}

function makeCast(entries: Array<{ id: string; name: string; missing: ('picture' | 'voice')[] }>): CastEntry[] {
  return entries.map(({ id, name, missing }) => ({
    asset: { id, name, category: 'character', variants: [], defaultVariantId: 'v1' },
    variant: { id: 'v1', name: 'Default', prompt: '' },
    missing,
    shotCount: 1,
  })) as unknown as CastEntry[];
}

describe('leftToDo', () => {
  it('returns only the first step and readiness items for an empty film', () => {
    const groups = leftToDo({
      project: makeProject(),
      open: openSteps(emptyFacts),
      model: makeModel(),
      filmCast: [],
      report: {
        ...emptyReport,
        readyForExport: false,
        blockerCount: 1,
        items: [{ id: 'timeline-empty', severity: 'blocker', category: 'timeline', message: 'Active Video cut has no placed clips.' }],
      },
    });
    expect(groups.map((g) => g.title)).toEqual(['To make', 'Before export']);
    expect(groups[0].rows).toEqual([
      {
        id: 'make:treatment:film:',
        text: 'Choose the look',
        isNext: true,
        action: { kind: 'go-next', label: 'Go', step: 'treatment', sceneIndex: undefined, planId: undefined },
      },
    ]);
    expect(groups[1].rows[0]).toMatchObject({
      id: 'timeline-empty',
      text: 'Active Video cut has no placed clips.',
      severity: 'blocker',
    });
  });

  it('returns nothing when everything is complete', () => {
    const allOpen = openSteps({
      hasStory: true,
      hasTreatment: true,
      hasScript: true,
      hasShots: true,
      hasPlannedScene: true,
      hasCut: true,
    });
    const groups = leftToDo({
      project: makeProject(),
      open: allOpen,
      model: makeModel([[{ plan: { id: 'sh1', action: 'Walks.' }, rehearsalState: 'approved', bestLayer: 'take', dots: {} }]]),
      filmCast: [],
      report: emptyReport,
    });
    expect(groups).toEqual([]);
  });

  it('orders groups as Changed since, To make, Cast and places, Before export', () => {
    const allOpen = openSteps({
      hasStory: true,
      hasTreatment: true,
      hasScript: true,
      hasShots: true,
      hasPlannedScene: true,
      hasCut: true,
    });
    const project = makeProject({
      story1: { id: 'story1', stage: 'story', title: 'Story', isStale: true } as FilmProject['nodes'][string],
      script1: { id: 'script1', stage: 'script', title: 'Script', isStale: true } as FilmProject['nodes'][string],
      take1: { id: 'take1', stage: 'video_take', title: 'Shot 1 Take', isStale: true } as unknown as FilmProject['nodes'][string],
      shot2: { id: 'shot2', stage: 'shot', title: 'Shot 2' } as FilmProject['nodes'][string],
    });
    const groups = leftToDo({
      project,
      open: allOpen,
      model: makeModel([
        [{ plan: { id: 'a', action: 'A.' }, rehearsalState: 'none', bestLayer: 'plan', dots: {} }],
        [],
      ]),
      filmCast: makeCast([{ id: 'mara', name: 'Mara', missing: ['voice', 'picture'] }]),
      report: {
        ...emptyReport,
        readyForExport: false,
        blockerCount: 1,
        warningCount: 4,
        items: [
          { id: 'stale-node:story1', severity: 'warning', category: 'stale', nodeId: 'story1', message: 'Story is stale' },
          { id: 'stale-node:script1', severity: 'warning', category: 'stale', nodeId: 'script1', message: 'Script is stale' },
          { id: 'stale-node:take1', severity: 'warning', category: 'stale', nodeId: 'take1', message: 'Shot 1 Take is stale: upstream changed.' },
          { id: 'warn-1', severity: 'warning', category: 'coverage', nodeId: 'shot2', message: 'Shot 2 has no real video Take.' },
          { id: 'block-1', severity: 'blocker', category: 'timeline', message: 'Active Video cut has no placed clips.' },
        ],
      },
      activeStoryId: 'story1',
      activeScriptId: 'script1',
    });

    expect(groups.map((g) => g.title)).toEqual(['Changed since', 'To make', 'Cast and places', 'Before export']);

    // Changed since: active story & script get Keep/Review; other stale node gets Open; duplicate active stale items are excluded.
    expect(groups[0].rows.map((r) => r.id)).toEqual(['changed-story', 'changed-script', 'stale-node:take1']);
    expect(groups[0].rows[0]).toMatchObject({
      text: 'The idea is newer than the story',
      secondaryAction: { kind: 'keep-story', label: 'Keep' },
      action: { kind: 'review-story', label: 'Review' },
    });
    expect(groups[0].rows[1]).toMatchObject({
      text: 'The story is newer than the script',
      secondaryAction: { kind: 'keep-script', label: 'Keep' },
      action: { kind: 'review-script', label: 'Review' },
    });
    expect(groups[0].rows[2]).toMatchObject({
      text: 'Shot 1 Take is stale: upstream changed.',
      action: { kind: 'open-node', label: 'Open', nodeId: 'take1' },
    });

    // To make: all three that apply, only the first has isNext: true.
    expect(groups[1].rows.map((r) => r.text)).toEqual(['Plan 1 scene', '1 camera to finish', '1 take to make']);
    expect(new Set(groups[1].rows.map((r) => r.id)).size).toBe(3);
    expect(groups[1].rows.map((r) => Boolean(r.isNext))).toEqual([true, false, false]);

    // Before export: blockers first, then warnings, excluding stale.
    expect(groups[3].rows.map((r) => r.id)).toEqual(['block-1', 'warn-1']);
    expect(groups[3].rows[0].action).toBeUndefined();
    expect(groups[3].rows[1].action).toEqual({ kind: 'open-node', label: 'Open', nodeId: 'shot2' });
  });

  it('formats singular, pair, and grouped cast names with card vs list actions', () => {
    const allOpen = openSteps({
      hasStory: true,
      hasTreatment: true,
      hasScript: true,
      hasShots: true,
      hasPlannedScene: true,
      hasCut: true,
    });
    const model = makeModel([[{ plan: { id: 'a', action: 'A.' }, rehearsalState: 'approved', bestLayer: 'take', dots: {} }]]);

    const one = leftToDo({
      project: makeProject(),
      open: allOpen,
      model,
      filmCast: makeCast([{ id: 'sb', name: 'Signal box', missing: ['picture'] }]),
      report: emptyReport,
    });
    expect(one[0].rows).toEqual([
      {
        id: 'cast-no-picture',
        text: 'Signal box has no picture',
        action: { kind: 'open-asset', label: 'Open', assetId: 'sb' },
      },
    ]);

    const two = leftToDo({
      project: makeProject(),
      open: allOpen,
      model,
      filmCast: makeCast([
        { id: 'm', name: 'Mara', missing: ['voice'] },
        { id: 'e', name: 'Eli', missing: ['voice'] },
      ]),
      report: emptyReport,
    });
    expect(two[0].rows[0]).toEqual({
      id: 'cast-no-voice',
      text: 'Mara and Eli have no voice',
      action: { kind: 'open-cast', label: 'Open' },
    });

    const four = leftToDo({
      project: makeProject(),
      open: allOpen,
      model,
      filmCast: makeCast([
        { id: 'm', name: 'Mara', missing: ['voice'] },
        { id: 'e', name: 'Eli', missing: ['voice'] },
        { id: 'f', name: 'Finn', missing: ['voice'] },
        { id: 't', name: 'Tom', missing: ['voice'] },
      ]),
      report: emptyReport,
    });
    expect(four[0].rows[0].text).toBe('Mara, Eli and 2 more have no voice');
  });
});
