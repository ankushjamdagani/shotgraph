import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { apiJson } from '../../../services/api';
import { AiModelMenu } from '../../ai/AiActionButton';
import { parseVideoWorkflowId } from '../../ai/useAiAction';
import { Button } from '../../ui/button';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../../ui/popover';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import type { StageActions } from '../useStageActions';

const duration = (sec: number) => (sec < 90 ? `${Math.max(1, Math.round(sec))} seconds` : `${Math.round(sec / 60)} minutes`);

/** Which of a scene's shots a take can be made for, and what `count` takes, or all of them, cost and last. */
export function useTakeCost({ project, sceneId, videos, active, planId, count }: {
  project: StageActions['project'];
  sceneId?: string;
  videos: StageActions['videos'];
  active: boolean;
  planId?: string;
  count?: number;
}) {
  const [preview, setPreview] = useState<{ planIds: string[]; secondsEach?: number }>();
  const { model } = videos;
  const workflow = parseVideoWorkflowId(model?.id);
  useEffect(() => {
    if (!active || !sceneId) return;
    const controller = new AbortController();
    setPreview(undefined);
    apiJson<{ planIds: string[]; secondsEach?: number }>(
      `/api/projects/${project.id}/nodes/${sceneId}/take-batch${workflow ? `?modelId=${encodeURIComponent(workflow)}` : ''}`,
      { signal: controller.signal, errorToast: false },
    ).then(setPreview, () => {
      if (!controller.signal.aborted) setPreview({ planIds: [] });
    });
    return () => controller.abort();
  }, [active, project.id, project.revision, sceneId, workflow]);
  const planIds = preview?.planIds.filter((id) => !planId || id === planId) ?? [];
  const takes = count ?? planIds.length;
  return {
    preview,
    planIds,
    cost: model?.cost ?? (model?.location === 'local' ? 'No charge, it runs on your own server' : 'Cost not known'),
    time: preview?.secondsEach && takes ? `About ${duration(preview.secondsEach * takes)}` : 'Time not known until a first take is made',
  };
}

/** Says what making the scene's takes, or one shot's, involves. Only the button inside starts it. */
export function MakeTakes({ scene, planId, actions, children }: {
  scene: SceneFlowEntry;
  planId?: string;
  actions: StageActions;
  /** A button, or a menu that opens the review from one of its items. */
  children: ReactElement | ((review: () => void) => ReactElement);
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const [choosing, setChoosing] = useState(false);
  const { videos } = actions;
  const { model } = videos;
  const { preview, planIds, cost, time } = useTakeCost({ project: actions.project, sceneId: scene.sceneNode?.id, videos, active: open, planId });
  const count = planIds.length;
  const facts = [
    ['Shots', preview ? String(count) : '…'],
    ['Cost', cost],
    ['Time', time],
  ];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {typeof children === 'function' ? (
        <PopoverAnchor asChild>
          <span ref={anchor} className="inline-flex shrink-0">{children(() => setOpen(true))}</span>
        </PopoverAnchor>
      ) : <PopoverTrigger asChild>{children}</PopoverTrigger>}
      <PopoverContent onCloseAutoFocus={(event) => {
        if (!anchor.current || event.defaultPrevented) return;
        event.preventDefault();
        anchor.current.querySelector('button')?.focus({ preventScroll: true });
      }} align="start" className="w-72 space-y-3 p-4 text-sm" aria-label={`Takes for scene ${scene.index + 1}`}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-text-muted">Model</span>
          <AiModelMenu action={videos} open={choosing} onOpenChange={setChoosing}>
            <Button size="sm" variant="ghost" className="min-w-0">
              <span className="truncate">{model?.label ?? 'Choose a model'}</span>
              <ChevronDown aria-hidden="true" />
            </Button>
          </AiModelMenu>
        </div>
        <dl className="space-y-2">
          {facts.map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-3">
              <dt className="text-text-muted">{name}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
        {preview && count === 0 && (
          <p className="text-xs text-warning">No frame here is ready. Open the shots that need a look first.</p>
        )}
        {videos.unavailableReason && !videos.loading && <p className="text-xs text-warning">{videos.unavailableReason}</p>}
        <Button
          className="w-full"
          disabled={!preview || count === 0}
          onClick={() => {
            setOpen(false);
            void actions.makeTakes(scene, planIds);
          }}
        >
          Make {count === 1 ? '1 take' : `${count} takes`}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
