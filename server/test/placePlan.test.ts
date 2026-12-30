import { CAMERA_PRESETS } from '../src/domain/cameraPackage.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import Fastify from 'fastify';
import { makeShot } from '../places-runtime/shot.js';
import { projectAssetSchema } from '../src/domain/assets.js';
import { placeFiles } from '../src/domain/builtPlace.js';
import type { PlacePlan, PlacePlanInput, PlacePlanObject, PlacePlanStoredData } from '../src/domain/placePlan.js';
import { registerBuiltPlaceRoutes } from '../src/routes/builtPlaceRoutes.js';
import {
  deterministicGzip,
  listPlaceJobs,
  startPlacePlanJob,
  validatePlaceViews,
} from '../src/services/builtPlaces.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../src/services/projectFormat.js';
import { cancelProjectJob } from '../src/services/projectJobs.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import '../src/services/projectValidation.js';
import { planBoxes } from '../src/services/placePlan/boxes.js';
import { checkPlan } from '../src/services/placePlan/check.js';
import { extractPlaceInput } from '../src/services/placePlan/input.js';
import { planBuiltPlace } from '../src/services/placePlan/plan.js';
import { applyRepair, withoutOldShots } from '../src/services/placePlan/repair.js';
import { buildSiteArtifacts } from '../src/services/placePlan/site.js';

function makeObjects(count = 18): PlacePlanObject[] {
  const list: PlacePlanObject[] = [
    {
      id: 'ground.pad',
      what: 'Packed gravel yard',
      center: [0, 0.02, 0],
      size: [30, 0.04, 30],
      turn: 0,
      solid: false,
      part: 'yard',
    },
    {
      id: 'crate.low',
      what: 'Weathered wooden crate',
      center: [3, 0.4, 2],
      size: [1.2, 0.8, 1.2],
      turn: 0,
      solid: true,
      part: 'yard',
    },
    {
      id: 'pillar.tall',
      what: 'Concrete support column',
      center: [-4, 1.5, 4],
      size: [0.8, 3.0, 0.8],
      turn: 15,
      solid: true,
      part: 'yard',
    },
  ];
  for (let i = list.length; i < count; i += 1) {
    list.push({
      id: `prop.item-${i}`,
      what: `Set dressing prop ${i}`,
      center: [-8 + (i % 5) * 3, 0.25, -8 - Math.floor(i / 5) * 2],
      size: [0.5, 0.5, 0.5],
      turn: 0,
      solid: true,
      part: 'props',
    });
  }
  return list;
}

function makeBaseInput(): PlacePlanInput {
  return {
    filmLook: {
      renderStyle: 'photographic',
      monochrome: false,
      style: ['Lighting Mood: golden_hour'],
    },
    aspectRatio: '16:9',
    places: [{ name: 'Courtyard', description: 'Open stone courtyard' }],
    performers: [
      { name: 'Scout', description: 'Young runner' },
      { name: 'Companion', description: 'Friend' },
    ],
    scenes: [
      {
        slugline: 'EXT. COURTYARD - DAY',
        time: 'DAY',
        objective: 'Cross the yard',
        elements: ['Scout walks across the yard.'],
        shots: [
          {
            id: 'sh-1',
            label: 'Master walk',
            action: 'Scout walks left to right',
            shotType: 'MS',
            lens: '35mm',
            movement: 'Tracking',
            travel: 'L->R',
            duration: 4,
          },
          {
            id: 'sh-2',
            label: 'Close look',
            action: 'Push in on Scout',
            shotType: 'MCU',
            lens: '50mm',
            movement: 'Push-In',
            travel: 'still',
            duration: 4,
          },
        ],
      },
    ],
  };
}

function makeBasePlan(): PlacePlan {
  return {
    name: 'Stone Courtyard',
    period: '1970s, coastal town, late afternoon',
    summary: 'A quiet stone courtyard behind an old workshop.',
    area: { min: [-12, -12], max: [12, 12] },
    objects: makeObjects(18),
    small: ['tin bucket', 'coiled rope', 'chalk mark on wall'],
    light: 'Low warm sun from the west, cool shadow fill.',
    performers: [
      { name: 'Scout', height: 1.6 },
      { name: 'Companion', height: 1.4 },
    ],
    shots: [
      {
        id: 'sh-1',
        why: 'Follows Scout crossing the courtyard left to right.',
        camera: [
          { t: 0, position: [-1, 1.2, 4.0], target: [-1, 0.8, 0], mm: 35 },
          { t: 4, position: [1, 1.2, 4.0], target: [1, 0.8, 0], mm: 35 },
        ],
        marks: [
          {
            name: 'Scout',
            main: true,
            keys: [
              { t: 0, position: [-1, 0, 0] },
              { t: 4, position: [1, 0, 0] },
            ],
            visible: [0, 4],
          },
          {
            name: 'Companion',
            main: false,
            keys: [{ t: 0, position: [0, 0, -1] }],
            visible: [0, 4],
          },
        ],
      },
      {
        id: 'sh-2',
        why: 'Pushes in to hold Scout as they pause.',
        camera: [
          { t: 0, position: [1.2, 1.1, 3.0], target: [1.2, 0.8, 0], mm: 50 },
          { t: 4, position: [1.2, 1.0, 2.0], target: [1.2, 0.8, 0], mm: 50 },
        ],
        marks: [
          {
            name: 'Scout',
            main: true,
            keys: [
              { t: 0, position: [1.2, 0, 0] },
              { t: 4, position: [1.2, 0, 0] },
            ],
            visible: [0, 4],
          },
        ],
      },
    ],
  };
}

function makePlannableProject(root: string): FilmProject {
  const now = new Date().toISOString();
  return {
    id: 'proj_place_plan',
    name: 'Place Plan Test',
    projectRoot: root,
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    revision: 0,
    fps: 24,
    aspectRatio: '16:9',
    // The canned plans below use lenses for a 36 mm wide sensor.
    camera: CAMERA_PRESETS.full_frame,
    basePresetId: 'noir',
    activeScriptId: 'script_1',
    scenes: [],
    nodes: {
      script_1: {
        id: 'script_1',
        title: 'Script',
        stage: 'script',
        position: { x: 0, y: 0 },
        metadata: { status: 'ready', createdAt: now, updatedAt: now },
        artifacts: {
          scenes: [
            {
              id: 'sc_1',
              setting: 'EXT',
              locationId: 'loc_courtyard',
              slugline: 'EXT. COURTYARD - DAY',
              timeOfDay: 'DAY',
              objective: 'Cross the yard',
              elements: [{ id: 'e1', kind: 'action', description: 'Scout walks across the yard.' }],
            },
            {
              id: 'sc_empty',
              setting: 'EXT',
              locationId: 'loc_noshots',
              slugline: 'EXT. DOCK - DAY',
              timeOfDay: 'DAY',
              objective: 'Wait',
              elements: [{ id: 'e2', kind: 'action', description: 'Waves lap the pier.' }],
            },
          ],
        },
      },
      scene_1: {
        id: 'scene_1',
        title: 'Scene 1',
        stage: 'scene',
        parentId: 'script_1',
        position: { x: 100, y: 0 },
        metadata: { status: 'ready', createdAt: now, updatedAt: now },
        artifacts: { scriptSceneId: 'sc_1' },
        shotList: [
          {
            id: 'sh-1',
            label: 'Master walk',
            action: 'Scout walks left to right',
            shotType: 'MS',
            lens: '35mm',
            movement: 'Tracking',
            travel: 'L->R',
            duration: 4,
            subjectAssetIds: ['char_scout'],
          },
          {
            id: 'sh-2',
            label: 'Close look',
            action: 'Push in on Scout',
            shotType: 'MCU',
            lens: '50mm',
            movement: 'Push-In',
            travel: 'still',
            duration: 4,
            subjectAssetIds: ['char_scout'],
          },
        ],
      },
      scene_noshots: {
        id: 'scene_noshots',
        title: 'Scene No Shots',
        stage: 'scene',
        parentId: 'script_1',
        position: { x: 200, y: 0 },
        metadata: { status: 'ready', createdAt: now, updatedAt: now },
        artifacts: { scriptSceneId: 'sc_empty' },
        shotList: [],
      },
    } as any,
    edges: {},
    timelines: {},
    styleMarkdown: '',
    styleTokens: {},
    assets: {
      loc_courtyard: projectAssetSchema.parse({
        id: 'loc_courtyard',
        name: 'Courtyard',
        category: 'environment',
        coreDescription: 'Open stone courtyard',
        defaultVariantId: 'v1',
        variants: [{ id: 'v1', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
      loc_noshots: projectAssetSchema.parse({
        id: 'loc_noshots',
        name: 'Dock',
        category: 'environment',
        coreDescription: 'Quiet dock',
        defaultVariantId: 'v2',
        variants: [{ id: 'v2', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
      loc_harbour: projectAssetSchema.parse({
        id: 'loc_harbour',
        name: 'Harbour',
        category: 'environment',
        coreDescription: 'Empty harbour',
        defaultVariantId: 'v3',
        variants: [{ id: 'v3', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
      char_scout: projectAssetSchema.parse({
        id: 'char_scout',
        name: 'Scout',
        category: 'character',
        coreDescription: 'Young runner',
        defaultVariantId: 'v4',
        variants: [{ id: 'v4', label: 'Default', angle: 'wide_plate', createdAt: now }],
        createdAt: now,
        updatedAt: now,
      }),
    },
  };
}

function makeFakeSavePlace() {
  let verSeq = 0;
  return vi.fn(async (project: FilmProject, opts: any) => {
    opts.onPhase?.('Building the 3D set');
    opts.onPhase?.('Saving files');
    verSeq += 1;
    const placeId = opts.placeId ?? 'place_plan_1';
    const versionId = `ver_${verSeq}`;
    const files = placeFiles(placeId, versionId);
    const absManifest = path.join(project.projectRoot, files.manifest);
    await fs.mkdir(path.dirname(absManifest), { recursive: true });
    await fs.writeFile(absManifest, JSON.stringify({ version: 1, zones: [], views: opts.views }, null, 2));
    if (opts.planData) {
      await fs.writeFile(
        path.join(project.projectRoot, files.plan),
        deterministicGzip(JSON.stringify(opts.planData)),
      );
    }
    const now = new Date().toISOString();
    const placeName = opts.name ?? 'Courtyard Plan';
    const updated = await ProjectService.mutateProject(project.projectRoot, (fresh) => {
      fresh.builtPlaces = fresh.builtPlaces ?? {};
      const ver = {
        id: versionId,
        kind: opts.kind ?? 'plan',
        createdAt: now,
        ...(opts.note ? { note: opts.note } : {}),
        cost: { draws: 1, triangles: 12, bytes: 128, lights: 1 },
      };
      if (fresh.builtPlaces[placeId]) {
        fresh.builtPlaces[placeId].name = placeName;
        fresh.builtPlaces[placeId].versionId = versionId;
        fresh.builtPlaces[placeId].versions.push(ver);
        fresh.builtPlaces[placeId].updatedAt = now;
      } else {
        fresh.builtPlaces[placeId] = {
          id: placeId,
          name: placeName,
          versionId,
          versions: [ver],
          createdAt: now,
          updatedAt: now,
        };
      }
      for (const aid of opts.assetIds ?? []) {
        if (fresh.assets?.[aid]) fresh.assets[aid].builtPlaceId = placeId;
      }
    });
    return {
      placeId,
      versionId,
      place: updated.builtPlaces![placeId],
      project: updated,
      manifest: {
        version: 1,
        seed: 1,
        environment: {},
        zones: [],
        lights: [],
        materials: {},
        views: opts.views,
        cost: { draws: 1, triangles: 12, bytes: 128, lights: 1 },
      },
    };
  });
}

describe('placePlan ported rules and input', () => {
  it('uses only the active scene and leaves out shots that need no camera', () => {
    const project = makePlannableProject('/tmp/unused');
    const scene = project.nodes.scene_1;
    project.nodes.other = { ...scene, id: 'other', versionOfId: scene.id, shotList: [] };
    const insert = scene.shotList![0];
    insert.shotType = 'Insert';
    insert.movement = 'Static';
    const ids = () => extractPlaceInput(project, ['loc_courtyard']).scenes[0].shots?.map(shot => shot.id);
    expect(ids()).toEqual(['sh-2']);
    insert.noCamera = false;
    expect(ids()).toEqual(['sh-1', 'sh-2']);
  });

  it('extractPlaceInput handles active script, shot placed elsewhere, scene without shots, and errors', () => {
    const project = {
      name: 'Secret Project Name',
      projectRoot: '/tmp/secret/path',
      aspectRatio: '16:9',
      activeScriptId: 'script_active',
      styleTokens: {
        imageTreatment: { renderStyle: 'photographic', monochrome: true },
        typography: { displayFont: 'Inter', bodyFont: 'Mono' },
      },
      styleMarkdown: [
        '# PROJECT STYLE GUIDE',
        '### 1. Palette & Surface',
        '- Background: `#111111`',
        '### 2. Photographed Image & Lighting',
        '- Render style: photographic',
        '- Lighting Mood: `noir`',
        '### 3. Typography',
        '- Display Font: `Inter`',
      ].join('\n'),
      assets: {
        loc_a: { name: 'Harbor Pier', category: 'environment', coreDescription: 'Wooden pier in fog' },
        loc_b: { name: 'Back Alley', category: 'environment', coreDescription: 'Narrow brick alley' },
        loc_empty: { name: 'Harbour', category: 'environment', coreDescription: 'Empty harbour' },
        char_1: { name: 'Mara', category: 'character', coreDescription: 'Dockworker in coat' },
      },
      nodes: {
        script_old: {
          id: 'script_old',
          stage: 'script',
          artifacts: {
            scenes: [
              { id: 'sc_old', locationId: 'loc_a', slugline: 'EXT. OLD - DAY', timeOfDay: 'DAY', objective: 'Old', elements: [] },
            ],
          },
        },
        script_active: {
          id: 'script_active',
          stage: 'script',
          artifacts: {
            scenes: [
              {
                id: 'sc_1',
                locationId: 'loc_a',
                slugline: 'EXT. HARBOR PIER - NIGHT',
                timeOfDay: 'NIGHT',
                objective: 'Wait for the boat',
                elements: [
                  { id: 'e1', kind: 'action', description: 'Fog rolls over the planks.' },
                  { id: 'e2', kind: 'dialogue', speakerId: 'char_1', speaker: 'Mara', line: 'On time.' },
                ],
              },
              {
                id: 'sc_2',
                locationId: 'loc_a',
                slugline: 'EXT. HARBOR PIER - DAWN',
                timeOfDay: 'DAWN',
                objective: 'Quiet aftermath',
                elements: [{ id: 'e3', kind: 'action', description: 'Empty pier.' }],
              },
            ],
          },
        },
        scene_1: {
          id: 'scene_1',
          stage: 'scene',
          parentId: 'script_active',
          artifacts: {
            scriptSceneId: 'sc_1',
            environment: { weather: 'fog', practicals: ['pier lantern'] },
          },
          shotList: [
            {
              id: 's1',
              label: 'Pier wide',
              action: 'Mara waits',
              shotType: 'WS',
              lens: '24mm',
              movement: 'Static',
              travel: 'still',
              duration: 5,
              traceId: 'trace-123',
              frame: { id: 'f1', mediaUrl: '/x.png' },
              notes: '',
            },
            {
              id: 's2',
              label: 'Alley cutaway',
              action: 'Shadow in alley',
              shotType: 'MS',
              lens: '50mm',
              locationId: 'loc_b',
              duration: 3,
            },
          ],
        },
        scene_2: {
          id: 'scene_2',
          stage: 'scene',
          parentId: 'script_active',
          artifacts: { scriptSceneId: 'sc_2' },
          shotList: [],
        },
      },
    };

    const outA = extractPlaceInput(project, ['loc_a']);
    expect((outA as any).name).toBeUndefined();
    expect((outA as any).projectRoot).toBeUndefined();
    expect(outA.filmLook?.renderStyle).toBe('photographic');
    expect(outA.filmLook?.monochrome).toBe(true);
    expect(outA.filmLook?.style?.some((l) => l.includes('noir'))).toBe(true);
    expect(outA.filmLook?.style?.some((l) => /Inter|Background/i.test(l))).toBe(false);
    expect(outA.places).toHaveLength(1);
    expect(outA.performers).toHaveLength(1);
    expect(outA.performers?.[0].name).toBe('Mara');
    expect(outA.scenes).toHaveLength(2);
    expect(outA.scenes[0].shots).toHaveLength(1);
    expect(outA.scenes[0].shots?.[0].id).toBe('s1');
    expect((outA.scenes[0].shots?.[0] as any).traceId).toBeUndefined();
    expect((outA.scenes[0].shots?.[0] as any).frame).toBeUndefined();
    expect(outA.scenes[0].shots?.[0].notes).toBeUndefined();
    expect(outA.scenes[1].shots).toBeUndefined();

    const outB = extractPlaceInput(project, ['loc_b']);
    expect(outB.scenes).toHaveLength(1);
    expect(outB.scenes[0].shots).toHaveLength(1);
    expect(outB.scenes[0].shots?.[0].id).toBe('s2');

    expect(() => extractPlaceInput(project, ['missing_asset'])).toThrow(/Unknown place asset/);
    expect(() => extractPlaceInput(project, ['loc_empty'])).toThrow('Harbour has no scenes yet.');
  });

  it("gives the planner the lens that frames the same width on the place's 36 mm sensor", () => {
    const lens = (camera?: FilmProject['camera'], aspectRatio = '16:9') =>
      extractPlaceInput({ ...makePlannableProject('/tmp/unused'), camera, aspectRatio }, ['loc_courtyard']).scenes[0].shots?.[0].lens;
    expect(lens(CAMERA_PRESETS.full_frame)).toBe('35mm');
    expect(lens(CAMERA_PRESETS.super35)).toBe('50.6mm');
    expect(lens()).toBe('50.6mm');
    // A tall frame uses less of the sensor's width.
    expect(lens(CAMERA_PRESETS.full_frame, '9:16')).toBe('93.3mm');
  });

  it('refuses when extracted scenes have no planned shots', () => {
    const project = makePlannableProject('/tmp/unused');
    expect(() => extractPlaceInput(project, ['loc_noshots'])).toThrow('Plan the shots of these scenes first.');
  });

  it('base plan passes all 10 rules', () => {
    expect(checkPlan(makeBaseInput(), makeBasePlan())).toEqual([]);
  });

  it('Rule 1 (format): rejects unknown keys, wrong object count, missing shot, bad id', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan() as any;
    plan.extra = 1;
    plan.objects = plan.objects.slice(0, 10);
    plan.objects[0].id = 'Bad_ID';
    plan.shots.pop();
    const problems = checkPlan(input, plan);
    const rules = new Set(problems.map((p) => p.rule));
    expect(rules.has('format')).toBe(true);
    expect(problems.some((p) => /unknown key/.test(p.message))).toBe(true);
    expect(problems.some((p) => /18 to 40/.test(p.message))).toBe(true);
    expect(problems.some((p) => /Missing shot "sh-2"/.test(p.message))).toBe(true);
  });

  it('Rule 2 (time): rejects non-zero start, non-rising keys, and exceeding duration', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[0].camera[0].t = 0.5;
    plan.shots[1].camera[1].t = 5;
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'time' && /must start at 0/.test(p.message))).toBe(true);
    expect(problems.some((p) => p.rule === 'time' && /exceeds duration/.test(p.message))).toBe(true);
  });

  it('Rule 3 (lens): rejects mm outside 10% of input lens', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[0].camera[1].mm = 50;
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'lens' && p.shot === 'sh-1')).toBe(true);
  });

  it('Rule 4 (in-frame): rejects performer outside frame', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[0].marks[0].keys[1].position = [8, 0, 0];
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'in-frame' && p.shot === 'sh-1' && p.object === 'Scout')).toBe(true);
  });

  it('Rule 5 (size): rejects wrong shot size and allows 4x upper limit under 0.5 m', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[0].camera[1].position = [1, 1.2, 20];
    plan.shots[0].camera[1].target = [1, 0.8, 0];
    const failProblems = checkPlan(input, plan);
    expect(failProblems.some((p) => p.rule === 'size' && p.shot === 'sh-1')).toBe(true);

    const smallInput = makeBaseInput();
    smallInput.scenes[0].shots = [smallInput.scenes[0].shots![0]];
    smallInput.scenes[0].shots![0].shotType = 'CU';
    const smallPlan = makeBasePlan();
    smallPlan.performers[0].height = 0.4;
    smallPlan.shots = [smallPlan.shots[0]];
    smallPlan.shots[0].camera = [
      { t: 0, position: [-1, 0.2, 1.5], target: [-1, 0.2, 0], mm: 35 },
      { t: 4, position: [1, 0.2, 1.5], target: [1, 0.2, 0], mm: 35 },
    ];
    const passProblems = checkPlan(smallInput, smallPlan);
    expect(passProblems.some((p) => p.rule === 'size')).toBe(false);
  });

  it('Rule 6 (direction): rejects wrong travel direction and moving still performer', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[0].marks[0].keys = [
      { t: 0, position: [1, 0, 0] },
      { t: 4, position: [-1, 0, 0] },
    ];
    plan.shots[1].marks[0].keys = [
      { t: 0, position: [1.2, 0, 0] },
      { t: 4, position: [2.5, 0, 0] },
    ];
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'direction' && p.shot === 'sh-1')).toBe(true);
    expect(problems.some((p) => p.rule === 'direction' && p.shot === 'sh-2')).toBe(true);
  });

  it.each(['Pan Left', 'tilt_down', 'Crane Up'])('checks camera movement for %s', movement => {
    const input = makeBaseInput();
    input.scenes[0].shots![0].movement = movement;
    const plan = makeBasePlan();
    const [first, last] = plan.shots[0].camera;
    last.position = [...first.position];
    last.target = [...first.target];
    const invalid = () => checkPlan(input, plan).some(p => p.rule === 'movement' && p.shot === 'sh-1');
    expect(invalid()).toBe(true);
    if (movement === 'Pan Left') last.target[0] -= 1;
    if (movement === 'tilt_down') last.target[1] -= 1;
    if (movement === 'Crane Up') last.position[1] += 1;
    expect(invalid()).toBe(false);
  });

  it('Rule 7 (movement): rejects Push-In that does not get 10% closer', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[1].camera[1].position = [1.2, 1.1, 2.95];
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'movement' && p.shot === 'sh-2')).toBe(true);
  });

  it('Rule 8 (clear-camera): rejects camera below ground, inside solid, or blocked sightline', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.objects[2].center = [1.2, 1.5, 1.2];
    plan.objects[2].size = [1.0, 3.0, 0.4];
    plan.objects[2].turn = 0;
    plan.shots[0].camera[0].position[1] = 0.01;
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'clear-camera' && p.shot === 'sh-1')).toBe(true);
    expect(problems.some((p) => p.rule === 'clear-camera' && p.shot === 'sh-2')).toBe(true);
  });

  it('Rule 9 (marks): rejects feet inside solid or floating above 0.05, allows standing on top', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[1].marks[0].keys = [
      { t: 0, position: [3, 0.8, 2] },
      { t: 4, position: [3, 0.8, 2] },
    ];
    plan.shots[1].camera = [
      { t: 0, position: [3, 1.6, 5.0], target: [3, 1.5, 2], mm: 50 },
      { t: 4, position: [3, 1.6, 4.0], target: [3, 1.5, 2], mm: 50 },
    ];
    expect(checkPlan(input, plan)).toEqual([]);

    plan.shots[1].marks[0].keys[0].position = [3, 0.4, 2];
    plan.shots[0].marks[0].keys[0].position = [-1, 0.5, 0];
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'marks' && p.shot === 'sh-1' && /must stand on an object/.test(p.message))).toBe(true);
    expect(problems.some((p) => p.rule === 'marks' && p.shot === 'sh-2' && /inside solid/.test(p.message))).toBe(true);
  });

  it('Rule 10 (continuity): rejects performer jumping >= 6 m between consecutive shots', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    plan.shots[1].marks[0].keys = [
      { t: 0, position: [8, 0, 0] },
      { t: 4, position: [8, 0, 0] },
    ];
    plan.shots[1].camera = [
      { t: 0, position: [8, 1.1, 3.0], target: [8, 0.8, 0], mm: 50 },
      { t: 4, position: [8, 1.0, 2.0], target: [8, 0.8, 0], mm: 50 },
    ];
    const problems = checkPlan(input, plan);
    expect(problems.some((p) => p.rule === 'continuity' && p.shot === 'sh-2' && p.object === 'Scout')).toBe(true);
  });

  it('buildSiteArtifacts produces valid site passing makeShot, about, standIns, and brief', () => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    const { site, brief } = buildSiteArtifacts(input, plan);
    const shot = makeShot(site);
    expect(shot.ids).toHaveLength(plan.objects.length);
    expect(shot.scouts['shot-1']).toBeDefined();
    expect(shot.scouts['shot-2']).toBeDefined();
    expect(shot.scouts.high).toBeDefined();
    expect(shot.scouts.reverse).toBeDefined();
    expect(shot.standIns).toBeDefined();
    expect(shot.trackStandIns(0.5)).toHaveLength(2);
    expect(site.about?.['shot-1']).toEqual({ label: 'Master walk', why: plan.shots[0].why });
    expect(site.about?.['shot-2']).toEqual({ label: 'Close look', why: plan.shots[1].why });
    expect(site.about?.high).toBeUndefined();
    expect(site.about?.reverse).toBeUndefined();
    for (const obj of plan.objects) {
      expect(brief.includes(obj.id)).toBe(true);
    }
  });

  it('checkPlan closes the ways to pass without showing the performer', () => {
    const messages = (change: (plan: PlacePlan, input: PlacePlanInput) => void) => {
      const input = makeBaseInput();
      const plan = makeBasePlan();
      change(plan, input);
      return checkPlan(input, plan).map((p) => p.message).join('\n');
    };
    expect(messages(() => {})).toBe('');
    expect(
      messages((plan, input) => {
        input.scenes[0].shots![0].action = 'Scout crosses the yard.';
        plan.shots[0].marks = [];
      }),
    ).toMatch(/has no marks, but its action names Scout/);
    expect(
      messages((plan) => {
        plan.shots[0].marks[0].visible = [0, 0.1];
      }),
    ).toMatch(/visible for less than half/);
    expect(
      messages((plan) => {
        plan.objects[0] = { ...plan.objects[0], center: [0, 0.2, 0], size: [0.4, 0.4, 0.4], turn: 0, solid: true };
      }),
    ).toMatch(/"Scout" walks through solid/);
  });

  it.each([1.5, 15, 400])('planBoxes gives a set of any size a sun the runtime accepts, at %f m', (half) => {
    const plan = makeBasePlan();
    plan.area = { min: [-half, -half], max: [half, half] };
    const { environment } = planBoxes(plan) as { environment: { sun: { size: number } } };
    expect(environment.sun.size).toBeGreaterThanOrEqual(5);
    expect(environment.sun.size).toBeLessThanOrEqual(200);
  });

  it('planBoxes lets the camera see through what is not solid, but not through the ground', () => {
    const plan = makeBasePlan();
    const make = (id: string, height: number, solid: boolean) => ({ ...plan.objects[0], id, center: [0, height / 2, 0] as [number, number, number], size: [2, height, 2] as [number, number, number], solid });
    plan.objects = [make('wall', 3, true), make('window', 2, false), make('road', 0.1, false)];
    const world = planBoxes(plan) as { materials: Record<string, { type: string }>; nodes: Array<{ children: Array<{ material: string }> }> };
    expect(world.nodes.map(({ children }) => world.materials[children[0].material].type)).toEqual(['paint', 'glass', 'paint']);
  });

  it('planBoxes draws every object where the plan puts it', () => {
    const plan = makeBasePlan();
    plan.objects[1].turn = 30;
    const world = planBoxes(plan) as { nodes: Array<{ id: string; at: number[]; rot: number[]; children: Array<{ size: number[] }> }> };
    expect(world.nodes.map((n) => n.id)).toEqual(plan.objects.map((o) => o.id));
    expect(world.nodes[1].at).toEqual(plan.objects[1].center);
    expect(world.nodes[1].rot).toEqual([0, 30, 0]);
    // It stands on the ground, so it may be some millimetres bigger than planned.
    world.nodes[1].children[0].size.forEach((n, axis) => {
      expect(Math.abs(n - plan.objects[1].size[axis])).toBeLessThan(0.02);
    });
  });
});

describe('validatePlaceViews with standIns and about', () => {
  it('accepts standIns and about and refuses unknown view names', () => {
    const { site } = buildSiteArtifacts(makeBaseInput(), makeBasePlan());
    expect(() => validatePlaceViews(site)).not.toThrow();

    const badStandIn = structuredClone(site);
    badStandIn.standIns!.scouts.unknown_view = [];
    expect(() => validatePlaceViews(badStandIn)).toThrow(/unknown view "unknown_view"/);

    const badAbout = structuredClone(site);
    badAbout.about!.unknown_view = { label: 'Nope' };
    expect(() => validatePlaceViews(badAbout)).toThrow(/unknown view "unknown_view"/);
  });
});

async function projectWithBadPlan(prefix: string, dirs: string[]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(root);
  const project = makePlannableProject(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));
  const badPlan = makeBasePlan();
  badPlan.shots[0].camera[0].t = 0.5;
  return { root, project, badPlan };
}

describe('planBuiltPlace service', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  it('accepts a valid plan on the first attempt and saves kind=plan and plan.json.gz', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-svc-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const phases: string[] = [];
    const callModel = vi.fn(async () => makeBasePlan());
    const savePlace = makeFakeSavePlace();

    const result = await planBuiltPlace(project, {
      assetIds: ['loc_courtyard'],
      onPhase: (p) => phases.push(p),
      callModel,
      savePlace,
    });

    expect(callModel).toHaveBeenCalledTimes(1);
    expect(phases[0]).toBe('Planning');
    expect(result.place.versions[0].kind).toBe('plan');
    const planGz = await fs.readFile(path.join(root, placeFiles(result.placeId, result.versionId).plan));
    const stored = JSON.parse(gunzipSync(planGz).toString('utf8')) as PlacePlanStoredData;
    expect(stored.plan.name).toBe('Stone Courtyard');
    expect(stored.input.places[0].name).toBe('Courtyard');
  });

  it('sends problems back and fixes on retry, and handles invalid JSON then good', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-retry-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const prompts: string[] = [];
    const phases: string[] = [];
    const badPlan = makeBasePlan();
    badPlan.shots[0].camera[0].t = 0.5;

    let callCount = 0;
    const callModel = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      callCount += 1;
      if (callCount === 1) throw new Error('Codex returned invalid JSON. Retry or choose another engine.');
      if (callCount === 2) return badPlan;
      return makeBasePlan();
    });
    const savePlace = makeFakeSavePlace();

    await planBuiltPlace(project, {
      assetIds: ['loc_courtyard'],
      onPhase: (p) => phases.push(p),
      callModel,
      savePlace,
    });

    expect(callModel).toHaveBeenCalledTimes(3);
    expect(phases.slice(0, 3)).toEqual(['Planning', 'Fixing the plan (2 of 6)', 'Fixing the plan (3 of 6)']);
    expect(prompts[1]).toContain('not valid JSON');
    expect(prompts[2]).toContain('Fix every problem below');
    expect(prompts[2]).toContain('must start at 0');
  });

  it('keeps the last plan and its problems when one answer in between is unreadable', async () => {
    const { project, badPlan } = await projectWithBadPlan('plan-between-', dirs);
    const prompts: string[] = [];
    const callModel = vi.fn(async (prompt: string) => {
      prompts.push(prompt);
      if (prompts.length === 1) return badPlan;
      if (prompts.length === 2) throw new Error('Codex returned invalid JSON. Retry or choose another engine.');
      return makeBasePlan();
    });
    await planBuiltPlace(project, { assetIds: ['loc_courtyard'], callModel, savePlace: makeFakeSavePlace() });
    expect(prompts[2]).toContain('not valid JSON');
    expect(prompts[2]).toContain('must start at 0');
    expect(prompts[2]).toContain('There is already a plan:');
  });

  it('takes only the changed shot in a repair, and drops a repair that makes the plan worse', async () => {
    const { project, badPlan } = await projectWithBadPlan('plan-repair-', dirs);
    const good = makeBasePlan();
    const worse = structuredClone(good.shots[0]);
    worse.camera = worse.camera.map((key) => ({ ...key, position: [key.position[0], -5, key.position[2]] }));
    const prompts: string[] = [];
    const answers: unknown[] = [badPlan, { shots: [worse] }, { shots: [good.shots[0]] }];
    const callModel = vi.fn(async (prompt: string) => { prompts.push(prompt); return answers[prompts.length - 1]; });
    const savePlace = makeFakeSavePlace();
    await planBuiltPlace(project, { assetIds: ['loc_courtyard'], callModel, savePlace });
    expect(prompts[0]).not.toContain('Return only what changes');
    expect(prompts[1]).toContain('Return only what changes');
    expect(prompts[2]).toContain('Your last repair was not used');
    expect(prompts[2]).toContain('must start at 0');
    expect(savePlace.mock.calls[0][1].planData?.plan).toEqual(good);
  });

  it('merges a partial answer by id and forgets shots that left the film', () => {
    const plan = makeBasePlan();
    const added = { ...plan.objects[1], id: 'new.crate' };
    const merged = applyRepair(plan, { light: 'Dusk', objects: [added], removeObjects: [plan.objects[2].id] }) as PlacePlan;
    expect(merged.objects.map((o) => o.id)).toEqual([...plan.objects.map((o) => o.id).filter((id) => id !== plan.objects[2].id), 'new.crate']);
    expect(merged.shots).toEqual(plan.shots);
    expect(merged.light).toBe('Dusk');
    expect(withoutOldShots(plan, new Set([plan.shots[0].id])).shots).toHaveLength(1);
  });

  it('makes a box that lies level with a bigger one stand out a little', () => {
    const plan = makeBasePlan();
    const [ground] = plan.objects;
    const top = ground.center[1] + ground.size[1] / 2;
    plan.objects = [
      { ...ground, id: 'inlay', size: [0.4, 0.02, 0.4], center: [ground.center[0], top - 0.01, ground.center[2]] },
      ground,
    ];
    const nodes = planBoxes(plan).nodes as Array<{ at: number[]; children: Array<{ size: number[] }> }>;
    const topOf = (i: number) => nodes[i].at[1] + nodes[i].children[0].size[1] / 2;
    expect(nodes[1].children[0].size).toEqual(ground.size);
    expect(topOf(0) - topOf(1)).toBeGreaterThan(0.004);
    expect(topOf(0) - topOf(1)).toBeLessThan(0.02);
  });

  it('stops at once and gives the reason when the model itself fails', async () => {
    const { project } = await projectWithBadPlan('plan-model-', dirs);
    const callModel = vi.fn(async () => { throw new Error('Codex CLI failed. Check its installation and authentication.'); });
    await expect(planBuiltPlace(project, { assetIds: ['loc_courtyard'], callModel, savePlace: makeFakeSavePlace() }))
      .rejects.toThrow('Codex CLI failed. Check its installation and authentication.');
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it('saves a real plan as boxes, with its people, shot labels and plan', async () => {
    const { project, root } = await projectWithBadPlan('plan-real-', dirs);
    const change = 'x'.repeat(2000);
    const result = await planBuiltPlace(project, { assetIds: ['loc_courtyard'], change, callModel: async () => makeBasePlan() });
    expect(result.place.versions[0]).toMatchObject({ kind: 'plan', note: change });
    const files = placeFiles(result.placeId, result.versionId);
    const manifest = JSON.parse(await fs.readFile(path.join(root, files.manifest), 'utf8'));
    const { site } = buildSiteArtifacts(extractPlaceInput(project, ['loc_courtyard']), makeBasePlan());
    expect(manifest.views.standIns).toEqual(site.standIns);
    expect(manifest.views.about).toEqual(site.about);
    expect(manifest.zones).toHaveLength(makeBasePlan().objects.length);
    await expect(fs.access(path.join(root, files.plan))).resolves.toBeUndefined();
  }, 30_000);

  it('fails after 6 attempts without saving files or mutating project', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-fail-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const badPlan = makeBasePlan();
    badPlan.shots[0].camera[0].t = 0.5;
    const callModel = vi.fn(async () => badPlan);
    const savePlace = makeFakeSavePlace();

    await expect(
      planBuiltPlace(project, {
        assetIds: ['loc_courtyard'],
        callModel,
        savePlace,
      }),
    ).rejects.toThrow(/The plan still has \d+ problems?:/);

    expect(callModel).toHaveBeenCalledTimes(6);
    expect(savePlace).not.toHaveBeenCalled();
    const loaded = await ProjectService.loadProject(root);
    expect(loaded.builtPlaces).toBeUndefined();
  });

  it('cancels during a model call', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-cancel-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const controller = new AbortController();
    const callModel = vi.fn(
      (_prompt: string, opts: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    );
    const savePlace = makeFakeSavePlace();

    const job = startPlacePlanJob(project, { assetIds: ['loc_courtyard'], callModel, savePlace });
    await vi.waitFor(() => expect(callModel).toHaveBeenCalledTimes(1));
    await cancelProjectJob(project, job.id);
    await vi.waitFor(() => {
      const current = listPlaceJobs(project.id).find((j) => j.id === job.id);
      expect(current?.status).toBe('cancelled');
    });
    expect(savePlace).not.toHaveBeenCalled();
    void controller;
  });

  it('change of an existing plan sends previous plan and change text, keeps place name, and makes a new version', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-change-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const savePlace = makeFakeSavePlace();
    const first = await planBuiltPlace(project, {
      assetIds: ['loc_courtyard'],
      callModel: async () => makeBasePlan(),
      savePlace,
    });

    const prompts: string[] = [];
    const updatedPlan = makeBasePlan();
    updatedPlan.name = 'Different Name From Model';
    const second = await planBuiltPlace(first.project, {
      assetIds: ['loc_courtyard'],
      placeId: first.placeId,
      previousPlan: makeBasePlan(),
      change: 'Move the crate closer to the pillar.',
      callModel: async (prompt) => {
        prompts.push(prompt);
        return updatedPlan;
      },
      savePlace,
    });

    expect(prompts[0]).toContain('There is already a plan:');
    expect(prompts[0]).toContain('Move the crate closer to the pillar.');
    expect(second.placeId).toBe(first.placeId);
    expect(second.place.name).toBe('Stone Courtyard');
    expect(second.place.versions).toHaveLength(2);
    expect(second.place.versions[1].note).toBe('Move the crate closer to the pillar.');
    expect(second.project.assets?.loc_courtyard.builtPlaceId).toBe(first.placeId);
  });
});

describe('POST /api/projects/:id/built-places/plan route', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  });

  async function createRouteApp(planStub?: any) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-routes-'));
    dirs.push(root);
    const project = makePlannableProject(root);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2));

    const app = Fastify();
    registerBuiltPlaceRoutes(app, {
      resolveProjectRoot: async (projectId?: string) => {
        if (projectId !== project.id) return { projectRoot: root, project: null };
        const loaded = await ProjectService.loadProject(root);
        return { projectRoot: root, project: loaded };
      },
      planPlace: planStub,
    });
    return { app, root, projectId: project.id };
  }

  it('returns 404 for unknown project or unknown placeId, and 400 for invalid locations or missing plan', async () => {
    const { app, root, projectId } = await createRouteApp(makeFakeSavePlace());

    const noProj = await app.inject({
      method: 'POST',
      url: '/api/projects/missing/built-places/plan',
      payload: { assetIds: ['loc_courtyard'] },
    });
    expect(noProj.statusCode).toBe(404);

    const noPlace = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_courtyard'], placeId: 'place_missing' },
    });
    expect(noPlace.statusCode).toBe(404);

    const noScenes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_harbour'] },
    });
    expect(noScenes.statusCode).toBe(400);
    expect(noScenes.json().error).toBe('Harbour has no scenes yet.');

    const noShots = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_noshots'] },
    });
    expect(noShots.statusCode).toBe(400);
    expect(noShots.json().error).toBe('Plan the shots of these scenes first.');

    // A set without a plan can be made again, but not changed.
    const now = new Date().toISOString();
    await ProjectService.mutateProject(root, (fresh) => {
      fresh.builtPlaces = {
        place_detail: {
          id: 'place_detail',
          name: 'Detail Place',
          versionId: 'ver_d1',
          versions: [{ id: 'ver_d1', kind: 'detail', createdAt: now, cost: { draws: 1, triangles: 6, bytes: 64, lights: 0 } }],
          createdAt: now,
          updatedAt: now,
        },
      };
    });
    const noPlanFile = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_courtyard'], placeId: 'place_detail', change: 'A wider yard' },
    });
    expect(noPlanFile.statusCode).toBe(400);
    expect(noPlanFile.json().error).toMatch(/no plan/i);
  });

  it('joins the job that is making the set already, and returns 409 for a set of more locations', async () => {
    let release!: () => void;
    const blocker = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowPlan = vi.fn(async (proj: FilmProject, opts: any) => {
      await blocker;
      return makeFakeSavePlace()(proj, opts);
    });
    const { app, projectId } = await createRouteApp(slowPlan);

    const first = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_courtyard'] },
    });
    expect(first.statusCode).toBe(202);
    const body = first.json();
    expect(body.job.assetIds).toEqual(['loc_courtyard']);

    const conflict = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/built-places/plan`,
      payload: { assetIds: ['loc_courtyard', 'loc_noshots'] },
    });
    expect(conflict.statusCode).toBe(409);
    const conflictBody = conflict.json();
    expect(conflictBody.needsDecision).toBeUndefined();
    expect(conflictBody.error).toMatch(/already being made/i);
    const joined = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/built-places/plan`, payload: { assetIds: ['loc_courtyard'] } });
    expect(joined.statusCode).toBe(202);
    expect(joined.json().job.id).toBe(body.job.id);
    expect(slowPlan).toHaveBeenCalledTimes(1);

    release();
    await vi.waitFor(() => {
      const jobs = listPlaceJobs(projectId);
      expect(jobs.some((j) => j.id === body.job.id && j.status === 'complete')).toBe(true);
    });
  });
});
