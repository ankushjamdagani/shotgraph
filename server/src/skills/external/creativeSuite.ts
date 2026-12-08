import { asksFor } from '../../domain/proseIntent.js';
export interface CreativeSkillMeta {
  id: string;
  name: string;
  repo: string;
  author: string;
  recipeVersion: string;
  provenance: 'local-prompt-recipe';
  category: 'motion' | 'direction' | 'audio' | 'assembly' | 'orchestration' | 'vector';
  relevantStages: Array<'ideation' | 'script' | 'assets' | 'shot' | 'footage' | 'vfx' | 'assembly' | 'render'>;
  description: string;
  keyDirectives: string[];
}

export const CREATIVE_SKILLS_CATALOG: Record<string, CreativeSkillMeta> = {
  'huashu-motion': {
    id: 'huashu-motion',
    name: 'Huashu Motion Recipe (alchaincyf)',
    repo: 'https://github.com/alchaincyf/huashu-motion',
    author: 'alchaincyf',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'motion',
    relevantStages: ['shot', 'vfx', 'assembly'],
    description:
      'Local prompt recipe inspired by code-rendered commercial motion graphics, kinetic typography spring physics, and Remotion/GSAP compositions.',
    keyDirectives: [
      'Kinetic typography spring physics with overshoot (stiffness: 180, damping: 14)',
      'High-contrast dual-tone typography with staggered per-word reveals',
      'Frame-accurate timeline sync without temporal drifting',
      'Motion blur compensation on fast tracking pans and typography pops',
    ],
  },
  'rossark-motion': {
    id: 'rossark-motion',
    name: 'Rossark Motion Recipe (rossark0)',
    repo: 'https://github.com/rossark0/rossark-motion-skill',
    author: 'rossark0',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'motion',
    relevantStages: ['assets', 'shot', 'vfx'],
    description:
      'Local prompt recipe for natural animation physics, weight-shifting, idle breathing cycles, and smooth easing curves.',
    keyDirectives: [
      'Continuous organic micro-motion (subtle breathing, eye saccades, natural idle)',
      'Follow-through physics and overlapping actions on secondary elements (hair, fabric, particles)',
      'Cubic-bezier(0.16, 1, 0.3, 1) cinematic deceleration easing curves',
      'Momentum-preserving position transitions without abrupt snaps',
    ],
  },
  'take-one': {
    id: 'take-one',
    name: 'Take-One Director Recipe (talsiach)',
    repo: 'https://github.com/talsiach/take-one',
    author: 'talsiach',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'direction',
    relevantStages: ['ideation', 'script', 'shot', 'footage'],
    description:
      'Local prompt recipe for multi-take coverage, subject reference cues, camera coverage matrix, and shot-to-prompt breakdown (not a seed-lock guarantee).',
    keyDirectives: [
      'Carry subject appearance, wardrobe, and lighting cues from supplied references across angles',
      'Multi-take coverage matrix: Master Wide (establishing), Medium OTS, Tight Close-Up, and Cutaway Detail',
      'Maintain consistent character reference cues across takes when reference media is supplied',
      'Motivated contrast ratios and edge separation lighting when consistent with scene lighting',
    ],
  },
  'reanimate': {
    id: 'reanimate',
    name: 'Reanimate Vector Recipe (NiazMorshed2007)',
    repo: 'https://github.com/NiazMorshed2007/reanimate',
    author: 'NiazMorshed2007',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'vector',
    relevantStages: ['assets', 'vfx'],
    description:
      'Local prompt recipe for SVG vector animations, path morphing, isometric UI infographics, and micro-interaction visual assets.',
    keyDirectives: [
      'Clean normalized SVG path morphology with balanced point distributions for morphing',
      'Isometric 30-degree projection with clean interactive edges',
      'Lightweight vector asset structure ready for web and Remotion embedding',
    ],
  },
  'argo': {
    id: 'argo',
    name: 'Argo Pipeline Recipe (shreyaskarnik)',
    repo: 'https://github.com/shreyaskarnik/argo',
    author: 'shreyaskarnik',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'orchestration',
    relevantStages: ['ideation', 'assembly', 'render'],
    description:
      'Local prompt recipe for multimedia demo orchestration, UI overlays, lower-thirds, and highlight zooms.',
    keyDirectives: [
      'UI bounding-box zoom highlights with focal vignette dampening',
      'Synchronized lower-third title cards with clean slide-and-fade velocity',
      'Structured scene dependency order ensuring assets precede footage takes',
    ],
  },
  'explainroo': {
    id: 'explainroo',
    name: 'Explainroo Narration Recipe (vincentsch)',
    repo: 'https://github.com/vincentsch/explainroo',
    author: 'vincentsch',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'direction',
    relevantStages: ['script', 'assembly'],
    description:
      'Local prompt recipe for technical explainer narration sync and callout cues.',
    keyDirectives: [
      'Sentence-level timecode alignment with on-screen graphics',
      'Callout cards triggered on stressed key terms',
      'Clear statements paired with visual emphasis on keywords',
    ],
  },
  'video-director': {
    id: 'video-director',
    name: 'Cinematic Video Director Recipe (win4r)',
    repo: 'https://github.com/win4r/video-director',
    author: 'win4r',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'direction',
    relevantStages: ['shot', 'footage'],
    description:
      'Local prompt recipe for camera optics, motivated lighting, blocking depth, and video generation prompt structure.',
    keyDirectives: [
      'Honor user-selected aspect ratio, lens focal length, and aperture without forcing conflicting optics',
      'Include atmospheric depth only when requested or consistent with scene intent',
      'Match physical camera rig language to selected camera movement (tripod lock, dolly, steadicam, crane)',
      'Separate technical artifact prevention from overridable aesthetic exclusions',
    ],
  },
  'earshot': {
    id: 'earshot',
    name: 'Earshot Sound Spotting Helper (Leonxlnx)',
    repo: 'https://github.com/Leonxlnx/earshot',
    author: 'Leonxlnx',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'audio',
    relevantStages: ['script', 'footage', 'assembly'],
    description:
      'Local sound-spotting planner that proposes editable cue descriptions from scene action and intent (does not generate audio files).',
    keyDirectives: [
      'Spot room ambience, specific Foley actions, dialogue perspective, and intentional silence from the scene text',
      'Align stereo pan to on-screen spatial blocking',
      'Never fabricate generated audio or force loud hits into quiet/silent dramatic beats',
    ],
  },
  'cook': {
    id: 'cook',
    name: 'Cook Editorial Montage Recipe (Leonxlnx)',
    repo: 'https://github.com/Leonxlnx/cook',
    author: 'Leonxlnx',
    recipeVersion: '1.1.0-local',
    provenance: 'local-prompt-recipe',
    category: 'assembly',
    relevantStages: ['assembly', 'render'],
    description:
      'Local editorial montage recipe builder for rhythm-matched cut planning.',
    keyDirectives: [
      'Tempo-aligned montage cuts when rhythmic cutting is requested',
      'Speed ramp transitions at intentional kinetic cuts',
      'Visual continuity vectors: matching eyeline and screen direction across consecutive shots',
      'Explicitly separate rhythm montage recipes from unhurried dramatic pacing',
    ],
  },
};

export interface CreativeSkillConstraints {
  fps?: number;
  aperture?: string;
  deepFocus?: boolean;
  aspectRatio?: string;
  cameraMovement?: string;
  hazeAtmosphere?: 'none' | 'subtle' | 'volumetric' | 'heavy';
  allowRimLight?: boolean;
  grainIntensity?: number;
  styleGuideMd?: string;
  projectMode?: string;
}

/**
 * Enriches a base prompt by applying non-conflicting directives of selected creative skill recipes.
 * Distinguishes undefined (unspecified -> auto-select) from explicit [] (apply zero skills).
 */
export function enrichPromptWithCreativeSkills(
  basePrompt: string,
  stage: string,
  activeSkillIds?: string[],
  constraints: CreativeSkillConstraints = {}
): {
  enrichedPrompt: string;
  appliedSkills: CreativeSkillMeta[];
  skillDirectives: string[];
  overriddenDirectives: string[];
  provenance: 'local-prompt-recipe';
} {
  const skillIdsToUse =
    activeSkillIds !== undefined
      ? activeSkillIds
      : Object.values(CREATIVE_SKILLS_CATALOG)
          .filter((s) => s.relevantStages.includes(stage as any))
          .slice(0, 3)
          .map((s) => s.id);

  const appliedSkills: CreativeSkillMeta[] = [];
  const skillDirectives: string[] = [];
  const overriddenDirectives: string[] = [];

  for (const id of skillIdsToUse) {
    const meta = CREATIVE_SKILLS_CATALOG[id];
    if (meta) {
      appliedSkills.push(meta);
    }
  }

  let enriched = basePrompt.trim();
  const contextText = [basePrompt, constraints.styleGuideMd ?? ''].join('\n').toLowerCase();
  const fStopMatch = constraints.aperture?.match(/f\s*\/?\s*(\d+(?:\.\d+)?)/i);
  const fStop = fStopMatch ? Number(fStopMatch[1]) : undefined;
  const deepFocus = Boolean(constraints.deepFocus || (fStop !== undefined && fStop >= 5.6) || asksFor(contextText, /\bdeep\s+focus\b/i));
  const noHaze = constraints.hazeAtmosphere === 'none' || /\bno\s+(?:haze|fog|mist|volumetric)\b|\bhaze[-\s]?free\b/i.test(contextText);
  const noRim = constraints.allowRimLight === false || /\bno\s+rim(?:\s+light)?\b/i.test(contextText);
  const staticCam = (constraints.cameraMovement ?? '').toLowerCase().includes('static');
  const fps = constraints.fps;
  const isAnamorphic = constraints.aspectRatio === '2.39:1' || asksFor(contextText, /\banamorphic\b/i);

  const addClause = (clause: string) => {
    enriched += `, ${clause}`;
    skillDirectives.push(clause);
  };

  if (skillIdsToUse.includes('video-director')) {
    if (isAnamorphic) {
      addClause('anamorphic cinema framing');
    } else {
      overriddenDirectives.push('Skipped unsolicited anamorphic lens override (preserving selected framing)');
    }
    if (!noHaze && (constraints.hazeAtmosphere === 'volumetric' || constraints.hazeAtmosphere === 'heavy')) {
      addClause('volumetric atmospheric depth');
    } else if (noHaze) {
      overriddenDirectives.push('Suppressed volumetric haze (no haze requested)');
    }
    if (!deepFocus && fStop !== undefined && fStop <= 2.2) {
      addClause(`shallow depth of field ${constraints.aperture}`);
    } else if (deepFocus) {
      overriddenDirectives.push('Suppressed shallow f/1.8 depth of field (deep focus / closed aperture active)');
    }
  }

  if (skillIdsToUse.includes('take-one')) {
    addClause('character reference cues carried across coverage');
    if (constraints.projectMode !== 'animation') {
      addClause('natural surface and skin micro-texture');
    }
    if (!noRim) {
      addClause('motivated key separation');
    } else {
      overriddenDirectives.push('Suppressed rim-lit silhouette (no rim light requested)');
    }
  }

  if (skillIdsToUse.includes('rossark-motion')) {
    if (fps && fps >= 59) {
      addClause(`smooth ${fps}fps organic motion`);
    } else if (fps) {
      addClause(`natural organic motion cadence at ${fps}fps`);
      overriddenDirectives.push(`Preserved ${fps}fps instead of 60fps`);
    } else {
      addClause('natural organic motion cadence');
    }
    if (!staticCam) {
      addClause('subtle weight-shifting inertia and natural follow-through');
    } else {
      overriddenDirectives.push('Suppressed dynamic motion drift for locked-off camera');
    }
  } else if (skillIdsToUse.includes('huashu-motion')) {
    addClause('kinetic spring easing and frame-accurate motion rhythm');
  }

  if (skillIdsToUse.includes('reanimate')) {
    addClause('clean vector path contours and crisp graphic projection');
  }

  return {
    enrichedPrompt: enriched,
    appliedSkills,
    skillDirectives,
    overriddenDirectives,
    provenance: 'local-prompt-recipe',
  };
}

export interface EarshotAudioCue {
  timestampSec: number;
  timecode: string;
  type: 'ambience' | 'foley' | 'stinger' | 'music_bed' | 'silence' | 'dialogue_perspective';
  description: string;
  soundType: string;
  intensity: 'subtle' | 'moderate' | 'strong' | 'silent';
  pan: 'left' | 'center' | 'right';
  gainDb: number;
  sourceStatus: 'cue_description_only';
}

export interface EarshotAudioPlan {
  ambienceBed: string;
  pointOfAudition: string;
  silencePresent: boolean;
  sourceStatus: 'cue_description_only';
  disclaimer: string;
  cues: EarshotAudioCue[];
  foleyCues: Array<{
    timecode: string;
    soundType: string;
    intensity: string;
    description: string;
    pan: string;
  }>;
}

function formatSecTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ds = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ds}`;
}

/**
 * Timecoded sound-spotting planner derived from scene action, dialogue, and dramatic intent.
 * Produces editable cue descriptions only — never fabricated generated audio files.
 */
export function spotEarshotAudioPlan(input: {
  scriptOrConcept?: string;
  sceneDescription?: string;
  dialogueText?: string;
  durationSec?: number;
  genre?: string;
  silence?: boolean;
}): EarshotAudioPlan {
  const combined = [input.scriptOrConcept ?? '', input.sceneDescription ?? '', input.dialogueText ?? '']
    .join(' ')
    .trim();
  const lower = combined.toLowerCase();
  const duration = Math.max(1, Number(input.durationSec) || 5);

  const isSilentScene =
    Boolean(input.silence) ||
    /\b(?:silence|silent|funeral|grief|mourning|hushed|whisper|stillness|mute|quiet)\b/.test(lower);
  const isChaseOrAction = /\b(?:chase|car|engine|siren|crash|tires?|hydroplan(?:e|es|ing)|explosion|impact|pursuit|gun|fight|slam|run)\b/.test(lower);
  const isRainOrWeather = /\b(?:rain|storm|wind|thunder|snow|forest|leaves|ocean|waves)\b/.test(lower);
  const isInteriorRoom = /\b(?:room|kitchen|office|atrium|hall|hospital|chapel|church|house|apartment)\b/.test(lower);
  const isUiTech = /\b(?:terminal|screen|interface|hud|keyboard|click|glass|scan|biometric|digital)\b/.test(lower);
  const hasDialogue = Boolean(input.dialogueText?.trim()) || /\b(?:says|speaks|dialogue|voice|asks|replies)\b/.test(lower);

  const cues: EarshotAudioCue[] = [];
  const pushCue = (
    timestampSec: number,
    type: EarshotAudioCue['type'],
    soundType: string,
    description: string,
    intensity: EarshotAudioCue['intensity'],
    pan: EarshotAudioCue['pan'],
    gainDb: number,
  ) => {
    const t = Number(Math.min(duration - 0.1, Math.max(0, timestampSec)).toFixed(2));
    cues.push({
      timestampSec: t,
      timecode: formatSecTimecode(t),
      type,
      soundType,
      description,
      intensity,
      pan,
      gainDb,
      sourceStatus: 'cue_description_only',
    });
  };

  let ambienceBed = 'Naturalistic room tone matching the scene location';
  let pointOfAudition = 'Close dramatic perspective matching camera framing';

  if (isSilentScene && !isChaseOrAction) {
    ambienceBed = isRainOrWeather
      ? 'Distant hushed wind / light exterior air (low level)'
      : 'Quiet room tone and natural acoustic stillness (no music bed)';
    pointOfAudition = 'Intimate close-perspective room stillness';
    pushCue(
      0,
      'ambience',
      'Quiet Room Tone',
      ambienceBed,
      'subtle',
      'center',
      -28,
    );
    pushCue(
      duration * 0.35,
      'silence',
      'Intentional Silence Hold',
      'Preserve unmasked silence; let posture and room air carry tension without stingers.',
      'silent',
      'center',
      -60,
    );
    if (/\b(?:cloth|coat|breath|sigh|chair|pew|floor|footstep)\b/.test(lower)) {
      pushCue(
        duration * 0.65,
        'foley',
        'Subtle Fabric / Breath',
        'Faint cloth shift or quiet breath in stillness',
        'subtle',
        'center',
        -24,
      );
    }
  } else {
    if (isChaseOrAction) {
      ambienceBed = 'High-energy urban/roadway traffic rush and mechanical rumble';
      pointOfAudition = 'Dynamic exterior pursuit perspective with Doppler sweep';
      pushCue(0, 'ambience', 'Road & Engine Bed', ambienceBed, 'strong', 'center', -10);
      pushCue(duration * 0.2, 'foley', 'Engine Rev & Tire Scrub', 'Accelerating engine load with asphalt tire squeal across frame', 'strong', 'left', -6);
      pushCue(duration * 0.55, 'stinger', 'Doppler Pass / Impact', 'Fast lateral vehicle pass-by and sharp kinetic accent', 'strong', 'right', -4);
      pushCue(duration * 0.8, 'foley', 'Brake & Debris Foley', 'Hard braking skid and metallic suspension rattle', 'moderate', 'center', -7);
    } else {
      if (isRainOrWeather) {
        ambienceBed = 'Exterior weather ambience (wind, rain, or foliage rustle)';
        pushCue(0, 'ambience', 'Weather Ambience', ambienceBed, 'moderate', 'center', -18);
      } else if (isInteriorRoom) {
        ambienceBed = 'Interior architectural room tone with subtle HVAC/air presence';
        pushCue(0, 'ambience', 'Interior Room Tone', ambienceBed, 'subtle', 'center', -22);
      } else {
        pushCue(0, 'ambience', 'Scene Ambience', ambienceBed, 'subtle', 'center', -20);
      }

      if (isUiTech) {
        pushCue(duration * 0.3, 'foley', 'Interface Tactile Contact', 'Subtle tactile switch/glass feedback synced to interaction', 'subtle', 'right', -12);
      }
      if (/\b(?:footstep|walk|step|door|knock|cup|glass|paper|page)\b/.test(lower)) {
        pushCue(duration * 0.45, 'foley', 'Character Movement Foley', `Grounded Foley derived from action: "${combined.slice(0, 80)}"`, 'moderate', 'left', -14);
      }
    }
    if (/\b(?:chimes?|beeps?)\b/.test(lower)) {
      pushCue(duration * 0.08, 'foley', 'Chime', 'Short tonal chime', 'moderate', 'center', -10);
      if (/\b(?:repeats?|repeating|repeated)\b/.test(lower)) {
        pushCue(duration * 0.4, 'foley', 'Chime', 'Repeat the tonal chime', 'moderate', 'center', -10);
      }
    }
    if (hasDialogue) {
      pushCue(duration * 0.15, 'dialogue_perspective', 'Dialogue Perspective', 'Match mic proximity and room reverb to shot size', 'moderate', 'center', -12);
    }
  }

  return {
    ambienceBed,
    pointOfAudition,
    silencePresent: cues.some((c) => c.type === 'silence'),
    sourceStatus: 'cue_description_only',
    disclaimer: 'Cue descriptions only — attach or import real audio files in the Sound/Timeline workspace.',
    cues,
    foleyCues: cues.map((c) => ({
      timecode: c.timecode,
      soundType: c.soundType,
      intensity: c.intensity,
      description: c.description,
      pan: c.pan,
    })),
  };
}

/**
 * Generates action-dependent Earshot Foley/SFX spotting cues (cue descriptions only, never audio files).
 */
export function generateEarshotAudioCues(
  scriptOrConcept: string,
  options: { sceneDescription?: string; dialogueText?: string; durationSec?: number; genre?: string; silence?: boolean } = {}
): EarshotAudioCue[] {
  return spotEarshotAudioPlan({ scriptOrConcept, ...options }).cues;
}

/**
 * Generates an automated Cook Montage Recipe for editorial assembly
 */
export function generateCookMontageRecipe(
  projectName: string,
  totalDurationSec: number,
  bpm: number = 120
): {
  recipeName: string;
  bpm: number;
  cuts: Array<{
    shotIndex: number;
    durationSec: number;
    transitionType: 'hard_cut' | 'speed_ramp_in' | 'whip_pan' | 'fade_black';
    eyelineVector: 'left_to_right' | 'center' | 'right_to_left';
    pacingRule: string;
  }>;
} {
  const beatSec = 60 / bpm; // e.g. 0.5s per beat
  const cuts = [];
  let elapsed = 0;
  let idx = 1;

  while (elapsed < totalDurationSec) {
    const isPacedDown = idx % 4 === 0;
    const dur = isPacedDown ? Math.min(beatSec * 4, totalDurationSec - elapsed) : Math.min(beatSec * 2, totalDurationSec - elapsed);
    if (dur <= 0) break;

    cuts.push({
      shotIndex: idx,
      durationSec: parseFloat(dur.toFixed(2)),
      transitionType: (idx === 1 ? 'hard_cut' : idx % 3 === 0 ? 'speed_ramp_in' : 'hard_cut') as 'hard_cut' | 'speed_ramp_in' | 'whip_pan' | 'fade_black',
      eyelineVector: (idx % 2 === 0 ? 'left_to_right' : 'right_to_left') as 'left_to_right' | 'center' | 'right_to_left',
      pacingRule: isPacedDown ? 'Hero beat pause (hold viewer attention)' : 'Rapid narrative acceleration',
    });

    elapsed += dur;
    idx++;
  }

  return {
    recipeName: `${projectName} — Cook Rhythm Cut (${bpm} BPM)`,
    bpm,
    cuts,
  };
}
