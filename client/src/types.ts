import type { TimelineDocument } from '../../server/src/domain/timeline';
import type {
  DialogueVoice,
  VoiceSettings,
  VoiceTakeRecord,
} from '../../server/src/domain/voiceContracts';
import type {
  AudioSpec,
  SoundItem,
  SoundRole,
  SoundTakeOrigin,
  SoundTakeRecord,
} from '../../server/src/domain/audio';
import type {
  AssetAngle,
  AssetBinding,
  AssetCategory,
  AssetMediaRecord,
  AssetVariant,
  AssetVariantGeneration,
  AssetVoiceProfile,
  AssetVoiceVariant,
  InputAssetSnapshot,
  ProjectAsset,
} from '../../server/src/domain/assets';
import type { AspectRatio } from '../../server/src/domain/aspectRatio';
import type { ProjectIntent, ScreenplayScene } from '../../server/src/domain/screenplay';
import type { ContinuityLedger, ShotContinuitySnapshot } from '../../server/src/domain/continuity';
import type { LookFields, TreatmentFields, TreatmentImage } from '../../server/src/domain/treatment';
import type { StoryCharacter, StoryStructure } from '../../server/src/domain/story';
import type { ActionMark } from '../../server/src/domain/generationTiming';
import type { ShotPlan, StoryboardFrame } from '../../server/src/domain/storyboard';
import type { IdeaTurn } from '../../server/src/domain/writing';
import type { VersionNode as ServerVersionNode } from '../../server/src/services/projectService';
import type { RenderStyle } from '../../server/src/domain/styleTreatment';
export type {
  AspectRatio,
  ProjectIntent,
  ContinuityLedger,
  ShotContinuitySnapshot,
  LookFields,
  TreatmentFields,
  RenderStyle,
  StoryCharacter,
  StoryStructure,
  AssetAngle,
  AssetBinding,
  AssetCategory,
  AssetMediaRecord,
  AssetVariant,
  AssetVariantGeneration,
  AssetVoiceProfile,
  AssetVoiceVariant,
  InputAssetSnapshot,
  ProjectAsset,
  AudioSpec,
  SoundRole,
  SoundTakeOrigin,
  SoundTakeRecord,
  DialogueVoice,
  VoiceSettings,
  VoiceTakeRecord,
};
export type ModelEngine = 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'external' | 'chatgpt';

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
  | 'assembly'   // Video;     // 8. Multi-format distribution master & delivery bundle

export type PortType =
  | 'story'         // Screenplay, dialogue, prompts, negative guards
  | 'style'         // Aesthetic tokens, color palettes, prompt DNA
  | 'media'         // Rendered frames, MP4 video streams, alpha mattes
  | 'audio'         // Dialogue voice stems, sound effects, music tracks
  | 'code_spec';    // Three.js scene graphs, Remotion JSX, Blender Python

export interface TypedPortDefinition {
  id: string;
  name: string;
  type: PortType;
  schemaUri: string; // e.g. 'urn:vs:screenplay:v1', 'urn:vs:camera-spline:v1', 'urn:vs:video-stream:v1'
  direction: 'input' | 'output';
  allowMultiple?: boolean;
}

export interface GraphEdge {
  id: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
  type?: 'primary' | 'effect_feed' | 'camera_control' | 'audio_sync' | 'treatment';
}

export interface UniversalGraphNode<TData = any, TArtifacts = any> {
  id: string;
  type?: string; // e.g. 'creative.idea', 'director.taste', 'story.master_script', 'story.scene_beat', 'cinematography.shot', 'previs.threejs', 'gen.video_take', 'sink.video_assembly'
  title: string;
  versionLabel: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  inputPorts?: Record<string, TypedPortDefinition>;
  outputPorts?: Record<string, TypedPortDefinition>;
  data?: TData;
  config?: Record<string, any>;
  artifacts: TArtifacts;
  status?: 'idle' | 'generating' | 'ready' | 'error';
  hash?: string;       // SHA256 of node config + input hashes
  isDirty?: boolean;  // Cache invalidation flag
  parentId?: string | null;
  stage?: ProductionStage;
  stageOrder?: number;
  sceneId?: string;
  plannedDurationSec?: number;
  /** Take: cut-relative action marks with their generated-time position. */
  actionMarks?: (ActionMark & { atGeneratedSec?: number })[];
  actionAlignment?: import('../../server/src/domain/generationTiming').ActionAlignment;
  previsBlocking?: import('../../server/src/services/previsLayout').PrevisLayout;
  /** Previs: one record per shot plan of its Scene (camera, duration, set changes, marks, approved rehearsal). */
  previsShots?: Record<string, import('../../server/src/services/projectService').PrevisShot>;
  /** Previs: the Scene's lighting. */
  lightRig?: import('../../server/src/domain/scene').LightRig;
  /** Previs: the set and light of each other place its shots use, by environment Asset. */
  places?: Record<string, import('../../server/src/domain/shotSet').PrevisPlace>;
  extraDirection?: string;
  shotPerformanceBeatIds?: string[];
  videoTakeArchived?: boolean;
  sourceRehearsal?: import('../../server/src/services/projectService').RehearsalSnapshot;
  sketchSelections?: Record<string, string>;
  shotList?: ShotPlan[];
  keyframes?: {
    takes: StoryboardFrame[];
    selection: { startFrameId?: string; endFrameId?: string };
    approval?: {
      startFrameId: string;
      endFrameId?: string;
      approvedAt: string;
      /** The approved camera it was approved with. */
      rehearsalId?: string;
      styleConflictFingerprint?: string;
      /** Who the shot showed when it was approved, and in which pictures. */
      castSignature?: string;
    };
    errors?: { start?: string; end?: string };
    endFrame?: 'none' | 'wanted';
  };
  shotId?: string;
  modelEngine?: ModelEngine;
  modelName?: string;
  comfyWorkflowId?: string;
  prompt?: string;
  assetBindings?: AssetBinding[];
  excludedAssetIds?: string[];
  /** On a Script: whom its shared names mean. */
  nameAnswers?: import('../../server/src/domain/sceneNames').NameAnswer[];
  inputAssetSnapshots?: InputAssetSnapshot[];
  colorTag?: 'default' | 'white' | 'blue' | 'purple' | 'emerald' | 'amber';
  isPinned?: boolean;
  orphaned?: boolean;
  isStale?: boolean;
  staleReason?: string;
  shotContextOverrides?: {
    shotType?: string;
    lensFocalLength?: string;
    aperture?: string;
    cameraMovement?: string;
    cameraOffset?: [number, number, number];
    targetOffset?: [number, number, number];
    motionSpeed?: 'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse';
    continuityNotes?: string;
    shutterAngle?: string;
    elevation?: string;
    aspectRatio?: string;
    lightingStyle?: string;
    haze?: 'none' | 'subtle' | 'light_beams' | 'heavy';
    cameraBody?: import('../../server/src/domain/cameraPackage').CameraBody;
    creativeSkills?: string[];
    allowRimLight?: boolean;
    guardOverrides?: {
      allowStylized3d?: boolean;
      allowTextOverlay?: boolean;
      allowBeautySkin?: boolean;
      allowUnrealPolish?: boolean;
    };
  };
  continuitySnapshot?: ShotContinuitySnapshot;
  filmTimelineSource?: import('../../server/src/services/filmTimeline').FilmTimelineSource;
  editorialAudio?: ServerVersionNode['editorialAudio'];
  soundItems?: SoundItem[];
  metadata?: NodeMetadata;
}

export interface NodeMetadata {
  createdAt: string;
  status: 'idle' | 'generating' | 'ready' | 'error';
  errorLog?: string;
  castRole?: {
    scriptNodeId: string;
    characterName: string;
  };
}

export type IdeaScale = 'contained' | 'multi_location' | 'expansive';

export type { TreatmentImage } from '../../server/src/domain/treatment';

export interface VersionNode extends UniversalGraphNode {
  /** What a take was made from. */
  generatedAgainst?: { startFrameId: string; endFrameId?: string; rehearsalId?: string; cameraId?: string; cameraNumber?: number };
  takeNotes?: import('../../server/src/services/projectService').TakeNote[];
  id: string;
  variantFamilyId?: string;
  variantLabel?: string;
  versionOfId?: string;
  creativeBrief?: import('../../server/src/domain/creativeBrief').CreativeBrief;
  treatment?: LookFields;
  lookShift?: Partial<TreatmentFields>;
  images?: TreatmentImage[];
  parentId: string | null;
  stage: ProductionStage;
  title: string;
  titleSource?: 'user' | 'script';
  versionLabel: string;
  prompt: string;
  modelEngine: ModelEngine;
  artifacts: {
    textContent?: string;
    ideaTurns?: IdeaTurn[];
    answersPremise?: string;
    writingIdea?: import('../../server/src/domain/writing').WritingIdea;
    pitch?: string;
    logLine?: string;
    notes?: string;
    coverImageUrl?: string;
    /** An id from `COVER_COLORS`, when the cover is a colour rather than a picture. */
    coverColor?: string;
    dramaticQuestion?: string;
    formatNotes?: string;
    tags?: string[];
    angle?: string;
    synopsis?: string;
    payoff?: string;
    feel?: string;
    pace?: string;
    structure?: StoryStructure;
    characters?: StoryCharacter[];
    mediaUrl?: string;
    audioUrl?: string;
    alphaOverlayUrl?: string;
    wordTimingsJson?: string;
    scenes?: ScreenplayScene[];
    scriptSceneId?: string;
    environment?: import('../../server/src/domain/scene').SceneEnvironment;
    continuity?: import('../../server/src/domain/scene').SceneContinuity;
    sceneNotes?: string;
    metadata?: Record<string, any>;
  };
  metadata: NodeMetadata;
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

export type WorkingCut = TimelineDocument;

export interface ProjectStyleOverrides {
  source?: 'wizard' | 'user' | string;
  palette?: {
    background?: string;
    card?: string;
    accent?: string;
    text?: string;
  };
  imageTreatment?: {
    renderStyle?: RenderStyle;
    grainIntensity?: number;
    halation?: number;
    monochrome?: boolean;
    contrast?: 'low' | 'balanced' | 'high';
    saturation?: 'muted' | 'natural' | 'vibrant' | 'monochrome';
    exposureIntent?: string;
  };
  cinematography?: {
    lightingMood?: string;
    colorHandling?: string;
    showTransform?: import('../../server/src/domain/lightingRig').ShowTransform;
  };
  negativeConstraints?: string[];
  [key: string]: any;
}

export interface FilmProject {
  camera?: import('../../server/src/domain/cameraPackage').CameraPackage;
  revision?: number;
  id: string;
  name: string;
  projectRoot: string;
  aspectRatio: AspectRatio;
  fps: number;
  continuityLedger?: ContinuityLedger;
  scenes: ProductionScene[];
  activeStoryId?: string;
  activeScriptId?: string;
  activeWorkingCutId?: string;
  variantChoices?: Record<string, Record<string, string>>;
  aiActionModels?: Record<string, string>;
  /** Per cut and Previs: how the scene was cut while that Previs was chosen. */
  sceneEdits?: Record<string, Record<string, import('../../server/src/services/sceneEdits').SceneEdit>>;
  scriptCuts?: Record<string, string>;
  timelines: Record<string, TimelineDocument>;
  assets?: Record<string, ProjectAsset>;
  /** Words the user said are not a name, so nobody asks about them again. */
  ignoredNames?: string[];
  builtPlaces?: Record<string, import('../../server/src/domain/builtPlace').BuiltPlace>;
  nodes: Record<string, VersionNode>;
  basePresetId?: string;
  styleOverrides?: ProjectStyleOverrides;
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
  // Phase 1 Universal Graph extensions:
  schemaVersion?: number;
  edges?: Record<string, GraphEdge>;
  activeSinkNodeId?: string;
  activePathNodeIds?: string[];
}

export type StudioProjectGraph = FilmProject;

export interface ProjectRegistryEntry {
  id: string;
  name: string;
  path: string;
  aspectRatio: AspectRatio;
  fps: number;
  targetDurationSec: number;
  lastOpenedAt: number;
  createdAt: number;
  previewThumbnailUrl?: string;
  previewVideoUrl?: string;
  dagNodes?: Array<{
    id: string;
    stage: string;
    title: string;
    parentId: string | null;
  }>;
  basePresetId?: string;
  styleOverrides?: ProjectStyleOverrides;
  additionalConstraints?: string[];
}

export interface GlobalStylePreset {
  id: string;
  name: string;
  description: string;
  archetype:
    | 'liquid_glass'
    | 'kinetic_type'
    | 'editorial_grain'
    | 'pop_bold'
    | 'analog_16mm'
    | 'hyper_clean'
    | 'cinema_noir'
    | 'naturalist_doc';
  tokens: {
    palette: {
      background: string;
      card: string;
      accent: string;
      text: string;
    };
    typography: {
      displayFont: string;
      bodyFont: string;
      headingCase: 'uppercase' | 'sentence_case' | 'mixed';
    };
    pacing: {
      avgCutDurationSec: number;
      rhythm: 'fast_snappy' | 'conversational' | 'cinematic_unhurried';
      usefulPauses: boolean;
    };
    motion: {
      easingCurve: string;
      overshoot: boolean;
      primaryMoves: string[];
    };
    audioRules: {
      targetLufs: number;
      musicDuckingDb: number;
      sfxSignature: string[];
    };
    negativeConstraints: string[];
  };
  styleDocMarkdown: string;
  updatedAt: number;
}
