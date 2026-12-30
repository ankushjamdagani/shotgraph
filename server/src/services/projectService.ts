import { conformTimelineOutput } from '../domain/timeline.js';
import { mergeAndNormalizePlans } from '../domain/storyboard.js';
import { activePrevis } from '../domain/activeChoices.js';
import { planFacts } from '../domain/shotCameras.js';
import { CAMERA_PRESETS } from '../domain/cameraPackage.js';
import { ideaAnswers, IDEA_FIELD_LABELS, type IdeaFields } from '../domain/idea.js';
import { BRIEF_FIELDS, BRIEF_LABELS, creativeBriefSchema, type CreativeBrief } from '../domain/creativeBrief.js';
import { storyStructureSchema, type StoryStructure } from '../domain/story.js';
import { type AssetBinding, type InputAssetSnapshot, type ProjectAsset } from '../domain/assets.js';
import { deriveAssetReferenceText } from '../domain/assetReferences.js';
import { syncDownstreamAssetStaleness } from './assetStaleness.js';
import { syncMotionUsage } from './motionAssembly.js';
import { importMotionSource, motionRoot } from './motionSources.js';
import { collectMediaReferences, hardReferences } from './mediaReferences.js';
import { isMediaLedgerEntry, normalizeProjectPath, readLedger, tombstoneGenerations } from './generationLedger.js';
import { variantFamily, variantRoot, variantLabel } from '../domain/variantFamilies.js';
import { recordProjectHistory, readProjectHistorySnapshot, describeProjectChange, describeProjectChangeDetail } from './projectHistory.js';
import { activateNodeVariant, leaveDeletedVariants } from './nodeVariants.js';
import { removeDeletedCutReferences, type WorkingCut } from './workingCutSequence.js';
import { captureShotTreatment, markTreatmentChanges } from './directorSequence.js';
import { validateProject } from './projectValidation.js';
import { EventEmitter } from 'node:events';
export const projectEvents = new EventEmitter();
import { atomicWrite, serialized, containedPath, moveToTrash } from './fileSafety.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { nanoid } from 'nanoid';
import { ProjectRegistry } from './projectRegistry.js';
import { CURRENT_PROJECT_SCHEMA_VERSION, readProjectFormat } from './projectFormat.js';
import { GraphEdge, TypedPortDefinition, getDefaultPortsForType, getActiveLineageNodeIds } from './graphEngine.js';
import { arrangeGraphNodes } from '../domain/arrangeGraphNodes.js';
import type { AspectRatio } from '../domain/aspectRatio.js';
import {
  DEFAULT_PROJECT_HANDLES,
  type ActionAlignment,
  type ActionMark,
  type ProjectHandles,
} from '../domain/generationTiming.js';
import type { ContinuityLedger, ShotContinuitySnapshot } from '../domain/continuity.js';
import type { ProjectIntent } from '../domain/screenplay.js';
import { collectOrphanFilmPictures, populateFilmTimeline, type FilmTimelineSource } from './filmTimeline.js';
import { sellsSomething } from '../domain/filmForm.js';
import { BLACK_AND_WHITE, lookFieldsSchema, type LookFields, type TreatmentFields, type TreatmentImage } from '../domain/treatment.js';
import { LOOK_PRESETS } from '../domain/lookPresets.js';
import { deriveTreatment, treatmentText } from '../domain/styleTreatment.js';
import { ATTR, recordInput, recordOutput, withSpan } from '../observability/trace.js';
import { applyGraphDeletion, previewGraphDeletion, trashGraphDeletionMedia } from './graphDeletion.js';
import { followScriptSceneNames, syncScriptScenes } from './scriptSceneSync.js';
import { ensureScenePrevis } from './scenePrevisNode.js';

const execAsync = promisify(exec);

export interface SaveOptions {
  /** The project as it will be written is complete here; throwing writes nothing. */
  beforePersist?: (existing: FilmProject) => Promise<void>;
  /** Once the project is written, still inside its write lock. */
  onCommitted?: (before: FilmProject, after: FilmProject) => void;
  historyLabel?: string;
  historyDetail?: string;
  restoredFromId?: string;
}

export type ProductionStage =
  | 'story'
  | 'scene'
  | 'previs'
  | 'ideation'    // 1. Premise, hooks, angles
  | 'treatment'   // 2. Mood, pacing, look, avoid list
  | 'script'      // 3. Master dialogue & scene breakdown
  | 'shot'        // 5. Storyboard framing, lens, camera motion & rich prompt
  | 'footage'     // 6. Concrete rendered MP4 video takes & audio stems
  | 'sound'       // Generic audio source (source.audio)
  | 'assembly';   // Timeline record and its text/overlay sources; none of them are graph nodes

export interface RehearsalSnapshot {
  ownChanges?: import('../domain/shotSet.js').ShotSetChanges;
  /** The camera's own light, when it did not have its place's. */
  ownLight?: import('../domain/scene.js').LightRig;
  ownCamera?: VersionNode['shotContextOverrides'];
  keptFor?: string;
  /** The version of its 3D set it was last kept in. Without it, the one it was approved in counts. */
  keptIn?: string;
  id: string;
  /** The camera that was approved, and its number for when it is gone. */
  cameraId?: string;
  cameraNumber?: number;
  durationSec: number;
  camera: NonNullable<VersionNode['shotContextOverrides']>;
  referenceUrl?: string;
  context?: ReturnType<typeof import('./rehearsalContext.js').resolveRehearsalContext>;
  action?: string;
  aspectRatio: string;
  fps: number;
  blocking?: import('./previsLayout.js').PrevisLayout;
  detailLevel: 'look';
  /** PNG frames the client captured from the previs at approval; the composition guide for keyframes. */
  frames?: RehearsalFrames;
  /** Silent MP4 clips of the full move (`standIns` and `clean`), captured after approval. */
  clips?: RehearsalClips;
  actionMarks?: ActionMark[];
}

export interface RehearsalFrames {
  startUrl: string;
  /** Equal to `startUrl` when the client sent no separate end frame. */
  endUrl: string;
  capturedAt: string;
}

export interface RehearsalClips {
  standInsUrl: string;
  cleanUrl: string;
  fps: number;
  durationSec: number;
  capturedAt: string;
}

/** One camera of a shot. It never writes into the plan, which all Previs variants share. */
export interface ShotCamera {
  id: string;
  /** "Camera 2". Never reused in a shot, so a deleted camera leaves a gap. */
  number: number;
  /** The location it was made for, '' for none. It can only be used while the shot is there. */
  locationId: string;
  /** The 3D set whose coordinates its path and performers use, and the version it was made in. */
  stagedIn?: { placeId: string; versionId: string };
  /** Set up by hand while there was no 3D set: its people stand on a plain floor. */
  floor?: true;
  /** Fixed things the shot needs that its set does not have. */
  missing?: import('./shotCamera/ownership.js').MissingThing[];
  /** People of the plan who stand nowhere yet, each with a free spot for their feet. */
  unplaced?: import('./shotCamera/plan.js').UnplacedPerson[];
  changes?: import('../domain/shotSet.js').ShotSetChanges;
  /** Camera move, lens, offsets and other rehearsal camera settings. */
  camera?: VersionNode['shotContextOverrides'];
  plannedDurationSec?: number;
  actionMarks?: ActionMark[];
  /** Its own light, for this shot only. Without it the scene's light at this location applies. */
  lightRig?: import('../domain/scene.js').LightRig;
  /** The job that still has to fill it. Until then it cannot be used, approved or counted. */
  making?: string;
  /** `madeSignature` when its job filled it. While it still matches, undoing the click takes the whole camera away. */
  asMade?: string;
  /** The plan it was made from, or was last kept against. */
  madeFor: import('../domain/shotCameras.js').PlanFacts;
  /** What was approved. Kept when another camera is approved, so that going back costs nothing. */
  approvedRehearsal?: RehearsalSnapshot;
}

/** A shot's cameras inside a Scene's Previs, keyed by shot plan id. Ask `shotCameras.ts` which one counts. */
export interface PrevisShot { cameras: ShotCamera[]; inUse?: string; approved?: string; lastNumber: number }

export interface VersionNode {
  id: string;
  type?: string;
  inputPorts?: Record<string, TypedPortDefinition>;
  outputPorts?: Record<string, TypedPortDefinition>;
  hash?: string;
  isDirty?: boolean;
  variantFamilyId?: string;
  variantLabel?: string;
  versionOfId?: string;
  creativeBrief?: import('../domain/creativeBrief.js').CreativeBrief;
  treatment?: LookFields;
  lookShift?: Partial<TreatmentFields>;
  images?: TreatmentImage[];
  parentId: string | null;
  sceneId?: string; // Optional: populated for scene, shot, footage, vfx nodes
  /** Previs: the scene's set (static stand-ins and marks), shared by every shot. */
  previsBlocking?: import('./previsLayout.js').PrevisLayout;
  /** Previs: per-shot cameras and rehearsals, keyed by shot plan id. */
  previsShots?: Record<string, PrevisShot>;
  /** Previs: the scene's light rig. */
  lightRig?: import('../domain/scene.js').LightRig;
  /** Previs only: the set and light of each other place its shots use, by environment Asset. */
  places?: Record<string, import('../domain/shotSet.js').PrevisPlace>;
  keyframes?: import('../domain/storyboard.js').ShotKeyframes;
  generatedAgainst?: { startFrameId: string; endFrameId?: string; rehearsalId?: string; cameraId?: string; cameraNumber?: number };
  keptAgainst?: VersionNode['generatedAgainst'];
  /** Take: its shot has since moved to another place. */
  movedPlace?: boolean;
  extraDirection?: string;
  sourceRehearsal?: RehearsalSnapshot;
  actionMarks?: (ActionMark & { atGeneratedSec?: number })[];
  actionAlignment?: ActionAlignment;
  shotPerformanceBeatIds?: string[];
  videoTakeArchived?: boolean;
  plannedDurationSec?: number;
  sketchSelections?: Record<string, string>;
  shotList?: import('../domain/storyboard.js').ShotPlan[];
  shotId?: string; // Optional: links footage or vfx to a specific shot
  versionLabel: string; // e.g. "v1", "v2-humorous"
  stage: ProductionStage;
  stageOrder?: number; // 1 to 8 for horizontal layout
  title: string;
  titleSource?: 'user' | 'script';
  modelEngine: 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'external' | 'chatgpt';
  modelName?: string;
  comfyWorkflowId?: string;
  prompt: string;
  assetBindings?: AssetBinding[];
  excludedAssetIds?: string[];
  /** On a Script: whom its shared names mean. */
  nameAnswers?: import('../domain/sceneNames.js').NameAnswer[];
  /** The place of a scene whose Script scene was deleted. */
  keptLocationId?: string;
  inputAssetSnapshots?: InputAssetSnapshot[];
  inputStyleHash?: string;
  position?: { x: number; y: number }; // 2D freeform spatial coordinates
  width?: number; // Custom resized width in px (default 320)
  colorTag?: 'default' | 'white' | 'blue' | 'purple' | 'emerald' | 'amber';
  isPinned?: boolean;
  orphaned?: boolean;
  isStale?: boolean;
  staleReason?: string;
  shotContextOverrides?: {
    shotType?: string;
    lensFocalLength?: string;
    cameraBody?: import('../domain/cameraPackage.js').CameraBody;
    aperture?: string;
    cameraMovement?: string;
    path?: import("../domain/previs/camera.js").CameraPath;
    cameraOffset?: [number, number, number];
    targetOffset?: [number, number, number];
    motionSpeed?: 'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse';
    continuityNotes?: string;
    shutterAngle?: string;
    elevation?: string;
    aspectRatio?: string;
    lightingStyle?: string;
    haze?: 'none' | 'subtle' | 'light_beams' | 'heavy';
  };
  continuitySnapshot?: ShotContinuitySnapshot;
  externalFallback?: {
    platform: string;
    synthesizedPrompt: string;
    status: 'prompt_copied' | 'asset_imported';
  };
  filmTimelineSource?: FilmTimelineSource;
  editorialAudio?: { ownerId: string; itemId: string; takeId: string; kind: 'dialogue' | 'sound' };
  soundItems?: import('../domain/audio.js').SoundItem[];
  artifacts: {
    textContent?: string;
    ideaTurns?: import('../domain/writing.js').IdeaTurn[];
    answersPremise?: string;
    writingIdea?: import('../domain/writing.js').WritingIdea;
    pitch?: string;
    logLine?: string;
    dramaticQuestion?: string;
    formatNotes?: string;
    tags?: string[];
    angle?: string;
    synopsis?: string;
    notes?: string;
    payoff?: string;
    feel?: string;
    pace?: string;
    structure?: import('../domain/story.js').StoryStructure;
    characters?: import('../domain/story.js').StoryCharacter[];
    mediaUrl?: string; // e.g. MP4, PNG, WAV
    audioUrl?: string; // Voice stem or sound design WAV/MP3
    alphaOverlayUrl?: string; // ProRes 4444 MOV with alpha
    wordTimingsJson?: string;
    scenes?: import('../domain/screenplay.js').ScreenplayScene[];
    scriptSceneId?: string;
    environment?: import('../domain/scene.js').SceneEnvironment;
    continuity?: import('../domain/scene.js').SceneContinuity;
    sceneNotes?: string;
    metadata?: Record<string, any>;
  };
  metadata: {
    createdAt: string;
    status: 'idle' | 'generating' | 'ready' | 'error';
    errorLog?: string;
    castRole?: {
      scriptNodeId: string;
      characterName: string;
    };
  };
}

export interface ShotLayer {
  id: string;
  nodeId: string;
  kind: 'sound' | 'overlay' | 'text';
  laneId?: string;
  sourceStartSec?: number;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  volume?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  blendMode?: 'normal' | 'screen' | 'multiply' | 'additive';
  offsetSec: number;
  durationSec: number;
}

export interface AssemblyLane { id: string; name: string; kind: 'sound' | 'overlay' | 'text'; muted?: boolean; volume?: number }

export interface SceneShot {
  placementId?: string;
  shotId: string;
  durationSec: number;
  trimStartSec: number;
  videoTakeId?: string;
  layers?: ShotLayer[];
}

export interface ProductionScene {
  id: string;
  name: string;
  order: number;
  targetDurationSec: number;
  scriptId?: string;
}

export interface FilmProject {
  camera?: import('../domain/cameraPackage.js').CameraPackage;
  draftId?: string;
  revision?: number;
  id: string;
  name: string;
  projectRoot: string;
  aspectRatio: AspectRatio;
  fps: number;
  handles?: ProjectHandles;
  continuityLedger?: ContinuityLedger;
  scenes: ProductionScene[];
  activeStoryId?: string;
  activeScriptId?: string;
  activeWorkingCutId?: string;
  variantChoices?: Record<string, Record<string, string>>;
  aiActionModels?: Record<string, string>;
  /** Per cut and Previs: how the scene was cut while that Previs was chosen. */
  sceneEdits?: Record<string, Record<string, import('./sceneEdits.js').SceneEdit>>;
  /** The cut version last open for each Script; Story and Script variants keep their own cuts. */
  scriptCuts?: Record<string, string>;
  /** Past exports, newest first (Export popover history). */
  exportHistory?: import('../domain/exportRecord.js').ExportRecord[];
  timelines: Record<string, WorkingCut>;
  assets?: Record<string, ProjectAsset>;
  /** Words the user said are not a name, so nobody asks about them again. */
  ignoredNames?: string[];
  builtPlaces?: Record<string, import('../domain/builtPlace.js').BuiltPlace>;
  nodes: Record<string, VersionNode>;
  basePresetId?: string;
  styleOverrides?: Record<string, any>;
  additionalConstraints?: string[];
  styleMarkdown: string;
  styleTokens: Record<string, any>;
  stickyNotes?: Array<{
    id: string;
    text: string;
    color: 'yellow' | 'cyan' | 'rose' | 'emerald';
    isPinned?: boolean;
    position: { x: number; y: number };
  }>;
  schemaVersion?: number;
  edges?: Record<string, GraphEdge>;
  activeSinkNodeId?: string;
  activePathNodeIds?: string[];
}

export interface GenesisBranchConfig {
  id: number;
  title: string;
  aesthetic: string;
  customLook?: string;
  summary?: string;
  story?: string;
  payoff?: string;
  pitch?: string;
  angle?: string;
  distinction?: string;
  structure?: StoryStructure;
  characters?: import('../domain/story.js').StoryCharacter[];
}

export type ModelEngineType = 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'external' | 'chatgpt';

/** A picked look is stored as its preset; anything else is the director's own words. */
function lookFromWizard(look: string | undefined): Pick<TreatmentFields, 'lookPresetId' | 'lookWords'> {
  const preset = LOOK_PRESETS.find(({ name }) => name === look?.trim());
  return preset ? { lookPresetId: preset.id } : look?.trim() ? { lookWords: look.trim().slice(0, 500) } : {};
}

export interface GenesisProjectConfig {
  mood?: string;
  customMood?: string;
  tone?: string;
  pacing?: string;
  look?: string;
  lighting?: string;
  paletteAccent?: string;
  monochrome?: boolean;
  negativeGuards?: string[];
  modelEngine?: ModelEngineType;
  directorDirective?: string;
  branches?: GenesisBranchConfig[];
  referenceUrls?: string[];
  customSpecs?: string;
  moodOptions?: Array<{ title: string; description: string }>;
  lookOptions?: Array<{ title: string; description: string }>;
}

/** The mood chosen in the New Project steps, for the Idea's brief. */
export function moodOf(config: Pick<GenesisProjectConfig, 'mood' | 'customMood'> | undefined): { mood?: string } {
  const mood = (config?.customMood || config?.mood)?.trim().slice(0, 100).trim();
  return mood ? { mood } : {};
}

export interface ProjectInitOptions {
  draftId?: string;
  aspectRatio?: AspectRatio;
  fps?: number;
  targetDurationSec?: number;
  preset?: 'reel_9_16' | 'youtube_16_9' | 'ad_1_1';
  basePresetId?: string;
  projectIntent?: ProjectIntent;
  initGit?: boolean;
  ideaPrompt?: string;
  ideaArtifacts?: import('../domain/idea.js').IdeaFields;
  emptyDAG?: boolean;
  genesisConfig?: GenesisProjectConfig;
}

export function mergeIdeaArtifacts<T extends Record<string, any>>(
  existing: T | undefined,
  patch: Record<string, any> | undefined,
): T {
  const merged: Record<string, any> = { ...(existing ?? {}) };
  if (!patch) return merged as T;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete merged[key];
    } else if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged as T;
}

function flagStoriesOfIdea(project: FilmProject, ideaNodeId: string, labelsFor: (story: VersionNode) => string[]) {
  const linked = new Set(Object.values(project.edges ?? {})
    .filter((edge) => edge.sourceNodeId === ideaNodeId).map((edge) => edge.targetNodeId));
  const prefix = 'Idea changed: ';
  for (const story of Object.values(project.nodes)) {
    if (story.stage !== 'story' || (story.parentId !== ideaNodeId && !linked.has(story.id))) continue;
    const labels = labelsFor(story);
    if (!labels.length) continue;
    const existing = story.isStale && story.staleReason?.startsWith(prefix)
      ? story.staleReason.slice(prefix.length).split(',').map((label) => label.trim()).filter(Boolean) : [];
    story.isStale = true;
    story.staleReason = prefix + [...new Set([...existing, ...labels])].join(', ');
  }
}

/** Stories follow the Idea's brief live, so written ones that use a changed field need another look. */
export function propagateBriefChange(
  project: FilmProject, ideaNodeId: string, before: CreativeBrief | undefined, after: CreativeBrief | undefined,
): void {
  const changed = BRIEF_FIELDS.filter((field) => (before?.[field] ?? '') !== (after?.[field] ?? ''));
  flagStoriesOfIdea(project, ideaNodeId, (story) => {
    const written = story.artifacts.synopsis?.trim()
      || Object.values(project.nodes).some((node) => node.stage === 'script' && node.parentId === story.id && node.artifacts.scenes?.length);
    return written ? changed
      .filter((field) => !story.creativeBrief?.[field] && !(field === 'mood' && story.artifacts.feel?.trim())).map((field) => BRIEF_LABELS[field]) : [];
  });
}

/** Takes made from another plan of the shot need another look. */
export function markShotTakes(project: FilmProject, shot: VersionNode, before: VersionNode): void {
  const filled = (value?: object) => (value && Object.keys(value).length ? value : null);
  const plan = (node: VersionNode) => JSON.stringify([
    node.prompt, node.extraDirection || null, node.shotPerformanceBeatIds ?? null, node.artifacts.textContent ?? null,
    node.plannedDurationSec ?? null, filled(node.shotContextOverrides), node.continuitySnapshot ?? null,
  ]);
  if (plan(shot) === plan(before)) return;
  for (const item of Object.values(project.nodes)) {
    if (item.shotId !== shot.id) continue;
    item.isStale = true;
    item.staleReason = 'The shot plan changed.';
  }
}

/** A Script written from another version of its Story needs another look. */
export function markStoryReaders(project: FilmProject, story: VersionNode, before: VersionNode): void {
  const fields = ['angle', 'synopsis', 'payoff', 'structure', 'characters', 'textContent', 'feel', 'pace'] as const;
  if (!fields.some((key) => JSON.stringify(before.artifacts[key]) !== JSON.stringify(story.artifacts[key]))) return;
  for (const child of Object.values(project.nodes)) {
    if (child.stage !== 'script' || child.parentId !== story.id || !child.artifacts.scenes?.length) continue;
    child.isStale = true;
    child.staleReason = 'Story changed. Review the screenplay before production.';
  }
}

export function propagateIdeaStaleness(
  project: FilmProject,
  ideaNodeId: string,
  prevArtifacts: VersionNode['artifacts'] | undefined,
  prevPrompt: string | undefined,
  nextNode: Pick<VersionNode, 'artifacts' | 'prompt'>,
): void {
  const changedLabels: string[] = [];
  const prevPitch = prevArtifacts?.pitch ?? prevPrompt ?? '';
  const nextPitch = nextNode.artifacts?.pitch ?? nextNode.prompt ?? '';
  if ((nextPitch ?? '') !== prevPitch) {
    changedLabels.push(IDEA_FIELD_LABELS.pitch);
  }
  const stringFields: Array<keyof Omit<IdeaFields, 'pitch' | 'tags'>> = [
    'logLine',
    'dramaticQuestion',
    'payoff',
    'formatNotes',
  ];
  for (const field of stringFields) {
    if ((nextNode.artifacts?.[field] ?? '') !== (prevArtifacts?.[field] ?? '')) {
      changedLabels.push(IDEA_FIELD_LABELS[field]);
    }
  }
  const prevTags = Array.isArray(prevArtifacts?.tags) ? prevArtifacts.tags : [];
  const nextTags = Array.isArray(nextNode.artifacts?.tags) ? nextNode.artifacts.tags : [];
  if (JSON.stringify(nextTags) !== JSON.stringify(prevTags)) {
    changedLabels.push(IDEA_FIELD_LABELS.tags);
  }
  const answers = (artifacts?: VersionNode['artifacts']) => JSON.stringify(ideaAnswers(artifacts?.ideaTurns) ?? []);
  if (answers(nextNode.artifacts) !== answers(prevArtifacts)) changedLabels.push('Answers');
  if (changedLabels.length === 0) return;

  flagStoriesOfIdea(project, ideaNodeId, (story) => (story.artifacts.writingIdea ? [] : changedLabels));
}

export class ProjectService {
  /**
   * Initializes a new self-contained Git-native project folder structure.
   */
  static async initProject(
    projectRoot: string,
    name: string,
    options?: ProjectInitOptions
  ): Promise<FilmProject> {
    return serialized(projectRoot, async () => {
    try {
      await fs.access(path.join(projectRoot, '.studio', 'project.json'));
      throw Object.assign(new Error('A project already exists in this folder. Open it instead.'), { statusCode: 409 });
    } catch (err: any) { if (err.code !== 'ENOENT') throw err; }
    const subdirs = [
      '.studio',
      'raw_footage',
      'references',
      'assets/library',
      'assets/voice',
      'assets/sfx',
      'assets/music',
      'assets/images',
      'assets/video_clips',
      'compositions',
      'exports/drafts',
      'exports/davinci_bundle',
    ];

    for (const dir of subdirs) {
      await fs.mkdir(path.join(projectRoot, dir), { recursive: true });
    }

    // Git initialization
    if (options?.initGit !== false) {
      try {
        await fs.access(path.join(projectRoot, '.git'));
      } catch {
        try {
          await execAsync('git init', { cwd: projectRoot });
        } catch {
          // Non-blocking if git is not available
        }
      }
    }

    const aspectRatio: AspectRatio =
      options?.aspectRatio ||
      (options?.preset === 'youtube_16_9' ? '16:9' : options?.preset === 'ad_1_1' ? '1:1' : '9:16');
    const targetDurationSec =
      options?.targetDurationSec ||
      (options?.preset === 'youtube_16_9' ? 60 : options?.preset === 'ad_1_1' ? 15 : 30);
    const fps = options?.fps || 30;
    const isCommercialMode = sellsSomething(options?.projectIntent);

    // Default scenes tailored to duration and project mode
    const scenes =
      targetDurationSec <= 15
        ? isCommercialMode
          ? [
              { id: 'scene_01', name: 'Scene 1: Hook & Core Problem', order: 1, targetDurationSec: 3 },
              { id: 'scene_02', name: 'Scene 2: Solution & Proof', order: 2, targetDurationSec: 8 },
              { id: 'scene_03', name: 'Scene 3: Direct Offer / CTA', order: 3, targetDurationSec: 4 },
            ]
          : [
              { id: 'scene_01', name: 'Scene 1: Opening', order: 1, targetDurationSec: 4 },
              { id: 'scene_02', name: 'Scene 2: Development', order: 2, targetDurationSec: 7 },
              { id: 'scene_03', name: 'Scene 3: Resolution', order: 3, targetDurationSec: 4 },
            ]
        : isCommercialMode
        ? [
            { id: 'scene_01', name: 'Scene 1: The Hook', order: 1, targetDurationSec: 3 },
            { id: 'scene_02', name: 'Scene 2: Core Value & Problem', order: 2, targetDurationSec: Math.floor(targetDurationSec * 0.35) },
            { id: 'scene_03', name: 'Scene 3: Proof & Feature Reveal', order: 3, targetDurationSec: Math.floor(targetDurationSec * 0.45) },
            { id: 'scene_04', name: 'Scene 4: Call to Action', order: 4, targetDurationSec: Math.max(4, targetDurationSec - 3 - Math.floor(targetDurationSec * 0.35) - Math.floor(targetDurationSec * 0.45)) },
          ]
        : [
            { id: 'scene_01', name: 'Scene 1: Setup', order: 1, targetDurationSec: Math.max(3, Math.floor(targetDurationSec * 0.25)) },
            { id: 'scene_02', name: 'Scene 2: Rising Action', order: 2, targetDurationSec: Math.max(3, Math.floor(targetDurationSec * 0.35)) },
            { id: 'scene_03', name: 'Scene 3: Turning Point', order: 3, targetDurationSec: Math.max(3, Math.floor(targetDurationSec * 0.25)) },
            { id: 'scene_04', name: 'Scene 4: Resolution', order: 4, targetDurationSec: Math.max(3, targetDurationSec - Math.floor(targetDurationSec * 0.25) - Math.floor(targetDurationSec * 0.35) - Math.floor(targetDurationSec * 0.25)) },
          ];

    // Create complete 8-stage video production DAG starting from Idea (or blank if emptyDAG requested)
    const initialNodes: Record<string, VersionNode> = {};

    let finalScenes = scenes;
    if (options?.emptyDAG && !options.ideaPrompt?.trim()) {
      finalScenes = [];
      // The brief lives on the Idea, so a blank project created with one starts with an empty Idea to hold it.
      if (options.projectIntent || options.targetDurationSec) {
        initialNodes.node_idea_01 = {
          id: 'node_idea_01', parentId: null, stage: 'ideation', title: name, versionLabel: 'v1.0',
          modelEngine: 'external', prompt: '', position: { x: 120, y: 120 }, artifacts: {},
          metadata: { createdAt: new Date().toISOString(), status: 'idle' },
        };
      }
    } else if (options?.emptyDAG) {
      finalScenes = []; // No scenes until scripted!
      const ideaPrompt =
        options?.ideaPrompt?.trim() ||
        `Launch concept for "${name}": High-energy premise with dynamic visual storytelling.`;

      initialNodes['node_idea_01'] = {
        id: 'node_idea_01',
        parentId: null,
        versionLabel: 'v1.0 (Idea)',
        stage: 'ideation',
        title: name,
        modelEngine: (options?.genesisConfig?.modelEngine as ModelEngineType) || 'antigravity-cli',
        prompt: ideaPrompt,
        position: { x: 120, y: 120 },
        artifacts: {
          pitch: ideaPrompt,
          ...(options?.ideaArtifacts ?? {}),
          metadata: { genesisConfig: options?.genesisConfig },
        },
        metadata: {
          createdAt: new Date().toISOString(),
          status: 'ready',
        },
      };
    } else if (options?.genesisConfig?.branches && options.genesisConfig.branches.length > 0) {
      finalScenes = [];
      const genConfig = options.genesisConfig;
      const branch = genConfig.branches![0];
      const engine = genConfig.modelEngine ?? 'antigravity-cli';
      const metadata = { createdAt: new Date().toISOString(), status: 'ready' as const };
      const brief = options?.ideaArtifacts?.pitch?.trim() || options.ideaPrompt?.trim() || branch.summary || branch.title;
      initialNodes.node_idea_01 = {
        id: 'node_idea_01', parentId: null, stage: 'ideation', title: name,
        versionLabel: 'v1.0', modelEngine: engine, prompt: '',
        position: { x: 120, y: 120 },
        artifacts: {
          ...(options?.ideaArtifacts ?? {}),
          pitch: options?.ideaArtifacts?.pitch ?? brief,
          logLine: options?.ideaArtifacts?.logLine || brief,
        },
        metadata,
      };
      const narrative = branch.story || branch.summary || branch.title;
      const parsedStructure = storyStructureSchema.safeParse(branch.structure);
      const storyStructure: StoryStructure = parsedStructure.success
        ? parsedStructure.data
        : genConfig.pacing?.toLowerCase().includes('unhurried')
          ? 'slow_burn'
          : 'three_act';
      const angle = branch.angle || branch.distinction;
      const feel = [genConfig.customMood || genConfig.mood, genConfig.tone].filter(Boolean).join(', ').slice(0, 500) || undefined;
      const pace = genConfig.pacing?.trim().slice(0, 500) || undefined;
      initialNodes.node_story_01 = {
        id: 'node_story_01', parentId: 'node_idea_01', stage: 'story', title: branch.title,
        versionLabel: 'v1.0', modelEngine: engine, prompt: '',
        position: { x: 520, y: 120 },
        artifacts: {
          synopsis: narrative,
          ...(branch.payoff ? { payoff: branch.payoff } : {}),
          ...(angle ? { angle } : {}),
          ...(feel ? { feel } : {}),
          ...(pace ? { pace } : {}),
          ...(branch.characters?.length ? { characters: branch.characters } : {}),
          structure: storyStructure,
          metadata: {
            genesisConfig: { ...genConfig, branches: [branch] },
            aesthetic: branch.aesthetic,
            mood: genConfig.mood,
          },
        },
        metadata: { ...metadata },
      };
      const treatmentFields: LookFields = lookFieldsSchema.parse({
        ...lookFromWizard(branch.customLook || genConfig.look || branch.aesthetic),
        lighting: genConfig.lighting || undefined,
        palette: genConfig.monochrome ? BLACK_AND_WHITE
          : /^#[0-9a-f]{6}$/i.test(genConfig.paletteAccent ?? '') ? [genConfig.paletteAccent] : undefined,
        avoid: genConfig.negativeGuards?.length ? genConfig.negativeGuards : undefined,
      });
      initialNodes.node_treatment_01 = {
        id: 'node_treatment_01',
        parentId: null,
        type: 'treatment',
        stage: 'treatment',
        title: 'Look',
        versionLabel: 'v1.0',
        modelEngine: 'external',
        prompt: '',
        position: { x: 120, y: 390 },
        treatment: treatmentFields,
        artifacts: {},
        metadata: { ...metadata },
      };
    } else {
      const metadata = { createdAt: new Date().toISOString(), status: 'idle' as const };
      const add = (id: string, stage: ProductionStage, parentId: string | null, title: string, fields: Partial<VersionNode> = {}) => {
        initialNodes[id] = { id, stage, parentId, title, versionLabel: 'Variant A', modelEngine: 'external',
          prompt: '', artifacts: {}, metadata: { ...metadata }, ...fields };
      };
      add('node_idea_01', 'ideation', null, 'Idea Concept & Thesis', { prompt: options?.ideaPrompt ?? name, position: { x: 120, y: 120 } });
      add('node_story_01', 'story', 'node_idea_01', name, { position: { x: 520, y: 120 } });
      add('node_treatment_01', 'treatment', null, 'Look', {
        type: 'treatment',
        treatment: {},
        position: { x: 120, y: 400 },
      });
      // One sample location; each scene its own time of day, so sluglines (derived on save) stay distinct.
      const sampleTimes = ['DAY', 'DUSK', 'NIGHT', 'DAWN'];
      const sampleSlugline = (index: number) => `INT. STUDIO SET - ${sampleTimes[index % sampleTimes.length]}`;
      add('node_scene_01_v1', 'script', 'node_story_01', 'Screenplay', {
        position: { x: 920, y: 120 },
        artifacts: {
          scenes: scenes.map((scene, index) => ({
            id: `sc_${scene.id}`,
            setting: 'INT' as const,
            locationId: 'loc_sample',
            timeOfDay: sampleTimes[index % sampleTimes.length],
            slugline: sampleSlugline(index),
            objective: scene.name,
            elements: [
              { id: `act_${scene.id}`, kind: 'action' as const, description: scene.name },
            ],
          })),
        },
      });
      finalScenes = scenes.map((scene, index) => {
        const sceneNodeId = 'node_scene_' + (index + 1);
        const shotId = index === 0 ? 'node_shot_01' : 'node_shot_' + (index + 1);
        add(sceneNodeId, 'scene', 'node_scene_01_v1', sampleSlugline(index), {
          sceneId: scene.id,
          titleSource: 'script',
          artifacts: { scriptSceneId: `sc_${scene.id}` },
          position: { x: 1320, y: 120 + index * 310 },
        });
        const planId = nanoid(12);
        const previsId = `node_previs_${index + 1}`;
        const durationSec = scene.targetDurationSec || 4;
        const cameraId = `cam_${nanoid(10)}`;
        const rehearsal: RehearsalSnapshot = { id: nanoid(12), cameraId, cameraNumber: 1, durationSec, aspectRatio, fps, detailLevel: 'look', camera: { cameraMovement: 'static' } };
        const plan = { id: planId, label: 'Shot 1', action: '', notes: '', duration: durationSec };
        initialNodes[sceneNodeId].shotList = [plan];
        initialNodes[sceneNodeId].sketchSelections = {};
        add(previsId, 'previs', sceneNodeId, `Previs ${index + 1}`, { type: 'previs.threejs', sceneId: scene.id,
          artifacts: {}, previsShots: { [planId]: { lastNumber: 1, inUse: cameraId, approved: cameraId,
            cameras: [{ id: cameraId, number: 1, locationId: 'loc_sample', madeFor: planFacts(plan), plannedDurationSec: durationSec, approvedRehearsal: rehearsal }] } }, position: { x: 2120, y: 120 + index * 310 } });
        add(shotId, 'shot', previsId, 'Shot ' + (index + 1), { sceneId: scene.id, plannedDurationSec: durationSec,
          artifacts: { metadata: { planId } }, sourceRehearsal: structuredClone(rehearsal), position: { x: 2520, y: 120 + index * 310 } });
        return { ...scene, name: sampleSlugline(index), order: index, scriptId: 'node_scene_01_v1' };
      });
      add('node_footage_01', 'footage', 'node_shot_01', 'Take 1', { sceneId: scenes[0].id, shotId: 'node_shot_01', position: { x: 2120, y: 120 } });
    }

    if (!options?.basePresetId) {
      throw Object.assign(new Error('basePresetId is required to initialize a project.'), { statusCode: 400 });
    }
    const basePresetId = options.basePresetId;
    const basePreset = await ProjectRegistry.requireStylePreset(basePresetId);

    const primaryBranch = options?.genesisConfig?.branches?.[0];
    const lookText = primaryBranch?.customLook || primaryBranch?.aesthetic || options?.genesisConfig?.look || '';
    const derivationText = treatmentText(lookText, options?.genesisConfig?.mood, options?.genesisConfig?.customMood);

    const derivedTreatment = await withSpan(
      'style.derive',
      'context',
      { [ATTR.projectRoot]: projectRoot },
      (span) => {
        recordInput(
          {
            text: derivationText,
            style: options?.projectIntent?.style,
            basePresetId,
          },
          span,
        );
        const output = deriveTreatment(derivationText, options?.projectIntent);
        recordOutput(output, span);
        return output;
      },
    );

    const styleOverrides: Record<string, any> = {
      source: 'wizard',
      imageTreatment: {
        renderStyle: derivedTreatment.renderStyle,
        ...(typeof options?.genesisConfig?.monochrome === 'boolean'
          ? { monochrome: options.genesisConfig.monochrome }
          : {}),
      },
      ...(options?.genesisConfig?.lighting || derivedTreatment.lightingMood
        ? {
            cinematography: {
              lightingMood: options?.genesisConfig?.lighting || derivedTreatment.lightingMood,
            },
          }
        : {}),
      ...(options?.genesisConfig?.paletteAccent
        ? { palette: { accent: options.genesisConfig.paletteAccent } }
        : {}),
      ...(options?.genesisConfig?.negativeGuards?.length
        ? { negativeConstraints: options.genesisConfig.negativeGuards }
        : {}),
    };
    const resolvedStyle = ProjectRegistry.resolveCompositeStyle(basePreset, styleOverrides, []);

    if (initialNodes.node_idea_01) {
      initialNodes.node_idea_01.creativeBrief = creativeBriefSchema.parse({
        ...(options?.projectIntent?.kind ? { kind: options.projectIntent.kind } : {}),
        ...(options?.projectIntent?.style ? { style: options.projectIntent.style } : {}),
        ...moodOf(options?.genesisConfig),
        durationSec: targetDurationSec,
        ...(options?.projectIntent?.genre ? { genre: options.projectIntent.genre } : {}),
        ...(options?.projectIntent?.language ? { language: options.projectIntent.language } : {}),
      });
    }

    const initialProject: FilmProject = {
      id: nanoid(8),
      ...(options?.draftId ? { draftId: options.draftId } : {}),
      name,
      projectRoot,
      aspectRatio,
      camera: { ...CAMERA_PRESETS.super35 },
      fps,
      handles: { ...DEFAULT_PROJECT_HANDLES },
      scenes: finalScenes,
      activeStoryId: initialNodes.node_story_01?.id,
      schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION, edges: {}, timelines: {},
      ...(initialNodes.node_scene_01_v1 ? {
        assets: {
          loc_sample: {
            id: 'loc_sample',
            schemaVersion: 1,
            name: 'Studio Set',
            category: 'environment',
            coreDescription: 'Default studio environment',
            modelEngine: 'external',
            defaultVariantId: 'var_loc_sample',
            variants: [{ id: 'var_loc_sample', label: 'Default', angle: 'wide_plate', generation: { providerId: 'external' }, createdAt: new Date().toISOString() }],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
      } : {}),
      nodes: initialNodes,
      basePresetId,
      styleOverrides,
      additionalConstraints: [],
      styleMarkdown: resolvedStyle.markdown,
      styleTokens: resolvedStyle.tokens,
    };

    const project = initialProject;
    for (const node of Object.values(project.nodes)) {
      if (node.stage === 'scene') { node.shotList ??= []; node.sketchSelections ??= {}; }
      node.type ??= node.stage;
      Object.assign(node, getDefaultPortsForType(node.type));
      const family = variantFamily(project.nodes, node.id);
      node.variantFamilyId = family[0]?.id ?? node.id;
      node.variantLabel = variantLabel(family.indexOf(node));
      if (family[0]?.id !== node.id) node.versionOfId = family[0].id;
      if (node.parentId) {
        const parent = project.nodes[node.parentId];
        const output = Object.values(parent.outputPorts ?? getDefaultPortsForType(parent.type ?? parent.stage).outputPorts).find(p => p.type === 'story');
        const input = Object.values(node.inputPorts ?? {}).find(p => p.type === 'story');
        if (output && input) {
          const id = 'edge_' + nanoid(8);
          project.edges![id] = { id, sourceNodeId: parent.id, targetNodeId: node.id, sourcePortId: output.id, targetPortId: input.id, type: 'primary' };
        }
      }
    }
    if (project.nodes.node_treatment_01 && project.nodes.node_story_01) {
      const id = 'edge_' + nanoid(8);
      project.edges![id] = {
        id,
        sourceNodeId: 'node_treatment_01',
        sourcePortId: 'out_treatment',
        targetNodeId: 'node_story_01',
        targetPortId: 'in_treatment',
        type: 'treatment',
      };
    }
    const stageRanks: Record<string, number> = {
      ideation: 0, story: 1, treatment: 1, script: 2, scene: 3, assets: 3,
      previs: 4, shot: 5,
      footage: 6, sound: 7, assembly: 9, render: 10,
    };
    const stageWidths: Record<string, number> = {
      ideation: 320, story: 320, script: 320, assets: 300, treatment: 280,
      sound: 280,
    };
    const initialPositions = arrangeGraphNodes(
      Object.values(project.nodes).map((node, index) => ({
        id: node.id,
        parentId: node.parentId,
        column: stageRanks[node.stage] ?? 8,
        order: ['ideation', 'story', 'script'].includes(node.stage) ? -1 : index,
        width: node.width ?? stageWidths[node.stage] ?? 336,
        height: node.stage === 'scene' ? 440 : node.stage === 'treatment' ? 280 : 220,
      })),
      [],
      { x: 120, y: 120 },
    );
    for (const [id, position] of Object.entries(initialPositions)) {
      if (project.nodes[id]) project.nodes[id].position = position;
    }
    project.activeScriptId ??= Object.values(project.nodes).find(node => node.stage === 'script')?.id;
    project.activePathNodeIds = getActiveLineageNodeIds(project.activeSinkNodeId ?? '', project.nodes, project.edges!);
    validateProject(project);

    // Save project state files
    await fs.writeFile(
      path.join(projectRoot, '.studio', 'project.json'),
      JSON.stringify(project, null, 2),
      'utf-8'
    );
    await fs.writeFile(path.join(projectRoot, 'STYLE.md'), resolvedStyle.markdown, 'utf-8');

    // Register in central recent list
    await ProjectRegistry.registerProject(projectRoot, project, {
      basePresetId,
      styleOverrides,
      additionalConstraints: [],
    });

    return project;
    });
  }

  /** Read trace attribution without hydrating the project or updating recency. */
  static async readProjectDraftId(projectRoot: string): Promise<string | undefined> {
    const file = path.join(projectRoot, '.studio', 'project.json');
    const stat = await fs.stat(file, { bigint: true });
    const cached = this.draftIds.get(projectRoot);
    if (cached?.mtime === stat.mtimeNs && cached.inode === stat.ino) return cached.draftId;
    const { draftId } = JSON.parse(await fs.readFile(file, 'utf8'));
    const value = typeof draftId === 'string' ? draftId : undefined;
    this.draftIds.set(projectRoot, { mtime: stat.mtimeNs, inode: stat.ino, draftId: value });
    return value;
  }

  private static readonly draftIds = new Map<string, { mtime: bigint; inode: bigint; draftId?: string }>();

  /** Load project state from disk. */
  static async loadProject(projectRoot: string, options: { trackOpened?: boolean } = {}): Promise<FilmProject> {
    const projectJsonPath = path.join(projectRoot, '.studio', 'project.json');
    try {
      const data = await fs.readFile(projectJsonPath, 'utf-8');
      const raw = JSON.parse(data);
      if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !raw.nodes || !Array.isArray(raw.scenes)) throw new Error('Invalid project state');
      const project = readProjectFormat(raw);


      // Read-only operations such as copying must preserve the source recency.
      if (options.trackOpened !== false) await ProjectRegistry.registerProject(projectRoot, project, {
        basePresetId: project.basePresetId,
        styleOverrides: project.styleOverrides,
        additionalConstraints: project.additionalConstraints,
      });
      return project;
    } catch (error: any) {
      const message = error.code === 'ENOENT' ? 'Project not found'
        : error.code === 'SCHEMA_UNSUPPORTED' ? `${error.message} Original files were preserved.`
        : 'Project could not be read. Original files were preserved.';
      throw Object.assign(new Error(message), {
        statusCode: error.code === 'ENOENT' ? 404 : 422,
        cause: error,
      });
    }
  }

  private static async persistProjectLocked(
    existing: FilmProject,
    project: FilmProject,
    afterPersist?: () => Promise<void>,
    options: SaveOptions = {},
  ): Promise<FilmProject> {
    // Project settings own output FPS and size: every timeline follows them.
    for (const doc of Object.values(project.timelines ?? {})) conformTimelineOutput(doc, project.fps, project.aspectRatio);
    const projectJsonPath = path.join(project.projectRoot, '.studio', 'project.json');
    deriveAssetReferenceText(project);
    followScriptSceneNames(project);
    syncMotionUsage(project);
    populateFilmTimeline(project);
    collectOrphanFilmPictures(project);
    const projectV3 = readProjectFormat(project);

    projectV3.revision = (existing.revision || 0) + 1;
    await options.beforePersist?.(existing);
    await atomicWrite(`${projectJsonPath}.bak`, JSON.stringify(existing, null, 2));
    await atomicWrite(projectJsonPath, JSON.stringify(projectV3, null, 2));
    // A history failure must not turn an already committed project edit into a failed mutation.
    try {
      await recordProjectHistory(existing, 'Previous project state', 'automatic');
      await recordProjectHistory(projectV3, options.historyLabel ?? describeProjectChange(existing, projectV3), 'automatic', options.historyDetail ?? describeProjectChangeDetail(existing, projectV3), options.restoredFromId);
    } catch { console.warn('Project saved, but its history entry could not be recorded.'); }
    Object.assign(project, projectV3);
    try { options.onCommitted?.(existing, projectV3); }
    catch { console.warn('Project saved, but the edit cannot be undone.'); }
    projectEvents.emit('saved', structuredClone(projectV3));
    if (afterPersist) await afterPersist();
    if (project.styleMarkdown) await atomicWrite(path.join(project.projectRoot, 'STYLE.md'), project.styleMarkdown);
    await ProjectRegistry.registerProject(project.projectRoot, project, {
      basePresetId: project.basePresetId, styleOverrides: project.styleOverrides,
      additionalConstraints: project.additionalConstraints,
    });
    return projectV3;
  }

  /**
   * Reloads latest disk state inside the project write lock, applies `updater`, and persists atomically.
   */
  static async mutateProject(
    projectRoot: string,
    updater: (project: FilmProject) => Promise<void | boolean> | void | boolean,
    options: SaveOptions = {},
  ): Promise<FilmProject> {
    return serialized(projectRoot, async () => {
      const projectJsonPath = path.join(projectRoot, '.studio', 'project.json');
      const existing = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'));
      const fresh = readProjectFormat(structuredClone(existing));
      if (await updater(fresh) === false) return fresh;
      return this.persistProjectLocked(existing, fresh, undefined, options);
    });
  }

  /**
   * Persists project state to disk.
   */
  static async saveProject(project: FilmProject, afterPersist?: () => Promise<void>, options: SaveOptions = {}): Promise<void> {
    await serialized(project.projectRoot, async () => {
      const projectJsonPath = path.join(project.projectRoot, '.studio', 'project.json');
      const existing = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'));
      if ((existing.revision || 0) !== (project.revision || 0)) {
        throw Object.assign(new Error('This project changed in another session. Reload before saving.'), { statusCode: 409 });
      }
      await this.persistProjectLocked(existing, project, afterPersist, options);
    });
  }

  /** Copy managed project content into a new sibling folder without sharing media. */
  static async duplicateProject(sourceRoot: string, options: { name?: string; destination?: string; revision?: number; historyId?: string } = {}): Promise<FilmProject> {
    return serialized(sourceRoot, async () => {
      const current = await this.loadProject(sourceRoot, { trackOpened: false });
      const source = options.historyId
        ? readProjectFormat(await readProjectHistorySnapshot(current, options.historyId))
        : current;
      if (options.historyId) validateProject(source);
      if (options.revision !== undefined && options.revision !== (current.revision ?? 0)) {
        throw Object.assign(new Error('The project changed. Save it again before creating a copy.'), { statusCode: 409 });
      }
      let destination: string;
      if (options.destination) {
        destination = path.resolve(options.destination);
        const relative = path.relative(path.resolve(sourceRoot), destination);
        if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
          throw Object.assign(new Error('Choose a new folder outside the source project.'), { statusCode: 400 });
        }
        await fs.mkdir(path.dirname(destination), { recursive: true });
        const realSource = await fs.realpath(sourceRoot);
        const realParent = await fs.realpath(path.dirname(destination));
        const realDestination = path.join(realParent, path.basename(destination));
        const realRelative = path.relative(realSource, realDestination);
        if (!realRelative || (!realRelative.startsWith('..' + path.sep) && realRelative !== '..' && !path.isAbsolute(realRelative))) {
          throw Object.assign(new Error('Choose a new folder outside the source project.'), { statusCode: 400 });
        }
        destination = realDestination;
        try { await fs.mkdir(destination); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw Object.assign(new Error('That folder already exists. Choose a new project folder.'), { statusCode: 409 });
          throw error;
        }
      } else destination = await fs.mkdtemp(path.join(path.dirname(sourceRoot), `${path.basename(sourceRoot)}-copy-`));
      try {
        const copy: FilmProject = structuredClone(source);
        copy.id = `project_${nanoid(12)}`;
        copy.name = options.name ?? `${source.name.slice(0, 195)} copy`;
        copy.projectRoot = destination;
        copy.revision = 0;
        if (options.historyId) {
          for (const node of Object.values(copy.nodes)) if (node.metadata.status === 'generating') node.metadata.status = 'idle';
        }
        // Only managed content belongs to a project; never copy a containing app,
        // repository history, exports, or a symlink to unrelated local files.
        for (const name of ['raw_footage', 'assets', 'compositions', 'STYLE.md']) {
          const from = path.join(sourceRoot, name);
          try { await fs.lstat(from); }
          catch (error: any) { if (error.code === 'ENOENT') continue; throw error; }
          await fs.cp(from, path.join(destination, name), {
            recursive: true,
            filter: async entry => {
              if ((await fs.lstat(entry)).isSymbolicLink()) throw new Error('Copy stopped: project content contains a symbolic link. Original files were preserved.');
              return true;
            },
          });
        }
        await fs.mkdir(path.join(destination, '.studio'), { recursive: true });
        await atomicWrite(path.join(destination, '.studio', 'project.json'), JSON.stringify(copy, null, 2));
        await ProjectRegistry.registerProject(destination, copy, {
          basePresetId: copy.basePresetId, styleOverrides: copy.styleOverrides,
          additionalConstraints: copy.additionalConstraints,
        });
        return copy;
      } catch (error) {
        await fs.rm(destination, { recursive: true, force: true });
        throw error;
      }
    });
  }

  /**
   * Branches an existing node into a new parallel version node.
   */
  static async branchVersionNode(
    project: FilmProject,
    parentNodeId: string,
    _versionLabel: string,
    prompt: string,
    modelEngine?: VersionNode['modelEngine'],
    activate = false,
    save?: SaveOptions,
  ): Promise<VersionNode> {
    const branch = await this.buildVariant(project, parentNodeId, prompt, modelEngine);
    if (activate) activateNodeVariant(project, branch.id);
    await this.saveProject(project, undefined, save);
    return branch;
  }

  /** Build in memory so a whole writing draft can be committed as one history entry. */
  static async buildVariant(
    project: FilmProject, parentNodeId: string, prompt: string,
    modelEngine?: VersionNode['modelEngine'], storyParent?: string, screenplay?: VersionNode['artifacts'],
  ): Promise<VersionNode> {
    const parent = project.nodes[parentNodeId];
    if (!parent) {
      throw new Error(`Parent node "${parentNodeId}" not found in project DAG.`);
    }

    if (parent.stage === 'ideation') throw Object.assign(new Error('A project has one Idea. Edit the existing Idea.'), { statusCode: 400 });
    if (parent.type === 'editor.video') throw Object.assign(new Error('This project has one film timeline.'), { statusCode: 400 });
    if (parent.stage === 'shot') throw Object.assign(new Error('Edit the existing Previs or Shot for this shot plan.'), { statusCode: 409 });
    const family = variantFamily(project.nodes, parent.id);
    let index = family.length;
    while (family.some(n => n.variantLabel === variantLabel(index))) index++;
    const label = variantLabel(index);
    const prefix = parent.sceneId || parent.stage || 'node';
    const newNodeId = `node_${prefix}_${nanoid(6)}`;
    const newNode: VersionNode = {
      ...parent,
      id: newNodeId,
      parentId: storyParent ?? parent.parentId,
      versionOfId: variantFamily(project.nodes, parentNodeId)[0].id,
      variantFamilyId: variantRoot(project.nodes, parentNodeId),
      variantLabel: label,
      position: { x: parent.position?.x ?? 120, y: Math.max(...variantFamily(project.nodes, parent.id).map(n => n.position?.y ?? 120)) + 300 },
      sceneId: parent.sceneId,
      shotId: parent.shotId,
      versionLabel: label,
      stage: parent.stage,
      stageOrder: parent.stageOrder,
      title: variantFamily(project.nodes, parent.id)[0].title.replace(/ \(Variant [A-Z]+\)$/, '') + ` (${label})`,
      modelEngine: modelEngine || parent.modelEngine,
      prompt,
      assetBindings: parent.assetBindings ? structuredClone(parent.assetBindings) : undefined,
      excludedAssetIds: parent.excludedAssetIds ? [...parent.excludedAssetIds] : undefined,
      // Another screenplay may use the same scene ids for other scenes.
      nameAnswers: screenplay ? undefined : structuredClone(parent.nameAnswers),
      shotContextOverrides: parent.shotContextOverrides ? { ...parent.shotContextOverrides } : undefined,
      creativeBrief: structuredClone(parent.creativeBrief),
      artifacts: structuredClone(screenplay ?? parent.artifacts),
      metadata: {
        createdAt: new Date().toISOString(),
        status: 'idle',
      },
    };

    if (parent.stage === 'previs') {
      // A Previs variant keeps the set, rig and cameras; every shot must be approved again in it.
      newNode.prompt = parent.prompt;
      newNode.previsBlocking = structuredClone(parent.previsBlocking);
      newNode.lightRig = structuredClone(parent.lightRig);
      if (parent.places) newNode.places = structuredClone(parent.places);
      newNode.previsShots = Object.fromEntries(Object.entries(parent.previsShots ?? {})
        .map(([planId, { approved: _approved, ...shot }]) => [planId, structuredClone({
          ...shot, // A camera that is still being made belongs to its job, which fills only the original.
          cameras: shot.cameras.filter(({ making }) => !making).map(({ approvedRehearsal: _rehearsal, ...camera }) => camera),
        })]));
    }

    if (parent.stage === 'scene') {
      newNode.sketchSelections = { ...parent.sketchSelections };
      newNode.lookShift = structuredClone(parent.lookShift);
      newNode.shotList = parent.shotList && mergeAndNormalizePlans([], parent.shotList, { branch: true });
    }
    if (parent.stage === 'treatment') {
      newNode.treatment = structuredClone(parent.treatment);
      newNode.images = structuredClone(parent.images);
    }
    if (parent.type === 'source.motion' && parent.artifacts.metadata?.motionSourceRoot) {
      newNode.artifacts.metadata!.motionSourceRoot = await importMotionSource(project, motionRoot(project, parent), parent.artifacts.metadata!.motion);
    }
    if (parent.stage === 'scene' && parent.sceneId) {
      const scene = project.scenes.find(item => item.id === parent.sceneId);
      if (scene) {
        newNode.sceneId = 'scene_' + nanoid(8);
        project.scenes.push({ ...scene, id: newNode.sceneId, name: newNode.title });
      }
    }
    project.nodes[newNodeId] = newNode;
    if (parent.stage === 'scene') {
      // A Scene variant gets its own Previs, starting from the original's set and light.
      const source = activePrevis(project, parent.id);
      const { node: previs } = ensureScenePrevis(project, newNode, { modelEngine: source?.modelEngine ?? newNode.modelEngine, modelName: source?.modelName });
      if (source?.previsBlocking) previs.previsBlocking = structuredClone(source.previsBlocking);
      if (source?.lightRig) previs.lightRig = structuredClone(source.lightRig);
      if (source?.places) previs.places = structuredClone(source.places);
    }
    if(project.timelines[parentNodeId])project.timelines[newNodeId]=structuredClone(project.timelines[parentNodeId]);
    // A version alternative inherits the parent's upstream dependencies, not a cyclic peer link.
    if(project.edges) for(const edge of Object.values(project.edges).filter(edge=>edge.targetNodeId===parentNodeId && !edge.id.startsWith('assembly_usage:'))) {
      const output=project.nodes[edge.sourceNodeId]?.outputPorts?.[edge.sourcePortId];
      const input=newNode.inputPorts?.[edge.targetPortId];
      if(output && input && output.type===input.type){const id=`edge_${nanoid(8)}`;project.edges[id]={...edge,id,targetNodeId:newNodeId};}
    }
    // A Script variant owns a fresh Scene set for its screenplay; shots stay with the original.
    if (storyParent) {
      for (const edge of Object.values(project.edges ?? {})) {
        if (edge.targetNodeId === newNodeId && edge.sourceNodeId === parent.parentId) edge.sourceNodeId = storyParent;
      }
      // A cloned screenplay belongs to the new story's variant family.
      newNode.variantFamilyId = newNode.id;
      delete newNode.versionOfId;
      newNode.variantLabel = variantLabel(0);
    }
    if (parent.stage === 'script') syncScriptScenes(project, newNode.id);

    return newNode;
  }

  /**
   * Deletes a node and safely re-parents downstream child edges.
   * If deleteFilesFromSystem is true, also deletes or trashes any associated media artifacts on disk.
   */
  static async deleteVersionNode(
    project: FilmProject,
    nodeId: string,
    deleteFilesFromSystem = false
  ): Promise<FilmProject> {
    const target = project.nodes[nodeId];
    if (!target) return project;
    if (target.stage === 'scene') {
      const beforeTreatment = captureShotTreatment(project);
      const impact = previewGraphDeletion(project, [nodeId]);
      applyGraphDeletion(project, impact);
      markTreatmentChanges(project, beforeTreatment);
      await this.saveProject(project);
      if (deleteFilesFromSystem) await trashGraphDeletionMedia(project.projectRoot, impact.eligible);
      return project;
    }
    if (target.stage === 'previs' &&
        Object.values(project.nodes).some(node => node.parentId === nodeId && (node.stage === 'previs' || node.stage === 'shot'))) {
      throw Object.assign(new Error('Remove downstream Shots and Previs before deleting this node.'), { statusCode: 409 });
    }
    if (target.stage === 'footage' && target.shotId && target.artifacts.mediaUrl) {
      throw Object.assign(new Error('Archive this take to keep timeline and history references available.'), { statusCode: 409 });
    }
    const parentId = target.parentId;

    // If requested, clean up generated media files from system
    if (target.stage === 'script' && project.scenes.some((scene) => scene.scriptId === nodeId)) {
      throw Object.assign(new Error('Remove the scenes in this branch before deleting its script.'), { statusCode: 409 });
    }
    const beforeTreatment = captureShotTreatment(project);
    leaveDeletedVariants(project, new Set([nodeId]));
    if (project.activeStoryId === nodeId) project.activeStoryId = undefined;
    if (project.activeScriptId === nodeId) project.activeScriptId = undefined;
    removeDeletedCutReferences(project, nodeId);

    if (deleteFilesFromSystem) {
      const mediaFilesToDelete: string[] = [];
      if (target.artifacts?.mediaUrl) {
        mediaFilesToDelete.push(target.artifacts.mediaUrl);
      }
      if (target.artifacts?.alphaOverlayUrl) {
        mediaFilesToDelete.push(target.artifacts.alphaOverlayUrl);
      }
      if (target.artifacts?.audioUrl) {
        mediaFilesToDelete.push(target.artifacts.audioUrl);
      }
      const root = project.projectRoot;
      const references = collectMediaReferences(project);
      const trashed = new Set<string>();
      for (const relPath of new Set(mediaFilesToDelete)) {
        if (!relPath) continue;
        if (hardReferences(references, path.posix.normalize(relPath), nodeId).length) continue;
        const absPath = containedPath(root, relPath);
        await moveToTrash(absPath);
        trashed.add(normalizeProjectPath(relPath));
      }
      const ledger = await readLedger(root);
      await tombstoneGenerations(root, ledger.filter((entry) => isMediaLedgerEntry(entry) && trashed.has(entry.path)).map((entry) => entry.id));
    }

    // Re-link children to parent
    for (const node of Object.values(project.nodes)) {
      if (node.versionOfId === nodeId) node.versionOfId = target.versionOfId;
      if (node.parentId === nodeId) {
        node.parentId = parentId;
      }
    }

    project.edges = Object.fromEntries(Object.entries(project.edges || {}).filter(([,edge])=>edge.sourceNodeId!==nodeId && edge.targetNodeId!==nodeId));
    if(project.activeSinkNodeId===nodeId)project.activeSinkNodeId=undefined;
    project.activePathNodeIds=undefined;
    delete project.nodes[nodeId];
    markTreatmentChanges(project, beforeTreatment);
    await this.saveProject(project);
    return project;
  }

  /**
   * Updates fields on an existing node.
   */
  static async updateNode(
    project: FilmProject,
    nodeId: string,
    patch: Partial<VersionNode>,
    options?: { removedScenes?: Record<string, 'delete' | 'keep'>; save?: SaveOptions },
  ): Promise<VersionNode> {
    if (!project.nodes[nodeId]) {
      throw new Error(`Node "${nodeId}" not found in project.`);
    }

    const current = project.nodes[nodeId];
    const beforeTreatment =
      patch.treatment !== undefined ||
      patch.lookShift !== undefined ||
      (current.stage === 'story' && patch.artifacts !== undefined)
        ? captureShotTreatment(project)
        : undefined;
    const previousScriptScenes =
      current.stage === 'script' && patch.artifacts?.scenes !== undefined
        ? structuredClone(current.artifacts.scenes)
        : undefined;
    if (current.stage === 'shot') markShotTakes(project, { ...current, ...patch } as VersionNode, current);

    const mergedPatch =
      current.stage === 'ideation' && patch.artifacts !== undefined
        ? { ...patch, artifacts: mergeIdeaArtifacts(current.artifacts, patch.artifacts) }
        : patch;

    const updatedNode: VersionNode = {
      ...project.nodes[nodeId],
      ...mergedPatch,
      ...(current.shotContextOverrides || mergedPatch.shotContextOverrides
        ? { shotContextOverrides: { ...current.shotContextOverrides, ...mergedPatch.shotContextOverrides } } : {}),
    };
    if ((mergedPatch as { staleReason?: string | null }).staleReason === null || (mergedPatch.isStale === false && mergedPatch.staleReason === undefined)) {
      delete updatedNode.staleReason;
    }
    if ('extraDirection' in mergedPatch && !mergedPatch.extraDirection) {
      delete updatedNode.extraDirection;
    }
    project.nodes[nodeId] = updatedNode;

    if (current.stage === 'story' && patch.artifacts) {
      // The separate premise endpoint owns the snapshot, even during a concurrent story save.
      updatedNode.artifacts.writingIdea = current.artifacts.writingIdea;
      markStoryReaders(project, updatedNode, current);
    }

    if (current.stage === 'ideation' && patch.creativeBrief !== undefined) {
      propagateBriefChange(project, nodeId, current.creativeBrief, updatedNode.creativeBrief);
    }
    if (current.stage === 'ideation' && (mergedPatch.artifacts !== undefined || mergedPatch.prompt !== undefined)) {
      propagateIdeaStaleness(project, nodeId, current.artifacts, current.prompt, updatedNode);
    }
    if (
      patch.assetBindings !== undefined ||
      patch.excludedAssetIds !== undefined || patch.shotList !== undefined || patch.treatment !== undefined || patch.lookShift !== undefined ||
      // Practicals and continuity name people and props.
      (current.stage === 'scene' && patch.artifacts !== undefined)
    ) {
      syncDownstreamAssetStaleness(project);
    }
    if (beforeTreatment) {
      markTreatmentChanges(project, beforeTreatment);
    }

    if (patch.continuitySnapshot !== undefined) {
      project.continuityLedger = {
        schemaVersion: 1,
        entries: {
          ...(project.continuityLedger?.entries ?? {}),
          [nodeId]: patch.continuitySnapshot,
        },
      };
    }

    if (current.stage === 'scene') {
      const updated = project.nodes[nodeId];
      const scene = project.scenes.find(item => item.id === current.sceneId);
      if (patch.title !== undefined && patch.title !== current.title) updated.titleSource = 'user';
      if (scene) {
        scene.name = updated.title;
        if (patch.plannedDurationSec !== undefined) scene.targetDurationSec = patch.plannedDurationSec;
      }
    }

    // Throws before saving when a removed scene needs the user's decision; the caller's project copy is discarded.
    if (current.stage === 'script' && patch.artifacts?.scenes !== undefined) {
      syncScriptScenes(project, nodeId, {
        previousScenes: previousScriptScenes,
        removedScenes: options?.removedScenes,
      });
    }

    await this.saveProject(project, undefined, options?.save);
    return project.nodes[nodeId];
  }

  /**
   * Adds a new Idea -> Treatment -> Story branch below the current graph's bounding box.
   */
  static async addIdeaBranch(
    projectRoot: string,
    options: {
      revision: number;
      ideaPrompt?: string;
      ideaArtifacts?: IdeaFields;
      creativeBrief?: CreativeBrief;
      genesisConfig: GenesisProjectConfig;
    },
  ): Promise<{ project: FilmProject; ideaNodeId: string; storyNodeId: string; treatmentNodeId: string }> {
    const branch = options.genesisConfig.branches?.[0];
    if (!branch) {
      throw Object.assign(new Error('A chosen story branch is required.'), { statusCode: 400 });
    }
    let ideaNodeId = '';
    let storyNodeId = '';
    let treatmentNodeId = '';

    const saved = await this.mutateProject(
      projectRoot,
      (fresh) => {
        if ((fresh.revision ?? 0) !== options.revision) {
          throw Object.assign(
            new Error('Project revision mismatch. Reload before adding a new Idea.'),
            { statusCode: 409 },
          );
        }

        const freshId = (prefix: string) => {
          let candidate = `${prefix}_${nanoid(8)}`;
          while (fresh.nodes[candidate]) candidate = `${prefix}_${nanoid(8)}`;
          return candidate;
        };

        ideaNodeId = freshId('node_idea');
        storyNodeId = freshId('node_story');
        treatmentNodeId = freshId('node_treatment');

        const existingNodes = Object.values(fresh.nodes);
        const minX = existingNodes.length
          ? Math.min(...existingNodes.map((n) => n.position?.x ?? 120))
          : 120;
        const maxY = existingNodes.length
          ? Math.max(
              ...existingNodes.map(
                (n) =>
                  (n.position?.y ?? 120) +
                  (n.stage === 'scene' ? 440 : n.stage === 'treatment' ? 280 : 220),
              ),
            )
          : 120;
        const baseY = existingNodes.length ? maxY + 100 : 120;

        const genConfig = options.genesisConfig;
        const engine = genConfig.modelEngine ?? 'antigravity-cli';
        const metadata = { createdAt: new Date().toISOString(), status: 'ready' as const };
        const brief =
          options.ideaArtifacts?.pitch?.trim() ||
          options.ideaPrompt?.trim() ||
          branch.summary ||
          branch.title;

        const ideaNode: VersionNode = {
          id: ideaNodeId,
          parentId: null,
          stage: 'ideation',
          type: 'ideation',
          title: branch.title || 'Idea',
          versionLabel: 'v1.0',
          variantFamilyId: ideaNodeId,
          variantLabel: 'Variant A',
          modelEngine: engine,
          prompt: '',
          position: { x: minX, y: baseY },
          artifacts: {
            ...(options.ideaArtifacts ?? {}),
            pitch: options.ideaArtifacts?.pitch ?? brief,
            logLine: options.ideaArtifacts?.logLine || brief,
          },
          ...(options.creativeBrief ? { creativeBrief: options.creativeBrief } : {}),
          metadata,
          ...getDefaultPortsForType('ideation'),
        };

        const narrative = branch.story || branch.summary || branch.title;
        const parsedStructure = storyStructureSchema.safeParse(branch.structure);
        const storyStructure: StoryStructure = parsedStructure.success
          ? parsedStructure.data
          : genConfig.pacing?.toLowerCase().includes('unhurried')
            ? 'slow_burn'
            : 'three_act';
        const angle = branch.angle || branch.distinction;

        const feel = [genConfig.customMood || genConfig.mood, genConfig.tone].filter(Boolean).join(', ').slice(0, 500) || undefined;
        const pace = genConfig.pacing?.trim().slice(0, 500) || undefined;
        const storyNode: VersionNode = {
          id: storyNodeId,
          parentId: ideaNodeId,
          stage: 'story',
          type: 'story',
          title: branch.title,
          versionLabel: 'v1.0',
          variantFamilyId: storyNodeId,
          variantLabel: 'Variant A',
          modelEngine: engine,
          prompt: '',
          position: { x: minX + 400, y: baseY },
          artifacts: {
            synopsis: narrative,
            ...(branch.payoff ? { payoff: branch.payoff } : {}),
            ...(angle ? { angle } : {}),
            ...(feel ? { feel } : {}),
            ...(pace ? { pace } : {}),
            ...(branch.characters?.length ? { characters: branch.characters } : {}),
            structure: storyStructure,
            metadata: {
              genesisConfig: { ...genConfig, branches: [branch] },
              aesthetic: branch.aesthetic,
              mood: genConfig.mood,
            },
          },
          metadata: { ...metadata },
          ...getDefaultPortsForType('story'),
        };

        const treatmentFields: LookFields = lookFieldsSchema.parse({
          ...lookFromWizard(branch.customLook || genConfig.look || branch.aesthetic),
          lighting: genConfig.lighting || undefined,
          palette: genConfig.monochrome ? BLACK_AND_WHITE
            : /^#[0-9a-f]{6}$/i.test(genConfig.paletteAccent ?? '') ? [genConfig.paletteAccent] : undefined,
          avoid: genConfig.negativeGuards?.length ? genConfig.negativeGuards : undefined,
        });

        const treatmentNode: VersionNode = {
          id: treatmentNodeId,
          parentId: null,
          stage: 'treatment',
          type: 'treatment',
          title: 'Look',
          versionLabel: 'v1.0',
          variantFamilyId: treatmentNodeId,
          variantLabel: 'Variant A',
          modelEngine: 'external',
          prompt: '',
          position: { x: minX, y: baseY + 270 },
          treatment: treatmentFields,
          artifacts: {},
          metadata: { ...metadata },
          ...getDefaultPortsForType('treatment'),
        };

        fresh.nodes[ideaNodeId] = ideaNode;
        fresh.nodes[storyNodeId] = storyNode;
        fresh.nodes[treatmentNodeId] = treatmentNode;
        fresh.edges ??= {};

        const ideaOutput = Object.values(ideaNode.outputPorts ?? {}).find((p) => p.type === 'story');
        const storyInput = Object.values(storyNode.inputPorts ?? {}).find((p) => p.type === 'story');
        if (ideaOutput && storyInput) {
          const edgeId = 'edge_' + nanoid(8);
          fresh.edges[edgeId] = {
            id: edgeId,
            sourceNodeId: ideaNodeId,
            sourcePortId: ideaOutput.id,
            targetNodeId: storyNodeId,
            targetPortId: storyInput.id,
            type: 'primary',
          };
        }
        const treatmentEdgeId = 'edge_' + nanoid(8);
        fresh.edges[treatmentEdgeId] = {
          id: treatmentEdgeId,
          sourceNodeId: treatmentNodeId,
          sourcePortId: 'out_treatment',
          targetNodeId: storyNodeId,
          targetPortId: 'in_treatment',
          type: 'treatment',
        };
      },
      { historyLabel: 'Added Idea branch', historyDetail: branch.title },
    );

    return { project: saved, ideaNodeId, storyNodeId, treatmentNodeId };
  }
}
