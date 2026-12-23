import { useEffect, useMemo, useRef } from 'react';
import type { FilmProject } from '../../types';
import { projectRevision } from '../../services/api';
import { projectSaveState } from '../../services/projectSaveState';
import { CastBody, useCastView, type CastView } from '../cast/CastPanel';
import type { CastScope } from '../cast/castModel';
import { useCastActions } from '../cast/useCastActions';
import { buildPipelineFlowModel } from '../writing/pipelineFlowModel';
import { loadScriptDraft } from '../writing/scriptDraftStorage';
import { resolveWritingChain } from '../writing/writingUtils';

export interface AssetPanelProps {
  project: FilmProject;
  activeAssetId: string | null;
  selectedNodeId?: string | null;
  onUpdateProject: (updated: FilmProject) => void;
  onSelectAsset: (assetId: string | null) => void;
  onSelectNode?: (nodeId: string) => void;
  onHoverAsset?: (assetId: string | null) => void;
  onClose: () => void;
}

const WIDTH = { list: 480, card: 640, editor: 640, studio: 760 };

/** The full list, editor and studio of Linear, over the canvas. */
export function AssetPanel({ project, activeAssetId, selectedNodeId, onUpdateProject, onSelectAsset, onSelectNode, onHoverAsset, onClose }: AssetPanelProps) {
  const flow = useMemo(() => buildPipelineFlowModel(project, resolveWritingChain(project).activeScript), [project]);
  const latest = useRef(project);
  latest.current = project;
  const { view, goTo, guard, kept } = useCastView();
  // The canvas says which one is open; the studio is a step inside it.
  useEffect(() => {
    goTo(activeAssetId ? { kind: 'editor', assetId: activeAssetId } : { kind: 'list' });
  }, [activeAssetId, goTo]);

  const actions = useCastActions({
    // Open canvas editors save on their own, possibly just before this renders again.
    getProject: () => ({ ...latest.current, revision: Math.max(latest.current.revision ?? 0, projectRevision(project.id) ?? 0) }),
    onUpdate: (next) => {
      latest.current = next;
      onUpdateProject(next);
    },
    flush: async () => {
      const state = projectSaveState(project.id);
      return state.hasUnsavedChanges() ? state.save(async () => {}) : true;
    },
    // The script's editor is not open here, but it may have left a draft that a rename would run past.
    scriptDraftState: () => {
      const kept = [undefined, ...Object.values(latest.current.nodes).filter((node) => node.stage === 'script')].some((script) => {
        const draft = loadScriptDraft(project.id, script?.id);
        return draft && draft.scenes.length > 0 && JSON.stringify(draft.scenes) !== JSON.stringify(script?.artifacts.scenes ?? []);
      });
      return kept ? 'blocked' : 'saved';
    },
  });

  const selected = flow.scenes.find((scene) => scene.sceneNode && scene.sceneNode.id === selectedNodeId);
  const scope: CastScope = selected ? { kind: 'scene', sceneIndex: selected.index } : { kind: 'film' };
  const onView = async (next: CastView) => {
    if (guard.current && !(await guard.current())) return;
    if (!next) return onClose();
    if (next.kind === 'list') return onSelectAsset(null);
    goTo(next);
    if (next.assetId !== activeAssetId) onSelectAsset(next.assetId);
  };
  if (!view) return null;

  return (
    <div
      className="flex h-[min(640px,calc(100vh-5.5rem))] max-w-[calc(100vw-5rem)] flex-col overflow-hidden rounded-2xl text-text-primary shadow-dialog"
      style={{ width: WIDTH[view.kind] }}
    >
      <CastBody
        project={project}
        flow={flow}
        scope={scope}
        view={view}
        onView={(next) => void onView(next)}
        guard={guard}
        kept={kept}
        actions={actions}
        onUpdateProject={onUpdateProject}
        onHover={onHoverAsset}
        onOpenShot={onSelectNode && ((sceneIndex, planId) => {
          const scene = flow.scenes.find((entry) => entry.index === sceneIndex);
          const shot = scene?.shots.find((entry) => entry.plan?.id === planId)?.shotNode;
          const node = shot ?? scene?.sceneNode;
          if (node) onSelectNode(node.id);
        })}
        draggable
      />
    </div>
  );
}
