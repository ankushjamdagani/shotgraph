import { oneCamera } from '../helpers/cameras.js';
import { planSignature } from '../../src/domain/shotBundleReadiness.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, it, expect } from 'vitest';
import {
  ScriptwriterOutputSchema,
  normalizeMotionMove,
  validateScriptTiming,
} from '../../src/skills/script/skillBeatScriptwriter.js';
import {
  compileScriptDialogue,
  compileScriptNarration,
  extractScreenplaySpeakers,
  screenplayScenesSchema,
  validateScreenplayTiming,
} from '../../src/domain/screenplay.js';
import { skillTasteAnalyzer } from '../../src/skills/taste/skillTasteAnalyzer.js';
import { skillTasteMixer } from '../../src/skills/taste/skillTasteMixer.js';
import { skillAssetGenerator } from '../../src/skills/asset/skillAssetGenerator.js';
import { skillFCPXMLBuilder } from '../../src/skills/export/skillFCPXMLBuilder.js';
import {
  describeWorkflowCapabilities,
  saveWorkflow,
  startMediaJob,
  workflowSchema,
} from '../../src/services/comfyWorkflows.js';
import {
  BlenderBridge,
  verticalFovToFocalLengthMm,
} from '../../src/bridges/blenderBridge.js';
import { generateEarshotAudioCues, spotEarshotAudioPlan } from '../../src/skills/external/creativeSuite.js';
import { MediaRunner } from '../../src/runners/mediaRunner.js';
import { rationalFrameRate, framesToTimecode } from '../../src/domain/timebase.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import type { FilmProject } from '../../src/services/projectService.js';

const execFileAsync = promisify(execFile);

describe('Departmental Fixes & Integration Verification (F06, F08, F12–F26)', () => {
  it('preserves none motionMove, validates script timing & rejects unknown types, and supports multi-speaker screenplay & silence', () => {
    expect(normalizeMotionMove('none')).toBe('none');
    expect(normalizeMotionMove('static')).toBe('none');
    expect(normalizeMotionMove('invented_move')).toBeUndefined();

    const badBeatType = ScriptwriterOutputSchema.safeParse({
      fullSpokenScript: 'Test',
      totalDurationSec: 4,
      totalWordCount: 1,
      beats: [
        {
          beatNumber: 1,
          sceneName: 'One',
          startSec: 0,
          durationSec: 4,
          spokenVoiceover: 'Test',
          visualType: 'invented_unknown_type',
          visualDescription: 'Scene',
          motionMove: 'none',
        },
      ],
    });
    expect(badBeatType.success).toBe(false);

    const badTiming = validateScriptTiming({
      totalDurationSec: 6,
      totalWordCount: 2,
      beats: [
        { startSec: 5, durationSec: 4, spokenVoiceover: 'Line' },
        { startSec: 3, durationSec: 2, spokenVoiceover: '' },
      ],
    });
    expect(badTiming.length).toBeGreaterThan(0);

    const scenes = screenplayScenesSchema.parse([
      {
        id: 'sc_01',
        setting: 'INT',
        locationId: 'loc_kitchen',
        timeOfDay: 'DAWN',
        slugline: 'INT. KITCHEN - DAWN',
        objective: 'Unspoken reconciliation',
        elements: [
          { id: 'el_1', kind: 'action', description: 'Steam rises from brass cups on a stone counter.' },
          { id: 'el_2', kind: 'silence', beatNote: 'Kettle settles' },
          { id: 'el_3', kind: 'dialogue', speakerId: 'char_meera', speaker: 'MEERA', line: 'तुम इतनी जल्दी क्यों उठ गईं?', delivery: 'softly' },
          { id: 'el_4', kind: 'dialogue', speakerId: 'char_aunt', speaker: 'AUNT', line: 'नींद नहीं आई।' },
        ],
      },
    ]);

    const timingCheck = validateScreenplayTiming(scenes, { targetDurationSec: 12 });
    expect(timingCheck.valid).toBe(true);
    expect(timingCheck.silenceCount).toBe(1);
    expect(extractScreenplaySpeakers(scenes)).toEqual(['MEERA', 'AUNT']);
    const dialogueText = compileScriptDialogue(scenes);
    expect(dialogueText).toContain('MEERA (softly): तुम इतनी जल्दी क्यों उठ गईं?');
    expect(dialogueText).not.toMatch(/subscribe|link in bio/i);
    expect(compileScriptNarration(scenes)).toContain('Scene 1. INT. KITCHEN - DAWN.');
  });

  it('rejects empty/unknown taste references and labels notes-only taste analysis truthfully', async () => {
    await expect(
      skillTasteAnalyzer.execute(
        { referenceTitle: 'No Notes Film', referenceUrlOrPath: 'clip.mp4', preferredArchetype: 'auto' },
        { projectRoot: '/tmp' },
      ),
    ).rejects.toThrow();

    const ref = {
      referenceId: 'ref_film',
      analysisBasis: 'notes-only' as const,
      evidenceDisclaimer: 'Notes-only analysis without decoded media frames.',
      archetype: 'editorial_grain' as const,
      pacing: { avgCutDurationSec: 4.5, rhythm: 'cinematic_unhurried' as const, usefulPauses: true },
      palette: { background: '#111111', card: '#222222', accent: '#C2412D', text: '#F5EFEB' },
      typography: { displayFont: 'InstrumentSerif-400', bodyFont: 'Inter-400', headingCase: 'mixed' as const },
      motion: { easingCurve: 'power2.out', overshoot: false, primaryMoves: ['reframe'] },
      audioRules: { targetLufs: -18, musicDuckingDb: 12, sfxSignature: ['room_tone'] },
      negativeConstraints: ['no glossy 3d render'],
      styleDocMarkdown: '# Editorial Film Reference',
    };

    await expect(
      skillTasteMixer.execute(
        {
          references: [],
          attributeMap: {
            pacingFromRefId: 'x',
            paletteFromRefId: 'x',
            typographyFromRefId: 'x',
            motionFromRefId: 'x',
            audioFromRefId: 'x',
          },
          customNegativeConstraints: [],
        },
        { projectRoot: '/tmp' },
      ),
    ).rejects.toThrow();

    await expect(
      skillTasteMixer.execute(
        {
          references: [ref],
          attributeMap: {
            pacingFromRefId: 'ref_film',
            paletteFromRefId: 'ref_film',
            typographyFromRefId: 'ref_film',
            motionFromRefId: 'ref_film',
            audioFromRefId: 'missing_ref_id',
          },
          customNegativeConstraints: [],
        },
        { projectRoot: '/tmp' },
      ),
    ).rejects.toThrow(/Unknown reference ID/i);
  });

  it('generates clean Flux/ComfyUI environment & prop prompts without Midjourney flags or portrait anatomy', async () => {
    const fluxEnv = await skillAssetGenerator.execute(
      {
        assetName: 'Abandoned Observatory Dome',
        category: 'environment',
        coreDescription: 'Weathered brass telescope dome open to pre-dawn pine silhouettes',
        variantLabel: 'Clear Dawn',
        turnaroundAngle: 'three_quarter',
        targetPlatform: 'flux',
        masterStyleAnchorAssetUrl: 'assets/ref/plate.png',
      },
      { projectRoot: '/tmp', styleTokensJson: { palette: { background: '#111', accent: '#ccc' } } },
    );
    expect(fluxEnv.fullString).not.toContain('--v 6.1');
    expect(fluxEnv.fullString).not.toContain('--sref');
    expect(fluxEnv.fullString).not.toContain('--no');
    expect(fluxEnv.synthesizedPrompt).not.toMatch(/eye contact|skin pores|standing pose/i);
  });

  it('binds optional ComfyUI parameters (width/height/frames/fps/negativePrompt) and warns on unbound settings', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-comfy-bind-'));
    const origFetch = globalThis.fetch;
    let postedBody: any = null;
    globalThis.fetch = (async (url: any, init?: any) => {
      const path = new URL(String(url)).pathname;
      if (path === '/object_info') return Response.json({ Text: {}, VideoSampler: {}, LoadImage: {}, SaveVideo: {} });
      if (path === '/upload/image') return Response.json({ name: 'ref.png', subfolder: '', type: 'input' });
      if (path === '/prompt') {
        postedBody = JSON.parse(String(init.body));
        return Response.json({ prompt_id: '20d88d0f-4a0e-493a-bce5-bf88673bcae5' });
      }
      if (path.startsWith('/history/')) {
        return Response.json({});
      }
      throw new Error(`Unexpected fetch ${path}`);
    }) as any;

    try {
      const wf = workflowSchema.parse({
        name: 'Bound Video Workflow',
        kind: 'video',
        workflow: {
          prompt: { class_type: 'Text', inputs: { text: '' } },
          neg: { class_type: 'Text', inputs: { text: '' } },
          ref: { class_type: 'LoadImage', inputs: { image: '' } },
          sampler: { class_type: 'VideoSampler', inputs: { width: 512, height: 512, length: 16 } },
          save: { class_type: 'SaveVideo', inputs: {} },
        },
        prompt: { nodeId: 'prompt', input: 'text' },
        reference: { nodeId: 'ref', input: 'image' },
        negativePrompt: { nodeId: 'neg', input: 'text' },
        width: { nodeId: 'sampler', input: 'width' },
        height: { nodeId: 'sampler', input: 'height' },
        frames: { nodeId: 'sampler', input: 'length' },
        outputNodeId: 'save',
      });

      const rehearsal: Record<string, unknown> = { id: 'approved', durationSec: 4, aspectRatio: '4:3', fps: 24, camera: { aperture: 'f/8' } };
      const project = {
        id: 'p1',
        name: 'Test',
        projectRoot,
        aspectRatio: '4:3',
        fps: 24,
        targetDurationSec: 4,
        scenes: [],
        timelines: {},
        styleMarkdown: '',
        styleTokens: {},
        nodes: {
          board: { id: 'board', stage: 'scene', artifacts: {}, shotList: [{ id: 'p', duration: 4 }] },
          previs: { id: 'previs', stage: 'previs', parentId: 'board', artifacts: {},
            previsShots: { p: oneCamera({ plannedDurationSec: 4, camera: rehearsal.camera, approvedRehearsal: rehearsal } as never) } },
          shot_1: {
            id: 'shot_1',
            stage: 'shot',
            title: 'Shot 1',
            versionLabel: 'v1',
            parentId: 'previs',
            sourceRehearsal: rehearsal,
            prompt: 'Courtyard rain',
            modelEngine: 'external',
            plannedDurationSec: 4,
            shotContextOverrides: { aperture: 'f/8', hazeAtmosphere: 'none' },
            artifacts: { metadata: { planId: 'p' } },
            metadata: { createdAt: '', status: 'idle' },
          },
        },
      } as unknown as FilmProject;
      // Approved against the scene as it stands, so the Shot's rehearsal is current.
      rehearsal.context = resolveRehearsalContext(project, project.nodes.board, project.nodes.board.shotList![0], '4:3', project.nodes.previs);

      await mkdir(join(projectRoot, 'assets'), { recursive: true });
      await writeFile(join(projectRoot, 'assets', 'ref.png'), new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

      const board = project.nodes.board;
      project.nodes.shot_1.keyframes = {
        takes: [{ id: 'ref', kind: 'keyframe', which: 'start', source: 'imported', mediaUrl: 'assets/ref.png', createdAt: 'today' }],
        selection: { startFrameId: 'ref' },
        approval: { startFrameId: 'ref', approvedAt: 'today', rehearsalId: rehearsal.id as string, planSignature: planSignature(project, board, board.shotList![0]) },
      };
      const saved = await saveWorkflow(project, wf);
      const cap = describeWorkflowCapabilities(saved, project, 'shot_1');
      expect(cap.supported).toContain('width');
      expect(cap.supported).toContain('negativePrompt');
      expect(cap.unsupported).toContain('fps');

      await startMediaJob(project, {
        nodeId: 'shot_1',
        workflowId: saved.id,
        prompt: 'Courtyard rain',
        reference: 'assets/ref.png',
      });
      expect(postedBody.prompt.sampler.inputs.width).toBe(1440);
      expect(postedBody.prompt.sampler.inputs.height).toBe(1080);
      expect(postedBody.prompt.sampler.inputs.length).toBe(96);
      expect(postedBody.prompt.neg.inputs.text).toContain('compression artifacts');
    } finally {
      globalThis.fetch = origFetch;
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('maintains 24000/1001 rational FCPXML timebase accuracy over long durations and accurate Blender FOV focal length', async () => {
    const r = rationalFrameRate(23.976);
    expect(r.fcpxmlFrameDuration).toBe('1001/24000s');
    expect(framesToTimecode(14386, 23.976)).toMatch(/^\d{2}:\d{2}:\d{2}:\d{2}$/);

    const fcpxml = await skillFCPXMLBuilder.execute(
      {
        projectName: 'Feature Reel',
        totalDurationSec: 600,
        fps: 23.976,
        width: 1920,
        height: 1080,
        clips: [
          {
            id: 'c1',
            name: 'Reel 1 Tail',
            relativeFilePath: 'V1_footage/tail.mp4',
            startSec: 595,
            durationSec: 5,
            track: 'V1_footage',
            sourceTimecode: '01:09:55:00',
            reelName: 'REEL_A01',
          },
          {
            id: 'c2',
            name: 'Additive Flare',
            relativeFilePath: 'V2_overlay/flare.mov',
            startSec: 595,
            durationSec: 5,
            track: 'V2_overlay',
            blendMode: 'additive',
          },
        ],
      },
      { projectRoot: '/tmp' },
    );
    expect(fcpxml.fcpxmlContent).toContain('frameDuration="1001/24000s"');
    expect(fcpxml.edlContent).toContain('REEL_A01');
    expect(fcpxml.instructions).toContain('blend modes');

    // Sensor-aware FOV to focal length (40 deg vertical FOV on 24mm vertical sensor)
    const focalMm = verticalFovToFocalLengthMm(40, 24);
    expect(focalMm).toBeCloseTo(32.97, 1);

    const blender = BlenderBridge.generateAssemblyScript({
      fps: 23.976,
      durationSec: 4,
      optics: { gate: { body: 'super35', widthMm: 24.89, heightMm: 14 }, projection: 'rectilinear' },
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      cameraKeyframes: [
        { timeSec: 0, position: [0, 1.5, 5], target: [0, 1.2, 0], fov: 40 },
        { timeSec: 4, position: [0, 1.5, 2], target: [0, 1.2, 0], fov: 40 },
      ],
    });
    expect(blender).toContain('render.fps = 24');
    expect(blender).toContain('render.fps_base = 1.001');
    expect(blender).toContain("sensor_fit = 'VERTICAL'");
    expect(blender).toContain('scene.frame_end = 96');
  });

  it('spots action-driven Earshot cues honestly and applies real FFmpeg ducking + EBU R128 loudness mastering', async () => {
    const silentPlan = spotEarshotAudioPlan({
      sceneDescription: 'Two sisters sit in quiet silence in an empty hall.',
      durationSec: 6,
      silence: true,
    });
    expect(silentPlan.silencePresent).toBe(true);
    expect(silentPlan.sourceStatus).toBe('cue_description_only');
    expect(silentPlan.cues.some((c) => c.type === 'silence')).toBe(true);

    const chaseCues = generateEarshotAudioCues('Police car chase crashing through alley barriers', { durationSec: 6 });
    expect(chaseCues.some((c) => c.type === 'stinger')).toBe(true);

    const workDir = await mkdtemp(join(tmpdir(), 'shotgraph-audio-master-'));
    try {
      const dialogueWav = join(workDir, 'dialogue.wav');
      const musicWav = join(workDir, 'music.wav');
      const mixedWav = join(workDir, 'mixed.wav');

      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
        '-af', 'volume=-18dB',
        '-ar', '48000', '-ac', '2',
        dialogueWav,
      ]);
      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'sine=frequency=220:duration=3',
        '-af', 'volume=-12dB',
        '-ar', '48000', '-ac', '2',
        musicWav,
      ]);

      await MediaRunner.duckAndMasterAudio(dialogueWav, musicWav, mixedWav, 12, -16);

      const fileStat = await stat(mixedWav);
      expect(fileStat.size).toBeGreaterThan(10000);
      const measured = await MediaRunner.measureAudioLoudness(mixedWav);
      expect(measured).toBeDefined();
      expect(measured!.integratedLufs).toBeGreaterThan(-20);
      expect(measured!.integratedLufs).toBeLessThan(-12);

      const foleyWav = join(workDir, 'foley.wav');
      await MediaRunner.synthesizeProceduralFoleyStem(chaseCues, 4, foleyWav, { silencePresent: false });
      const foleyStat = await stat(foleyWav);
      expect(foleyStat.size).toBeGreaterThan(20000);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('evaluates readiness blockers and scale bounds accurately', () => {
    const project = {
      id: 'proj_ready',
      name: 'Ready Check',
      projectRoot: '/tmp/ready',
      aspectRatio: '16:9',
      fps: 24,
      targetDurationSec: 10,
      scenes: [{ id: 's1', name: 'Scene 1', order: 0, targetDurationSec: 10 }],
      timelines: {
        cut_1: {
          fps: 24,
          width: 1920,
          height: 1080,
          sequence: [{ id: 'clip_1', shotId: 'shot_1', sceneId: 's1', frames: 240, sourceStartSec: 0, volume: 1 }],
          lanes: [],
          layers: [],
        },
      },
      activeWorkingCutId: 'cut_1',
      styleMarkdown: '',
      styleTokens: {},
      nodes: {
        shot_1: { id: 'shot_1', stage: 'shot', sceneId: 's1', title: 'Shot 1', artifacts: {} },
      },
    } as unknown as FilmProject;

    const report = evaluateProjectReadiness(project);
    expect(report.readyForExport).toBe(false);
    expect(report.blockerCount).toBeGreaterThanOrEqual(1);
    expect(report.limits.maxTimelinePlacements).toBe(1000);
  });
});
