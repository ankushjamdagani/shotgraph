import { ChevronDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiJson } from '../../../services/api';
import { AiModelMenu } from '../../ai/AiActionButton';
import { parseVideoWorkflowId } from '../../ai/useAiAction';
import { Button } from '../../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import type { StageActions } from '../useStageActions';

const duration = (sec: number) => (sec < 90 ? `${Math.max(1, Math.round(sec))} seconds` : `${Math.round(sec / 60)} minutes`);

/** Says what making the scene's takes involves. Only the button inside starts it. */
export function MakeTakes({ scene, primary, actions }: { scene: SceneFlowEntry; primary: boolean; actions: StageActions }) {
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [preview, setPreview] = useState<{ planIds: string[]; secondsEach?: number }>();
  const { project, videos } = actions;
  const { model } = videos;
  const workflow = parseVideoWorkflowId(model?.id);
  const sceneId = scene.sceneNode?.id;

  useEffect(() => {
    if (!open || !sceneId) return;
    const controller = new AbortController();
    setPreview(undefined);
    apiJson<{ planIds: string[]; secondsEach?: number }>(
      `/api/projects/${project.id}/nodes/${sceneId}/take-batch${workflow ? `?modelId=${encodeURIComponent(workflow)}` : ''}`,
      { signal: controller.signal, errorToast: false },
    ).then(setPreview, () => {
      if (!controller.signal.aborted) setPreview({ planIds: [] });
    });
    return () => controller.abort();
  }, [open, project.id, project.revision, sceneId, workflow]);

  const count = preview?.planIds.length ?? 0;
  const facts = [
    ['Shots', preview ? String(count) : '…'],
    ['Cost', model?.cost ?? (model?.location === 'local' ? 'No charge, it runs on your own server' : 'Not known')],
    ['Time', preview?.secondsEach && count ? `About ${duration(preview.secondsEach * count)}` : 'Not known until a first take is made'],
  ];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" className="mr-1" variant={primary ? 'primary' : 'secondary'} loading={actions.busy.has(scene.index)}
          aria-label={`Make takes for scene ${scene.index + 1}`}>
          Make takes
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-3 p-4 text-sm" aria-label={`Takes for scene ${scene.index + 1}`}>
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
            void actions.makeTakes(scene, preview!.planIds);
          }}
        >
          Make {count === 1 ? '1 take' : `${count} takes`}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
