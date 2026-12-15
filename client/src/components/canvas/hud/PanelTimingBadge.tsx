import { fitDuration, fitMessage, type DialogueFitIssue } from '../../../../../server/src/domain/dialogueFit';

export function PanelTimingBadge({ issue, fps, onFit }: {
  issue?: DialogueFitIssue;
  fps: number;
  onFit: (duration: number) => void;
}) {
  if (!issue) return null;
  const duration = fitDuration(issue.needSec, fps);
  return <div className="flex items-center gap-2 text-xs text-amber-600">
    {fitMessage(issue)}
    <button type="button" className="underline" disabled={duration > 300}
      onClick={() => onFit(duration)}>Fit</button>
  </div>;
}
