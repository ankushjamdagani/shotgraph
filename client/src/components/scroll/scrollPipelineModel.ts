import { resolveAssetVariant, type ProjectAsset } from '../../../../server/src/domain/assets';
import { evaluateProjectReadiness } from '../../../../server/src/domain/readiness';
import { resolvePlan } from '../../../../server/src/domain/shotPlan';
import { describeTreatment, effectiveTreatment } from '../../../../server/src/domain/treatment';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';
import type { ProjectJob } from '../activity/projectJobs';
import {
  indexShotTakes,
  jobForNode,
  nodeStatus,
  usableShotTakes,
  type NodeStatus,
} from '../canvas/graph/nodeStatus';
import { listStageNodes, resolveWritingChain } from '../writing/writingUtils';

export type ScrollStageId = 'idea' | 'story' | 'assets' | 'script' | 'scenes' | 'assembly';

export interface ScrollAssetItem {
  asset: ProjectAsset;
  previewPath?: string;
  hasVoice: boolean;
}

export interface ScrollShotItem {
  node: VersionNode;
  status: NodeStatus;
  dots: {
    sketch: boolean;
    camera: boolean;
    keyframe: boolean;
    take: boolean;
  };
}

export interface ScrollSceneItem {
  sceneNode: VersionNode;
  status: NodeStatus;
  previsNode?: VersionNode;
  previsStatus?: NodeStatus;
  shots: ScrollShotItem[];
}

export interface ScrollPipelineModel {
  idea?: VersionNode;
  ideaStatus?: NodeStatus;
  ideas: VersionNode[];

  treatment?: VersionNode;
  treatmentStatus?: NodeStatus;
  treatments: VersionNode[];
  treatmentSummary: string;

  story?: VersionNode;
  storyStatus?: NodeStatus;
  stories: VersionNode[];

  characters: ScrollAssetItem[];
  locations: ScrollAssetItem[];
  otherAssets: ScrollAssetItem[];
  assetsStatus: NodeStatus;

  script?: VersionNode;
  scriptStatus?: NodeStatus;
  scripts: VersionNode[];
  scriptScenes: ScreenplayScene[];

  scenes: ScrollSceneItem[];
  scenesStatus: NodeStatus;

  readiness: ReturnType<typeof evaluateProjectReadiness>;
  assemblyStatus: NodeStatus;
}

function summarizeStageStatus(statuses: NodeStatus[]): NodeStatus {
  if (statuses.length === 0) {
    return { state: 'empty', label: 'Empty' };
  }
  if (statuses.some((s) => s.state === 'failed')) {
    return { state: 'failed', label: 'Failed' };
  }
  if (statuses.some((s) => s.state === 'running')) {
    return { state: 'running', label: 'Running' };
  }
  if (statuses.some((s) => s.state === 'stale')) {
    return { state: 'stale', label: 'Stale' };
  }
  if (statuses.every((s) => s.state === 'approved')) {
    return { state: 'approved', label: 'Approved' };
  }
  if (statuses.some((s) => s.state !== 'empty')) {
    return { state: 'draft', label: 'Draft' };
  }
  return { state: 'empty', label: 'Empty' };
}

function buildShotItem(
  project: FilmProject,
  shot: VersionNode,
  jobs: readonly ProjectJob[],
  takesByShot: Map<string, VersionNode[]>,
): ScrollShotItem {
  const status = nodeStatus(project, shot, jobForNode(project, jobs, shot.id), { takesByShot });
  const plan = resolvePlan(project.nodes, shot.id);
  const takes = takesByShot.get(shot.id) ?? usableShotTakes(project, shot.id);

  const hasSketch = Boolean(shot.artifacts?.mediaUrl);
  const hasCamera = Boolean(plan?.plan);
  const hasKeyframe = Boolean(
    (shot.keyframes?.takes?.length ?? 0) > 0 || shot.artifacts?.mediaUrl,
  );
  const hasTake = takes.length > 0;

  return {
    node: shot,
    status,
    dots: {
      sketch: hasSketch,
      camera: hasCamera,
      keyframe: hasKeyframe,
      take: hasTake,
    },
  };
}

/**
 * Projects the project's graph onto a linear Active Path for the Scroll workspace.
 * Reuses the writing chain, treatment inheritance, and node status rules.
 */
export function buildScrollPipelineModel(
  project: FilmProject,
  jobs: readonly ProjectJob[] = [],
  selected?: {
    ideaId?: string | null;
    storyId?: string | null;
    scriptId?: string | null;
    treatmentId?: string | null;
  },
): ScrollPipelineModel {
  const chain = resolveWritingChain(
    project,
    selected?.ideaId,
    selected?.storyId,
    selected?.scriptId,
  );
  const treatments = listStageNodes(project, 'treatment');
  const activeTreatment =
    (selected?.treatmentId ? treatments.find((t) => t.id === selected.treatmentId) : undefined) ??
    chain.treatment ??
    treatments[0];

  const takesByShot = indexShotTakes(project);

  const ideaStatus = chain.activeIdea
    ? nodeStatus(project, chain.activeIdea, jobForNode(project, jobs, chain.activeIdea.id), {
        takesByShot,
      })
    : undefined;

  const treatmentStatus = activeTreatment
    ? nodeStatus(project, activeTreatment, jobForNode(project, jobs, activeTreatment.id), {
        takesByShot,
      })
    : undefined;

  const resolvedTreatment = activeTreatment
    ? effectiveTreatment(project, activeTreatment)
    : undefined;
  const treatmentSummary = resolvedTreatment ? describeTreatment(resolvedTreatment) : '';

  const storyStatus = chain.activeStory
    ? nodeStatus(project, chain.activeStory, jobForNode(project, jobs, chain.activeStory.id), {
        takesByShot,
      })
    : undefined;

  const scriptStatus = chain.activeScript
    ? nodeStatus(project, chain.activeScript, jobForNode(project, jobs, chain.activeScript.id), {
        takesByShot,
      })
    : undefined;

  const scriptScenes: ScreenplayScene[] = Array.isArray(chain.activeScript?.artifacts?.scenes)
    ? chain.activeScript.artifacts.scenes
    : [];

  const allNodes = Object.values(project.nodes);
  const sceneOrder = new Map(project.scenes.map((scene, index) => [scene.id, index]));

  const activeSceneNodes = allNodes
    .filter((node) => {
      if (node.stage !== 'scene' || node.orphaned) return false;
      if (chain.activeScript && node.parentId && node.parentId !== chain.activeScript.id) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aOrder = a.sceneId !== undefined ? (sceneOrder.get(a.sceneId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      const bOrder = b.sceneId !== undefined ? (sceneOrder.get(b.sceneId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return a.title.localeCompare(b.title);
    });

  const scenes: ScrollSceneItem[] = activeSceneNodes.map((sceneNode) => {
    const status = nodeStatus(project, sceneNode, jobForNode(project, jobs, sceneNode.id), {
      takesByShot,
    });
    const previsNode = allNodes.find(
      (n) =>
        n.stage === 'previs' &&
        (n.parentId === sceneNode.id || (sceneNode.sceneId && n.sceneId === sceneNode.sceneId)),
    );
    const previsStatus = previsNode
      ? nodeStatus(project, previsNode, jobForNode(project, jobs, previsNode.id), { takesByShot })
      : undefined;

    const shots = allNodes
      .filter(
        (n) =>
          n.stage === 'shot' &&
          ((sceneNode.sceneId && n.sceneId === sceneNode.sceneId) ||
            (previsNode && n.parentId === previsNode.id) ||
            n.parentId === sceneNode.id),
      )
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
      .map((shot) => buildShotItem(project, shot, jobs, takesByShot));

    return {
      sceneNode,
      status,
      previsNode,
      previsStatus,
      shots,
    };
  });

  const allAssets = Object.values(project.assets ?? {}).filter(
    (asset) => !chain.activeStory || !asset.storyId || asset.storyId === chain.activeStory.id,
  );
  const toAssetItem = (asset: ProjectAsset): ScrollAssetItem => {
    const variant = resolveAssetVariant(asset);
    const previewPath = variant.media?.mediaUrl;
    const hasVoice = Boolean(asset.voiceProfile?.settings.voiceId || asset.voiceVariants?.length);
    return { asset, previewPath, hasVoice };
  };
  const characters = allAssets.filter((a) => a.category === 'character').map(toAssetItem);
  const locations = allAssets.filter((a) => a.category === 'environment').map(toAssetItem);
  const otherAssets = allAssets
    .filter((a) => a.category !== 'character' && a.category !== 'environment')
    .map(toAssetItem);
  const assetsStatus: NodeStatus =
    allAssets.length > 0
      ? { state: 'approved', label: `${allAssets.length} asset${allAssets.length === 1 ? '' : 's'}` }
      : { state: 'empty', label: 'Empty' };

  const scenesStatus = summarizeStageStatus(scenes.map((s) => s.status));
  const readiness = evaluateProjectReadiness(project as Parameters<typeof evaluateProjectReadiness>[0]);
  const assemblyStatus: NodeStatus =
    readiness.blockerCount > 0
      ? { state: 'stale', label: `${readiness.blockerCount} blocker${readiness.blockerCount === 1 ? '' : 's'}` }
      : readiness.warningCount > 0
        ? { state: 'draft', label: `${readiness.warningCount} warning${readiness.warningCount === 1 ? '' : 's'}` }
        : { state: 'approved', label: 'Ready' };

  return {
    idea: chain.activeIdea,
    ideaStatus,
    ideas: chain.ideas,
    treatment: activeTreatment,
    treatmentStatus,
    treatments,
    treatmentSummary,
    story: chain.activeStory,
    storyStatus,
    stories: chain.stories,
    characters,
    locations,
    otherAssets,
    assetsStatus,
    script: chain.activeScript,
    scriptStatus,
    scripts: chain.scripts,
    scriptScenes,
    scenes,
    scenesStatus,
    readiness,
    assemblyStatus,
  };
}
