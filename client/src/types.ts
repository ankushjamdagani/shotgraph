import type { TimelineDocument } from '../../server/src/domain/timeline';
import type {
  VoiceController,
  VoiceLineCue,
  VoiceSettings,
  VoiceTake,
  VoiceTakeRecord,
} from '../../server/src/domain/voiceContracts';
import type {
  AudioSpec,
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
import type { ProjectIntent } from '../../server/src/domain/screenplay';
import type { ContinuityLedger, ShotContinuitySnapshot } from '../../server/src/domain/continuity';
import type { NodeDirection } from '../../server/src/domain/direction';
import type { StoryCharacter, StoryPacing, StoryStructure } from '../../server/src/domain/story';
import type { RenderStyle } from '../../server/src/domain/styleTreatment';
export type {
  AspectRatio,
  ProjectIntent,
  ContinuityLedger,
  ShotContinuitySnapshot,
  NodeDirection,
  RenderStyle,
  StoryCharacter,
  StoryPacing,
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
  VoiceController,
  VoiceLineCue,
  VoiceSettings,
  VoiceTakeRecord,
};
export type WorkspaceFocusMode = 'all' | 'story' | 'shots' | 'edit';

const WORKSPACE_FOCUS_STAGES: Record<Exclude<WorkspaceFocusMode, 'all'>, ReadonlySet<ProductionStage>> = {
  story: new Set<ProductionStage>(['ideation', 'taste', 'story', 'script']),
  shots: new Set<ProductionStage>([
    'scene',
    'storyboard',
    'shot',
    'previs',
    'footage',
    'motion',
    'motion_take',
    'voice',
    'voice_take',
  ]),
  edit: new Set<ProductionStage>(['footage', 'motion', 'motion_take', 'voice_take', 'sound', 'vfx', 'assembly', 'export']),
};

export function isStageInWorkspaceFocus(stage: ProductionStage | undefined, focus: WorkspaceFocusMode): boolean {
  if (focus === 'all' || !stage) return true;
  return WORKSPACE_FOCUS_STAGES[focus].has(stage);
}

export type ModelEngine = 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'hyperframes' | 'external' | 'chatgpt';

export type ProductionStage =
  | 'story'
  | 'scene'
  | 'motion'
  | 'motion_take'
  | 'previs'
  | 'ideation'    // 1. Premise, hooks, angles
  | 'taste'       // 2. STYLE.md, palette, lighting rules
  | 'script'      // 3. Master dialogue & scene breakdown
  | 'shot'        // 5. Storyboard framing, lens, camera motion & rich prompt
  | 'storyboard'  // Storyboard panels
  | 'footage'     // 6. Concrete rendered MP4 video takes & audio stems
  | 'voice'       // Voice performance controller (gen.voice)
  | 'voice_take'  // Immutable generated speech take (source.voice)
  | 'sound'       // Generic audio source (source.audio)
  | 'vfx'         // 7. Alpha channel motion graphics, kinetic text & visual effects (Track V2)
  | 'assembly'   // Video
  | 'export';     // 8. Multi-format distribution master & delivery bundle

export type PortType =
  | 'story'         // Screenplay, dialogue, prompts, negative guards
  | 'style'         // Aesthetic tokens, color palettes, prompt DNA
  | 'spatial_3d'    // Camera trajectories, 3D meshes, transforms, lighting
  | 'media'         // Rendered frames, MP4 video streams, alpha mattes
  | 'audio'         // Dialogue voice stems, sound effects, music tracks
  | 'control_curve' // Continuous scalar/vector curves (FOV zoom, ease curves)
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
  type?: 'primary' | 'effect_feed' | 'camera_control' | 'audio_sync' | 'direction_mood' | 'direction_look';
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
  /** Previs: cut-relative action marks. Take: the same marks with their generated-time position. */
  actionMarks?: (import('../../server/src/domain/generationTiming').ActionMark & { atGeneratedSec?: number })[];
  actionAlignment?: import('../../server/src/domain/generationTiming').ActionAlignment;
  previsDetailLevel?: import('../../server/src/domain/previsDetail').PrevisDetailLevel;
  previsBlocking?: import('../../server/src/services/previsLayout').PrevisLayout;
  approvedRehearsal?: import('../../server/src/services/projectService').RehearsalSnapshot;
  preferredVideoTakeId?: string;
  shotPerformanceBeatIds?: string[];
  videoTakeArchived?: boolean;
  sourceRehearsal?: import('../../server/src/services/projectService').RehearsalSnapshot;
  storyboardPanels?: import('../../server/src/domain/storyboard').StoryboardPanel[];
  keyframes?: {
    takes: import('../../server/src/domain/storyboard').StoryboardFrame[];
    selection: { startFrameId?: string; endFrameId?: string };
    approval?: {
      startFrameId: string;
      endFrameId?: string;
      approvedAt: string;
      styleConflictFingerprint?: string;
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
  inputAssetSnapshots?: InputAssetSnapshot[];
  colorTag?: 'default' | 'white' | 'blue' | 'purple' | 'emerald' | 'amber';
  isPinned?: boolean;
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
    hazeAtmosphere?: 'none' | 'subtle' | 'volumetric' | 'heavy';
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
  vfxMetadata?: {
    overlayType?: 'kinetic_text' | 'ui_mockup' | 'callout_badge' | 'atmospheric_vfx';
    inPointSec?: number;
    durationSec?: number;
    blendMode?: 'normal' | 'screen' | 'multiply' | 'additive';
  };
  voiceController?: VoiceController;
  voiceTake?: VoiceTake;
  filmTimelineSource?: import('../../server/src/services/filmTimeline').FilmTimelineSource;
  editorialAudio?: import('../../server/src/services/projectService').VersionNode['editorialAudio'];
  audioSpec?: AudioSpec;
  soundItems?: import('../../server/src/domain/audio').SoundItem[];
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

export interface IdeaProtagonist {
  nameOrRole: string;
  want: string;
  flaw: string;
}

export interface VersionNode extends UniversalGraphNode {
  id: string;
  variantFamilyId?: string;
  variantLabel?: string;
  versionOfId?: string;
  direction?: NodeDirection;
  parentId: string | null;
  stage: ProductionStage;
  title: string;
  titleSource?: 'user' | 'script';
  versionLabel: string;
  prompt: string;
  modelEngine: ModelEngine;
  artifacts: {
    textContent?: string;
    logLine?: string;
    protagonist?: IdeaProtagonist;
    opposition?: string;
    stakes?: string;
    dramaticQuestion?: string;
    endingFeel?: string;
    formatNotes?: string;
    scale?: IdeaScale;
    payoff?: string;
    distinction?: string;
    structure?: StoryStructure;
    pacing?: StoryPacing;
    characters?: StoryCharacter[];
    mediaUrl?: string;
    audioUrl?: string;
    alphaOverlayUrl?: string;
    wordTimingsJson?: string;
    scenes?: import('../../server/src/domain/screenplay').ScreenplayScene[];
    scriptSceneId?: string;
    environment?: import('../../server/src/domain/scene').SceneEnvironment;
    blocking?: import('../../server/src/domain/scene').SceneBlocking;
    continuity?: import('../../server/src/domain/scene').SceneContinuity;
    suggestedAssets?: Array<{
      name: string;
      category: 'character' | 'prop' | 'environment' | 'product';
      description: string;
      reason?: string;
    }>;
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
  targetDurationSec: number;
  aspectRatio: AspectRatio;
  fps: number;
  projectIntent?: ProjectIntent;
  continuityLedger?: ContinuityLedger;
  scenes: ProductionScene[];
  activeStoryId?: string;
  activeScriptId?: string;
  activeWorkingCutId?: string;
  variantChoices?: Record<string, Record<string, string>>;
  variantSceneStates?: Record<string, Record<string, { sceneId: string; shots: SceneShot[] }>>;
  variantShotStates?: Record<string, Record<string, SceneShot>>;
  timelines: Record<string, TimelineDocument>;
  assets?: Record<string, ProjectAsset>;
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

export interface AgentPresence {
  agentId: string;
  name: string;
  modelEngine: ModelEngine;
  color: string;
  activeNodeId: string | null;
  status: 'idle' | 'thinking' | 'generating' | 'rendering' | 'error';
  activityMessage: string;
  updatedAt: number;
}
