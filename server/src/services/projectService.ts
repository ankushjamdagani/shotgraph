import { variantFamily, variantRoot, variantLabel } from '../domain/variantFamilies.js';
import { recordProjectHistory, readProjectHistorySnapshot, describeProjectChange, describeProjectChangeDetail } from './projectHistory.js';
import { initializeOriginalWorkingCut, removeDeletedCutReferences, type WorkingCutSequence } from './workingCutSequence.js';
import { copyScriptScenes, ensureWorkingCut, placeDirectorNode } from './directorSequence.js';
import { validateProject } from './projectValidation.js';
import { EventEmitter } from 'node:events';
export const projectEvents = new EventEmitter();
import { atomicWrite, serialized, containedPath, moveToTrash } from './fileSafety.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { nanoid } from 'nanoid';
import { ProjectRegistry, GlobalStylePreset } from './projectRegistry.js';
import { readProjectFormat } from './projectFormat.js';
import { GraphEdge, TypedPortDefinition, getDefaultPortsForType, getActiveLineageNodeIds } from './graphEngine.js';

const execAsync = promisify(exec);

export interface SubjectVariant {
  id: string;
  label: string; // e.g. "Formal Charcoal Blazer (Default)", "Casual Black Tee"
  promptDescription: string;
  mediaUrl?: string; // e.g. "assets/subjects/anya/var_01.png"
  isDefault: boolean;
  createdAt: number;
}

export interface ProjectSubjectAnchor {
  id: string;
  name: string; // e.g. "Anya - Lead Presenter"
  category: 'character' | 'product' | 'environment' | 'prop';
  coreDescription: string; // Base physical traits, face, hair, materials
  variants: SubjectVariant[];
  activeVariantId: string;
  createdAt: number;
}

export type ProductionStage =
  | 'story'
  | 'scene'
  | 'previs'
  | 'ideation'    // 1. Premise, hooks, angles
  | 'taste'       // 2. STYLE.md, palette, lighting rules
  | 'script'      // 3. Master dialogue & scene breakdown
  | 'assets'      // 4. Characters, products, environment anchors
  | 'shot'        // 5. Storyboard framing, lens, camera motion & rich prompt
  | 'storyboard'  // Storyboard panels
  | 'footage'     // 6. Concrete rendered MP4 video takes & audio stems
  | 'voice'       // Sound source
  | 'vfx'         // 7. Alpha channel motion graphics, kinetic text & visual effects (Track V2)
  | 'assembly';   // Working Cut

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
  direction?: { mood?: string; look?: string; notes?: string };
  parentId: string | null;
  sceneId?: string; // Optional: populated for scene, shot, footage, vfx nodes
  plannedDurationSec?: number;
  storyboardPanels?: Array<{ id: string; beat: string; notes: string; reference?: string }>;
  shotId?: string; // Optional: links footage or vfx to a specific shot
  subjectAnchorId?: string; // Optional: populated for subject asset nodes
  versionLabel: string; // e.g. "v1", "v2-humorous"
  stage: ProductionStage;
  stageOrder?: number; // 1 to 8 for horizontal layout
  title: string;
  modelEngine: 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'hyperframes' | 'external' | 'chatgpt';
  modelName?: string;
  comfyWorkflowId?: string;
  prompt: string;
  boundSubjectAnchorIds?: string[];
  position?: { x: number; y: number }; // 2D freeform spatial coordinates
  width?: number; // Custom resized width in px (default 320)
  colorTag?: 'default' | 'white' | 'blue' | 'purple' | 'emerald' | 'amber';
  isPinned?: boolean;
  isStale?: boolean;
  staleReason?: string;
  shotContextOverrides?: {
    lensFocalLength?: string;
    aperture?: string;
    cameraMovement?: string;
    motionSpeed?: 'slow_cinematic' | 'normal' | 'high_energy' | 'time_lapse';
    continuityNotes?: string;
  };
  assetMetadata?: {
    isMasterStyleAnchor?: boolean;
    styleReferenceAssetUrl?: string; // e.g. points to Anya var_01.png
    turnaroundAngle?: 'portrait' | 'three_quarter' | 'full_body' | 'macro_detail';
  };
  vfxMetadata?: {
    overlayType?: 'kinetic_text' | 'ui_mockup' | 'callout_badge' | 'atmospheric_vfx';
    inPointSec?: number;
    durationSec?: number;
    blendMode?: 'normal' | 'screen' | 'multiply' | 'additive';
  };
  externalFallback?: {
    platform: string;
    synthesizedPrompt: string;
    status: 'prompt_copied' | 'asset_imported';
  };
  artifacts: {
    textContent?: string;
    mediaUrl?: string; // e.g. MP4, PNG, WAV
    audioUrl?: string; // Voice stem or sound design WAV/MP3
    alphaOverlayUrl?: string; // ProRes 4444 MOV with alpha
    wordTimingsJson?: string;
    scriptBeats?: any[];
    metadata?: Record<string, any>;
  };
  metadata: {
    createdAt: string;
    status: 'idle' | 'generating' | 'ready' | 'error';
    errorLog?: string;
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
  threeDTakeId?: string;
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
  revision?: number;
  id: string;
  name: string;
  projectRoot: string;
  targetDurationSec: number;
  aspectRatio: '9:16' | '16:9' | '1:1' | '2.39:1';
  fps: number;
  scenes: ProductionScene[];
  activeStoryId?: string;
  activeScriptId?: string;
  activeWorkingCutId?: string;
  variantChoices?: Record<string, Record<string, string>>;
  variantSceneStates?: Record<string, Record<string, { sceneId: string; shots: SceneShot[] }>>;
  variantShotStates?: Record<string, Record<string, SceneShot>>;
  workingCutSequence: WorkingCutSequence;
  nodes: Record<string, VersionNode>;
  subjectAnchors?: ProjectSubjectAnchor[];
  masterStyleAnchorAssetUrl?: string; // Designates project-wide style reference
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
  beats?: Array<{ label: string; text: string }>;
}

export type ModelEngineType = 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'hyperframes' | 'external' | 'chatgpt';

export interface GenesisProjectConfig {
  mood?: string;
  customMood?: string;
  modelEngine?: ModelEngineType;
  directorDirective?: string;
  branches?: GenesisBranchConfig[];
  referenceUrls?: string[];
  customSpecs?: string;
  moodOptions?: Array<{ title: string; description: string }>;
  lookOptions?: Array<{ title: string; description: string }>;
}

export interface ProjectInitOptions {
  aspectRatio?: '9:16' | '16:9' | '1:1' | '2.39:1';
  fps?: number;
  targetDurationSec?: number;
  preset?: 'reel_9_16' | 'youtube_16_9' | 'ad_1_1';
  basePresetId?: string;
  initGit?: boolean;
  ideaPrompt?: string;
  emptyDAG?: boolean;
  genesisConfig?: GenesisProjectConfig;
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
      'assets/subjects',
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

    const aspectRatio: '9:16' | '16:9' | '1:1' | '2.39:1' =
      options?.aspectRatio ||
      (options?.preset === 'youtube_16_9' ? '16:9' : options?.preset === 'ad_1_1' ? '1:1' : '9:16');
    const targetDurationSec =
      options?.targetDurationSec ||
      (options?.preset === 'youtube_16_9' ? 60 : options?.preset === 'ad_1_1' ? 15 : 30);
    const fps = options?.fps || 30;

    // Default scenes tailored to duration
    const scenes =
      targetDurationSec <= 15
        ? [
            { id: 'scene_01', name: 'Scene 1: Hook & Core Problem', order: 1, targetDurationSec: 3 },
            { id: 'scene_02', name: 'Scene 2: Solution & Proof', order: 2, targetDurationSec: 8 },
            { id: 'scene_03', name: 'Scene 3: Direct Offer / CTA', order: 3, targetDurationSec: 4 },
          ]
        : [
            { id: 'scene_01', name: 'Scene 1: The Hook', order: 1, targetDurationSec: 3 },
            { id: 'scene_02', name: 'Scene 2: Core Value & Problem', order: 2, targetDurationSec: Math.floor(targetDurationSec * 0.35) },
            { id: 'scene_03', name: 'Scene 3: Proof & Feature Reveal', order: 3, targetDurationSec: Math.floor(targetDurationSec * 0.45) },
            { id: 'scene_04', name: 'Scene 4: Call to Action', order: 4, targetDurationSec: Math.max(4, targetDurationSec - 3 - Math.floor(targetDurationSec * 0.35) - Math.floor(targetDurationSec * 0.45)) },
          ];

    // Create complete 8-stage video production DAG starting from Idea (or blank if emptyDAG requested)
    const initialNodes: Record<string, VersionNode> = {};

    let finalScenes = scenes;
    if (options?.emptyDAG && !options.ideaPrompt?.trim()) {
      finalScenes = [];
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
          textContent: `Core Premise: ${ideaPrompt}`,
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
      const story = genConfig.branches![0];
      const engine = genConfig.modelEngine ?? 'antigravity-cli';
      const metadata = { createdAt: new Date().toISOString(), status: 'ready' as const };
      const brief = options.ideaPrompt?.trim() || story.summary || story.title;
      initialNodes.node_idea_01 = {
        id: 'node_idea_01', parentId: null, stage: 'ideation', title: name,
        versionLabel: 'v1.0', modelEngine: engine, prompt: brief,
        position: { x: 120, y: 120 }, artifacts: { textContent: brief }, metadata,
      };
      genConfig.branches!.forEach((branch, index) => {
        const id = 'node_story_' + String(index + 1).padStart(2, '0');
        const narrative = branch.story || branch.summary || branch.title;
        initialNodes[id] = {
          id, parentId: 'node_idea_01', stage: 'story', title: branch.title,
          versionLabel: 'v1.0', modelEngine: engine, prompt: narrative,
          position: { x: 520, y: 120 + index * 220 },
          artifacts: { textContent: narrative, metadata: {
            genesisConfig: { ...genConfig, branches: [branch] }, aesthetic: branch.aesthetic, mood: genConfig.mood,
          } },
          metadata: { ...metadata },
        };
      });
      const directions = [
        { kind: 'mood', title: 'Mood', selected: genConfig.customMood || genConfig.mood, options: genConfig.moodOptions },
        { kind: 'look', title: 'Visual Look', selected: story.customLook || story.aesthetic, options: genConfig.lookOptions },
      ];
      for (const [index, direction] of directions.entries()) {
        if (!direction.selected) continue;
        const id = 'node_direction_' + direction.kind;
        const options = direction.options ?? [];
        initialNodes[id] = {
          id, parentId: null, type: 'direction.' + direction.kind, stage: 'taste', title: direction.title,
          versionLabel: 'v1.0', modelEngine: 'external', prompt: '', position: { x: 120, y: 390 + index * 180 },
          artifacts: { metadata: { selected: direction.selected, projectDefault: true,
            options: options.some(option => option.title === direction.selected) ? options : [{ title: direction.selected, description: '' }, ...options] } },
          metadata: { ...metadata },
        };
      }
    } else {
      const metadata = { createdAt: new Date().toISOString(), status: 'idle' as const };
      const add = (id: string, stage: ProductionStage, parentId: string | null, title: string, fields: Partial<VersionNode> = {}) => {
        initialNodes[id] = { id, stage, parentId, title, versionLabel: 'Variant A', modelEngine: 'external',
          prompt: '', artifacts: {}, metadata: { ...metadata }, ...fields };
      };
      add('node_idea_01', 'ideation', null, 'Idea Concept & Thesis', { prompt: options?.ideaPrompt ?? name, position: { x: 120, y: 120 } });
      add('node_story_01', 'story', 'node_idea_01', name, { position: { x: 520, y: 120 } });
      add('node_taste_01', 'taste', null, 'Visual Look', { type: 'direction.look', position: { x: 120, y: 400 } });
      add('node_scene_01_v1', 'script', 'node_story_01', 'Screenplay', { position: { x: 920, y: 120 } });
      add('node_asset_01', 'assets', null, 'Lead Presenter', { position: { x: 1720, y: 450 } });
      finalScenes = scenes.map((scene, index) => {
        const sceneNodeId = 'node_scene_' + (index + 1);
        const shotId = index === 0 ? 'node_shot_01' : 'node_shot_' + (index + 1);
        add(sceneNodeId, 'scene', 'node_scene_01_v1', scene.name, { sceneId: scene.id, position: { x: 1320, y: 120 + index * 310 } });
        add(shotId, 'shot', sceneNodeId, 'Shot ' + (index + 1), { sceneId: scene.id, position: { x: 1720, y: 120 + index * 310 } });
        return { ...scene, scriptId: 'node_scene_01_v1' };
      });
      add('node_footage_01', 'footage', 'node_shot_01', 'Take 1', { sceneId: scenes[0].id, shotId: 'node_shot_01', position: { x: 2120, y: 120 } });
      add('node_vfx_01', 'vfx', null, 'Effect', { position: { x: 2520, y: 450 } });
    }

    const basePresetId = options?.basePresetId || 'liquid_glass';
    const basePreset = await ProjectRegistry.getStylePreset(basePresetId);
    const resolvedStyle = ProjectRegistry.resolveCompositeStyle(basePreset, {}, []);

    const initialProject: FilmProject = {
      id: nanoid(8),
      name,
      projectRoot,
      targetDurationSec,
      aspectRatio,
      fps,
      scenes: finalScenes,
      activeStoryId: initialNodes.node_story_01?.id,
      schemaVersion: 3, edges: {}, workingCutSequence: { version: 1, originalByScript: {}, cuts: {} },
      nodes: initialNodes,
      subjectAnchors: [],
      basePresetId,
      styleOverrides: {},
      additionalConstraints: [],
      styleMarkdown: resolvedStyle.markdown,
      styleTokens: resolvedStyle.tokens,
    };

    const project = initialProject;
    for (const node of Object.values(project.nodes)) {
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
    for (const script of Object.values(project.nodes).filter(n => n.stage === 'script')) {
      const cut = ensureWorkingCut(project, script);
      initializeOriginalWorkingCut(project, script.id, cut.id);
      project.workingCutSequence.cuts[cut.id].scenes = project.scenes.filter(s => s.scriptId === script.id).map(s => ({ sceneId: s.id, shots: [] }));
      project.activeScriptId ??= script.id;
    }
    if (project.activeScriptId) {
      project.activeWorkingCutId = project.workingCutSequence.originalByScript[project.activeScriptId];
      project.activeSinkNodeId = project.activeWorkingCutId;
    }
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
      styleOverrides: {},
      additionalConstraints: [],
    });

    return project;
    });
  }

  /**
   * Loads project state from disk.
   */
  static async loadProject(projectRoot: string, options: { trackOpened?: boolean } = {}): Promise<FilmProject> {
    const projectJsonPath = path.join(projectRoot, '.studio', 'project.json');
    try {
      const data = await fs.readFile(projectJsonPath, 'utf-8');
      const raw = JSON.parse(data);
      if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string' || !raw.nodes || !Array.isArray(raw.scenes)) throw new Error('Invalid project state');
      const project = readProjectFormat(raw);


      project.subjectAnchors = project.subjectAnchors || [];
      // Read-only operations such as copying must preserve the source recency.
      if (options.trackOpened !== false) await ProjectRegistry.registerProject(projectRoot, project, {
        basePresetId: project.basePresetId,
        styleOverrides: project.styleOverrides,
        additionalConstraints: project.additionalConstraints,
      });
      return project;
    } catch (error: any) {
      throw Object.assign(new Error(error.code === 'ENOENT' ? 'Project not found' : 'Project could not be read. Original files were preserved.'), {
        statusCode: error.code === 'ENOENT' ? 404 : 422,
        cause: error,
      });
    }
  }

  /**
   * Persists project state to disk.
   */
  static async saveProject(project: FilmProject, afterPersist?: () => Promise<void>, options: { beforePersist?: (existing: FilmProject) => Promise<void>; historyLabel?: string; historyDetail?: string; restoredFromId?: string } = {}): Promise<void> {
    await serialized(project.projectRoot, async () => {
      const projectJsonPath = path.join(project.projectRoot, '.studio', 'project.json');
      const existing = JSON.parse(await fs.readFile(projectJsonPath, 'utf8'));
      if ((existing.revision || 0) !== (project.revision || 0)) {
        throw Object.assign(new Error('This project changed in another session. Reload before saving.'), { statusCode: 409 });
      }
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
      projectEvents.emit('saved', structuredClone(projectV3));
      if (afterPersist) await afterPersist();
      if (project.styleMarkdown) await atomicWrite(path.join(project.projectRoot, 'STYLE.md'), project.styleMarkdown);
      await ProjectRegistry.registerProject(project.projectRoot, project, {
        basePresetId: project.basePresetId, styleOverrides: project.styleOverrides,
        additionalConstraints: project.additionalConstraints,
      });
    });
  }

  /** Copy managed project content into a new sibling folder without sharing media. */
  static async duplicateProject(sourceRoot: string, options: { name?: string; destination?: string; revision?: number; historyId?: string } = {}): Promise<FilmProject> {
    return serialized(sourceRoot, async () => {
      const current = await this.loadProject(sourceRoot, { trackOpened: false });
      const source = options.historyId ? readProjectFormat(await readProjectHistorySnapshot(current, options.historyId)) : current;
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
    versionLabel: string,
    prompt: string,
    modelEngine?: VersionNode['modelEngine'],
    scriptStart: 'full' | 'script' = 'full'
  ): Promise<VersionNode> {
    const parent = project.nodes[parentNodeId];
    if (!parent) {
      throw new Error(`Parent node "${parentNodeId}" not found in project DAG.`);
    }

    if (parent.stage === 'ideation') throw Object.assign(new Error('A project has one Idea. Edit the existing Idea.'), { statusCode: 400 });
    if (parent.type === 'director.working_cut') throw Object.assign(new Error('Create Working Cut variants through the Working Cut flow.'), { statusCode: 400 });
    const family = variantFamily(project.nodes, parent.id);
    let index = family.length;
    while (family.some(n => n.variantLabel === variantLabel(index))) index++;
    const label = variantLabel(index);
    const prefix = parent.sceneId || parent.stage || 'node';
    const newNodeId = `node_${prefix}_${nanoid(6)}`;
    const newNode: VersionNode = {
      ...parent,
      id: newNodeId,
      parentId: parent.parentId,
      versionOfId: variantFamily(project.nodes, parentNodeId)[0].id,
      variantFamilyId: variantRoot(project.nodes, parentNodeId),
      variantLabel: label,
      position: { x: parent.position?.x ?? 120, y: Math.max(...variantFamily(project.nodes, parent.id).map(n => n.position?.y ?? 120)) + 300 },
      sceneId: parent.sceneId,
      shotId: parent.shotId,
      subjectAnchorId: parent.subjectAnchorId,
      versionLabel: label,
      stage: parent.stage,
      stageOrder: parent.stageOrder,
      title: variantFamily(project.nodes, parent.id)[0].title.replace(/ \(Variant [A-Z]+\)$/, '') + ` (${label})`,
      modelEngine: modelEngine || parent.modelEngine,
      prompt,
      boundSubjectAnchorIds: parent.boundSubjectAnchorIds ? [...parent.boundSubjectAnchorIds] : undefined,
      shotContextOverrides: parent.shotContextOverrides ? { ...parent.shotContextOverrides } : undefined,
      assetMetadata: parent.assetMetadata ? { ...parent.assetMetadata } : undefined,
      vfxMetadata: parent.vfxMetadata ? { ...parent.vfxMetadata } : undefined,
      artifacts: structuredClone(parent.artifacts),
      metadata: {
        createdAt: new Date().toISOString(),
        status: 'idle',
      },
    };

    if (parent.type === 'direction.mood' || parent.type === 'direction.look') {
      newNode.artifacts = structuredClone(parent.artifacts);
      newNode.artifacts.metadata = { ...newNode.artifacts.metadata, projectDefault: false };
    }
    if (parent.stage === 'scene' && parent.sceneId) {
      const scene = project.scenes.find(item => item.id === parent.sceneId);
      if (scene) {
        newNode.sceneId = 'scene_' + nanoid(8);
        project.scenes.push({ ...scene, id: newNode.sceneId, name: newNode.title, order: project.scenes.length + 1 });
      }
    }
    project.nodes[newNodeId] = newNode;
    // A version alternative inherits the parent's upstream dependencies, not a cyclic peer link.
    if(project.edges) for(const edge of Object.values(project.edges).filter(edge=>edge.targetNodeId===parentNodeId)) {
      const output=project.nodes[edge.sourceNodeId]?.outputPorts?.[edge.sourcePortId];
      const input=newNode.inputPorts?.[edge.targetPortId];
      if(output && input && output.type===input.type){const id=`edge_${nanoid(8)}`;project.edges[id]={...edge,id,targetNodeId:newNodeId};}
    }
    if (parent.stage === 'script') {
      if (scriptStart === 'full') copyScriptScenes(project, parent, newNode);
      else {
        const cut = ensureWorkingCut(project, newNode);
        initializeOriginalWorkingCut(project, newNode.id, cut.id);
      }
    }
    await this.saveProject(project);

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
    const parentId = target.parentId;

    // If requested, clean up generated media files from system
    if (target.stage === 'script' && project.scenes.some((scene) => scene.scriptId === nodeId)) {
      throw Object.assign(new Error('Remove the scenes in this branch before deleting its script.'), { statusCode: 409 });
    }
    const sequence = project.workingCutSequence;
    if (Object.values(sequence.originalByScript).includes(nodeId)) {
      throw Object.assign(new Error('The original Working Cut is required by its Script.'), { statusCode: 409 });
    }
    if (target.stage === 'script' && Object.values(sequence.cuts).some(cut => cut.scriptId === nodeId)) {
      throw Object.assign(new Error('Remove the Script’s variants and use the branch deletion action.'), { statusCode: 409 });
    }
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
      if (target.assetMetadata?.styleReferenceAssetUrl) {
        mediaFilesToDelete.push(target.assetMetadata.styleReferenceAssetUrl);
      }

      const root = project.projectRoot;
      for (const relPath of new Set(mediaFilesToDelete)) {
        const inUse = Object.values(project.nodes).some((node) => node.id !== nodeId &&
          [node.artifacts.mediaUrl, node.artifacts.audioUrl, node.artifacts.alphaOverlayUrl,
            node.assetMetadata?.styleReferenceAssetUrl].includes(relPath));
        const subjectUses = project.subjectAnchors?.some((anchor) =>
          anchor.variants.some((variant) => variant.mediaUrl === relPath));
        if (inUse || subjectUses || project.masterStyleAnchorAssetUrl === relPath) continue;
        if (!relPath) continue;
        const absPath = containedPath(root, relPath);
        await moveToTrash(absPath);
      }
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
    await this.saveProject(project);
    return project;
  }

  /**
   * Updates fields on an existing node.
   */
  static async updateNode(
    project: FilmProject,
    nodeId: string,
    patch: Partial<VersionNode>
  ): Promise<VersionNode> {
    if (!project.nodes[nodeId]) {
      throw new Error(`Node "${nodeId}" not found in project.`);
    }

    const current = project.nodes[nodeId];
    const planChanged = (current.stage === 'shot' || current.stage === 'script') && (
      (patch.prompt !== undefined && patch.prompt !== current.prompt) ||
      (patch.direction !== undefined && JSON.stringify(patch.direction) !== JSON.stringify(current.direction)) ||
      (patch.artifacts?.textContent !== undefined && patch.artifacts.textContent !== current.artifacts.textContent) ||
      (patch.plannedDurationSec !== undefined && patch.plannedDurationSec !== current.plannedDurationSec) ||
      (patch.shotContextOverrides !== undefined &&
        JSON.stringify(patch.shotContextOverrides) !== JSON.stringify(current.shotContextOverrides))
    );
    if (planChanged) {
      const affectedScenes = new Set(project.scenes.filter((scene) => scene.scriptId === nodeId).map((scene) => scene.id));
      for (const item of Object.values(project.nodes)) {
        const changed = current.stage === 'shot' ? item.shotId === nodeId : item.sceneId && affectedScenes.has(item.sceneId);
        if (!changed) continue;
        item.isStale = true;
        item.staleReason = current.stage === 'shot' ? 'The shot plan changed.' : 'The script changed.';
      }
    }

    project.nodes[nodeId] = {
      ...project.nodes[nodeId],
      ...patch,
      shotContextOverrides: {
        ...(project.nodes[nodeId].shotContextOverrides || {}),
        ...(patch.shotContextOverrides || {}),
      },
      assetMetadata: {
        ...(project.nodes[nodeId].assetMetadata || {}),
        ...(patch.assetMetadata || {}),
      },
      vfxMetadata: {
        ...(project.nodes[nodeId].vfxMetadata || {}),
        ...(patch.vfxMetadata || {}),
      },
    };

    await this.saveProject(project);
    return project.nodes[nodeId];
  }
}
