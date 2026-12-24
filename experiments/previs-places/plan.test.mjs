import { planBoxes } from './planBoxes.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPlaceInput } from './planInput.mjs';
import { checkPlan } from './planCheck.mjs';
import { buildSiteArtifacts } from './planSite.mjs';
import { makeShot } from './shot.js';

function makeObjects(count = 18) {
  const list = [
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

function makeBaseInput() {
  return {
    filmLook: {
      renderStyle: 'photographic',
      monochrome: false,
      style: ['Lighting Mood: golden_hour'],
    },
    aspectRatio: '16:9',
    places: [{ name: 'Courtyard', description: 'Open stone courtyard' }],
    performers: [
      { name: 'Scout', height: 1.6 },
      { name: 'Companion', height: 1.4 },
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

function makeBasePlan() {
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

test('extractPlaceInput handles active script, shot placed elsewhere, scene without shots, and errors', () => {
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
      loc_empty: { name: 'Unused Roof', category: 'environment', coreDescription: 'Empty roof' },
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
  assert.equal(outA.name, undefined);
  assert.equal(outA.projectRoot, undefined);
  assert.equal(outA.filmLook.renderStyle, 'photographic');
  assert.equal(outA.filmLook.monochrome, true);
  assert.ok(outA.filmLook.style.some((l) => l.includes('noir')));
  assert.ok(!outA.filmLook.style.some((l) => /Inter|Background/i.test(l)));
  assert.equal(outA.places.length, 1);
  assert.equal(outA.performers.length, 1);
  assert.equal(outA.performers[0].name, 'Mara');
  assert.equal(outA.scenes.length, 2);
  assert.equal(outA.scenes[0].shots.length, 1);
  assert.equal(outA.scenes[0].shots[0].id, 's1');
  assert.equal(outA.scenes[0].shots[0].traceId, undefined);
  assert.equal(outA.scenes[0].shots[0].frame, undefined);
  assert.equal(outA.scenes[0].shots[0].notes, undefined);
  assert.equal(outA.scenes[1].shots, undefined);

  const outB = extractPlaceInput(project, ['loc_b']);
  assert.equal(outB.scenes.length, 1);
  assert.equal(outB.scenes[0].shots.length, 1);
  assert.equal(outB.scenes[0].shots[0].id, 's2');

  assert.throws(() => extractPlaceInput(project, ['missing_asset']), /Unknown place asset/);
  assert.throws(() => extractPlaceInput(project, ['loc_empty']), /has no scenes/);
});

test('base plan passes all 10 rules', () => {
  const problems = checkPlan(makeBaseInput(), makeBasePlan());
  assert.deepEqual(problems, []);
});

test('Rule 1 (format): rejects unknown keys, wrong object count, missing shot, bad id', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.extra = 1;
  plan.objects = plan.objects.slice(0, 10);
  plan.objects[0].id = 'Bad_ID';
  plan.shots.pop();
  const problems = checkPlan(input, plan);
  const rules = new Set(problems.map((p) => p.rule));
  assert.ok(rules.has('format'));
  assert.ok(problems.some((p) => /unknown key/.test(p.message)));
  assert.ok(problems.some((p) => /18 to 40/.test(p.message)));
  assert.ok(problems.some((p) => /Missing shot "sh-2"/.test(p.message)));
});

test('Rule 2 (time): rejects non-zero start, non-rising keys, and exceeding duration', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.shots[0].camera[0].t = 0.5;
  plan.shots[1].camera[1].t = 5;
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'time' && /must start at 0/.test(p.message)));
  assert.ok(problems.some((p) => p.rule === 'time' && /exceeds duration/.test(p.message)));
});

test('Rule 3 (lens): rejects mm outside 10% of input lens', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.shots[0].camera[1].mm = 50;
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'lens' && p.shot === 'sh-1'));
});

test('Rule 4 (in-frame): rejects performer outside frame', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.shots[0].marks[0].keys[1].position = [8, 0, 0];
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'in-frame' && p.shot === 'sh-1' && p.object === 'Scout'));
});

test('Rule 5 (size): rejects wrong shot size and allows 4x upper limit under 0.5 m', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.shots[0].camera[1].position = [1, 1.2, 20];
  plan.shots[0].camera[1].target = [1, 0.8, 0];
  const failProblems = checkPlan(input, plan);
  assert.ok(failProblems.some((p) => p.rule === 'size' && p.shot === 'sh-1'));

  const smallInput = makeBaseInput();
  smallInput.scenes[0].shots = [smallInput.scenes[0].shots[0]];
  smallInput.scenes[0].shots[0].shotType = 'CU'; // normal max 0.8, <0.5m max 3.2
  const smallPlan = makeBasePlan();
  smallPlan.performers[0].height = 0.4;
  smallPlan.shots = [smallPlan.shots[0]];
  smallPlan.shots[0].camera = [
    { t: 0, position: [-1, 0.2, 1.5], target: [-1, 0.2, 0], mm: 35 },
    { t: 4, position: [1, 0.2, 1.5], target: [1, 0.2, 0], mm: 35 },
  ];
  const passProblems = checkPlan(smallInput, smallPlan);
  assert.equal(passProblems.some((p) => p.rule === 'size'), false);
});

test('Rule 6 (direction): rejects wrong travel direction and moving still performer', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  // Swap L->R to R->L motion
  plan.shots[0].marks[0].keys = [
    { t: 0, position: [1, 0, 0] },
    { t: 4, position: [-1, 0, 0] },
  ];
  // Move still performer >= 1 m
  plan.shots[1].marks[0].keys = [
    { t: 0, position: [1.2, 0, 0] },
    { t: 4, position: [2.5, 0, 0] },
  ];
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'direction' && p.shot === 'sh-1'));
  assert.ok(problems.some((p) => p.rule === 'direction' && p.shot === 'sh-2'));
});

test('Rule 7 (movement): rejects Push-In that does not get 10% closer', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  plan.shots[1].camera[1].position = [1.2, 1.1, 2.95];
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'movement' && p.shot === 'sh-2'));
});

test('Rule 8 (clear-camera): rejects camera below ground, inside solid, or blocked sightline', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  // Put pillar.tall directly between camera and Scout in sh-2
  plan.objects[2].center = [1.2, 1.5, 1.2];
  plan.objects[2].size = [1.0, 3.0, 0.4];
  plan.objects[2].turn = 0;
  // Also dip camera below 0.03 in sh-1
  plan.shots[0].camera[0].position[1] = 0.01;
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'clear-camera' && p.shot === 'sh-1'));
  assert.ok(problems.some((p) => p.rule === 'clear-camera' && p.shot === 'sh-2'));
});

test('Rule 9 (marks): rejects feet inside solid or floating above 0.05, allows standing on top', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  // Standing on crate.low (top is 0.4 + 0.8/2 = 0.8) -> valid!
  plan.shots[1].marks[0].keys = [
    { t: 0, position: [3, 0.8, 2] },
    { t: 4, position: [3, 0.8, 2] },
  ];
  plan.shots[1].camera = [
    { t: 0, position: [3, 1.6, 5.0], target: [3, 1.5, 2], mm: 50 },
    { t: 4, position: [3, 1.6, 4.0], target: [3, 1.5, 2], mm: 50 },
  ];
  // Continuity would fail from [1,0,0] to [3,0.8,2]? dist = sqrt(4 + 0.64 + 4) = 2.94 < 6 -> passes!
  assert.deepEqual(checkPlan(input, plan), []);

  // Now put feet inside crate.low and floating in sh-1
  plan.shots[1].marks[0].keys[0].position = [3, 0.4, 2];
  plan.shots[0].marks[0].keys[0].position = [-1, 0.5, 0];
  const problems = checkPlan(input, plan);
  assert.ok(problems.some((p) => p.rule === 'marks' && p.shot === 'sh-1' && /must stand on an object/.test(p.message)));
  assert.ok(problems.some((p) => p.rule === 'marks' && p.shot === 'sh-2' && /inside solid/.test(p.message)));
});

test('Rule 10 (continuity): rejects performer jumping >= 6 m between consecutive shots', () => {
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
  assert.ok(problems.some((p) => p.rule === 'continuity' && p.shot === 'sh-2' && p.object === 'Scout'));
});

test('buildSiteArtifacts produces valid site passing makeShot and brief listing every object', () => {
  const input = makeBaseInput();
  const plan = makeBasePlan();
  const { site, brief } = buildSiteArtifacts(input, plan);
  const shot = makeShot(site);
  assert.equal(shot.ids.length, plan.objects.length);
  assert.ok(shot.scouts['shot-1']);
  assert.ok(shot.scouts['shot-2']);
  assert.ok(shot.scouts.high);
  assert.ok(shot.scouts.reverse);
  assert.ok(shot.standIns);
  assert.equal(shot.trackStandIns(0.5).length, 2);
  for (const obj of plan.objects) {
    assert.ok(brief.includes(obj.id), `brief missing object id ${obj.id}`);
  }
});

test('checkPlan closes the ways to pass without showing the performer', () => {
  const messages = (change) => {
    const input = makeBaseInput();
    const plan = makeBasePlan();
    change(plan, input);
    return checkPlan(input, plan).map((p) => p.message).join('\n');
  };
  assert.equal(messages(() => {}), '');
  assert.match(messages((plan, input) => {
    input.scenes[0].shots[0].action = 'Scout crosses the yard.';
    plan.shots[0].marks = [];
  }), /has no marks, but its action names Scout/);
  assert.match(messages((plan) => { plan.shots[0].marks[0].visible = [0, 0.1]; }), /visible for less than half/);
  assert.match(messages((plan) => {
    plan.objects[0] = { ...plan.objects[0], center: [0, 0.2, 0], size: [0.4, 0.4, 0.4], turn: 0, solid: true };
  }), /"Scout" walks through solid/);
});

test('planBoxes draws every object where the plan puts it', () => {
  const plan = makeBasePlan();
  plan.objects[1].turn = 30;
  const world = planBoxes(plan);
  assert.deepEqual(world.nodes.map((n) => n.id), plan.objects.map((o) => o.id));
  assert.deepEqual(world.nodes[1].at, plan.objects[1].center);
  assert.deepEqual(world.nodes[1].rot, [0, 30, 0]);
  assert.deepEqual(world.nodes[1].children[0].size, plan.objects[1].size);
});
