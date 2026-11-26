import { apiJson, projectRevision } from './api';
import { FilmProject } from '../types.js';
import type { VoiceJob } from '../../../server/src/domain/voiceContracts';
import { toast } from './toastService.js';

export interface ActionContext {
  project: FilmProject | null;
  onUpdateProject: (updated: FilmProject) => void;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onOpenProjectSettings?: () => void;
  onOpenDaVinciExport?: () => void;
  onOpenTasteMixer?: () => void;
  fitView?: () => void;
  zoomIn?: () => void;
  zoomOut?: () => void;
}

export interface StudioAction {
  id: string;
  title: string;
  description: string;
  category: 'canvas' | 'nodes' | 'timeline' | 'project' | 'audio' | 'tools';
  shortcut?: string;
  keywords?: string[];
  parametersSchema?: Record<string, any>;
  execute: (context: ActionContext, params?: any) => Promise<any> | any;
}

class ActionRegistry {
  private actions: Map<string, StudioAction> = new Map();

  register(action: StudioAction) {
    this.actions.set(action.id, action);
  }

  get(id: string): StudioAction | undefined {
    return this.actions.get(id);
  }

  list(): StudioAction[] {
    return Array.from(this.actions.values());
  }

  listByCategory(category: StudioAction['category']): StudioAction[] {
    return this.list().filter((a) => a.category === category);
  }

  async execute(id: string, context: ActionContext, params?: any): Promise<any> {
    const action = this.get(id);
    if (!action) {
      console.warn(`[StudioActionRegistry]: Action "${id}" not found.`);
      toast.error(`Action "${id}" is not registered`);
      return null;
    }
    try {
      return await action.execute(context, params);
    } catch (err: any) {
      console.error(`[StudioActionRegistry]: Error executing action "${id}":`, err);
      toast.error(err.message || `Failed to execute action "${action.title}"`);
      throw err;
    }
  }
}

export const studioActionRegistry = new ActionRegistry();

// =========================================================================
// Core Studio Actions Registration
// =========================================================================

// 1. Project Level Actions
studioActionRegistry.register({
  id: 'project.settings',
  title: 'Project Settings',
  description: 'Edit aspect ratio, duration, typography, and taste profile',
  category: 'project',
  shortcut: 'Cmd+,',
  keywords: ['aspect', 'duration', 'font', 'settings', 'fps'],
  execute: (ctx) => {
    if (ctx.onOpenProjectSettings) {
      ctx.onOpenProjectSettings();
    } else {
      toast.info('Project settings not configured');
    }
  },
});

studioActionRegistry.register({
  id: 'project.davinci_export',
  title: 'Export DaVinci Resolve Bundle',
  description: 'Generate timeline FCPXML and organize raw assets for DaVinci Resolve',
  category: 'project',
  shortcut: 'Cmd+E',
  keywords: ['export', 'fcpxml', 'davinci', 'timeline'],
  execute: (ctx) => {
    if (ctx.onOpenDaVinciExport) ctx.onOpenDaVinciExport();
  },
});

// 2. Canvas & Navigation Actions
studioActionRegistry.register({
  id: 'canvas.zoom_fit',
  title: 'Fit Canvas to Screen',
  description: 'Recenter and fit all DAG nodes in view',
  category: 'canvas',
  shortcut: 'Shift+1',
  keywords: ['zoom', 'fit', 'center', 'recenter'],
  execute: (ctx) => {
    if (ctx.fitView) {
      ctx.fitView();
      toast.info('Canvas view fitted to screen');
    }
  },
});

studioActionRegistry.register({
  id: 'canvas.zoom_in',
  title: 'Zoom In',
  description: 'Zoom closer into canvas nodes',
  category: 'canvas',
  shortcut: 'Cmd+=',
  execute: (ctx) => {
    if (ctx.zoomIn) ctx.zoomIn();
  },
});

studioActionRegistry.register({
  id: 'canvas.zoom_out',
  title: 'Zoom Out',
  description: 'Zoom farther out on canvas',
  category: 'canvas',
  shortcut: 'Cmd+-',
  execute: (ctx) => {
    if (ctx.zoomOut) ctx.zoomOut();
  },
});

// 3. Audio & Voice Actions
studioActionRegistry.register({
  id: 'audio.synthesize_voice',
  title: 'Generate Spoken Voiceover',
  description: 'Open or create a Voice controller and generate speech for the selected Script or Voice node',
  category: 'audio',
  keywords: ['voice', 'speech', 'tts', 'gemini', 'dialogue', 'audio'],
  execute: async (ctx, params?: { nodeId?: string; text?: string }) => {
    if (!ctx.project) return;
    const targetNodeId = params?.nodeId || ctx.selectedNodeId;
    if (!targetNodeId) {
      toast.warning('Select a Script or Voice node first to generate speech');
      return;
    }
    const node = ctx.project.nodes[targetNodeId];
    if (!node) return;

    let voiceNodeId = node.type === 'gen.voice' ? node.id : undefined;
    let activeProject = ctx.project;

    if (!voiceNodeId) {
      if (node.stage === 'script' && !node.artifacts?.scenes?.length && !node.prompt?.trim()) {
        toast.warning('Add screenplay scenes before generating narration');
        return;
      }
      const created = await apiJson<{ node: { id: string }; project: FilmProject }>(
        `/api/projects/${ctx.project.id}/voice-nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(ctx.project.id) || ctx.project.revision || 0,
            ...(node.stage === 'script'
              ? { scriptNodeId: node.id }
              : { manualText: params?.text || node.prompt || '' }),
          }),
        },
      );
      voiceNodeId = created.node.id;
      activeProject = created.project;
      ctx.onUpdateProject(activeProject);
    }

    toast.info('Generating voice take...');
    const started = await apiJson<{ job: VoiceJob }>(
      `/api/projects/${activeProject.id}/voice-nodes/${voiceNodeId}/generations`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          revision: projectRevision(activeProject.id) || activeProject.revision || 0,
          requestId: `vreq_${crypto.randomUUID()}`,
          mode: 'full',
        }),
      },
    );

    for (let i = 0; i < 180; i++) {
      const poll = await apiJson<{ job: VoiceJob; project: FilmProject }>(
        `/api/projects/${activeProject.id}/voice-nodes/${voiceNodeId}/generations/${started.job.id}`,
        { errorToast: false },
      );
      if (poll.job.status === 'complete') {
        ctx.onUpdateProject(poll.project);
        toast.success(`Voice take ready (${poll.job.durationSec?.toFixed(2) ?? ''}s)`);
        return poll;
      }
      if (poll.job.status === 'failed' || poll.job.status === 'conflict' || poll.job.status === 'interrupted') {
        throw new Error(poll.job.error?.message || 'Voice generation failed');
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('Timed out waiting for voice generation.');
  },
});
