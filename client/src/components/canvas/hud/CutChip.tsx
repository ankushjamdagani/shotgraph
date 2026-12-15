import { useState } from 'react';
import { Popover } from 'radix-ui';
import type { boardCuts, CutIssue } from '../../../../../server/src/domain/cutContinuity';
import { approvedKeyframes } from '../../../../../server/src/domain/shotBundleReadiness';
import { renderSchematicSvg, shotSpecFromPanel } from '../../../../../server/src/domain/shotSpec';
import type { StoryboardPanel } from '../../../../../server/src/domain/storyboard';
import type { VersionNode } from '../../../types';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';

type Cut = ReturnType<typeof boardCuts>[number];

const arrows = {
  'L->R': '→', 'R->L': '←', up: '↑', down: '↓', to_camera: '⊙ camera', away: '⊗ away',
  toward_camera: '⊙ toward', away_from_camera: '⊗ away', unknown: '?', still: 'still', moving: 'moving',
};

export function cutFrame(shot: Pick<VersionNode, 'keyframes'> | undefined, outgoing: boolean, previs?: string) {
  const approved = approvedKeyframes(shot);
  // A single-keyframe shot's start frame stands in for its end when no previs end frame exists.
  if (outgoing) return approved?.end?.mediaUrl ?? previs ?? approved?.start?.mediaUrl;
  return approved?.start?.mediaUrl ?? previs;
}

export function editBreak(panel: StoryboardPanel, issue: CutIssue, note: string, approvedAt: string) {
  const rest = (panel.continuityBreaks ?? []).filter(entry => entry.kind !== issue.kind);
  if (issue.approved) return rest;
  if (!note.trim()) return panel.continuityBreaks;
  const { kind, fromPanelId, factsFingerprint } = issue;
  return [...rest, { kind, fromPanelId, factsFingerprint, note: note.trim(), approvedAt }];
}

export function CutChip({ cut, panels, shots, projectId, onChange }: {
  cut: Cut;
  panels: [StoryboardPanel, StoryboardPanel];
  shots: [VersionNode | undefined, VersionNode | undefined];
  projectId: string;
  onChange: (entries: StoryboardPanel['continuityBreaks']) => void;
}) {
  const [note, setNote] = useState('');
  const count = cut.issues.filter(issue => !issue.approved).length;
  const label = count ? `⚠ ${count}` : cut.issues.length ? 'Approved break' : '✓';
  return <Popover.Root onOpenChange={() => setNote('')}>
    <Popover.Trigger type="button" aria-label={`Cut ${cut.fromPanelId} to ${cut.toPanelId}: ${label}`}
      className={`shrink-0 self-center rounded border border-subtle px-1.5 py-1 text-xs ${count ? 'text-amber-500' : 'text-text-secondary'}`}>
      {label}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content data-preserve-canvas-draft aria-label="Cut continuity" sideOffset={6} collisionPadding={12}
        className="z-50 max-h-[80vh] w-[min(460px,90vw)] space-y-3 overflow-auto rounded-xl border border-subtle bg-surface p-3 text-xs text-text-primary shadow-xl">
        <div className="grid grid-cols-2 gap-2">
          {cut.facts.map((fact, index) => {
            const panel = panels[index];
            const src = resolveMediaPreviewSrc(projectId, cutFrame(shots[index], index === 0, cut.frames[index]))
              ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSchematicSvg(shotSpecFromPanel(panel), panel.aspectRatio))}`;
            return <figure key={panel.id}>
              <figcaption>{index ? 'In' : 'Out'} · {panel.label || panel.id} · {fact.lead ?? 'Unknown lead'}</figcaption>
              <div className="relative mt-1">
                <img className="aspect-video w-full rounded bg-black object-contain" alt={index ? 'Incoming start' : 'Outgoing end'} src={src} />
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/75 px-1 py-0.5 text-white">
                  <span>Look {arrows[fact.look]}</span><span>Travel {arrows[fact.travel ?? fact.travelState]}</span>
                </div>
              </div>
              <p className="text-text-muted">{fact.source === 'panel' ? 'Panel intent' : 'Measured'}{fact.lookTarget && ` · looking at ${fact.lookTarget}`}</p>
            </figure>;
          })}
        </div>
        {!cut.issues.length && <p>No continuity issues detected.</p>}
        {cut.issues.map(issue => <div key={issue.kind} className="space-y-2">
          <p>{issue.message}</p>
          {issue.approved ? <p>Approved break · {issue.approved.note}</p> :
            <label className="block">Reason for the break
              <input required value={note} onChange={event => setNote(event.target.value)}
                className="mt-1 w-full rounded border border-subtle bg-card p-2" />
            </label>}
          <button type="button" disabled={!issue.approved && !note.trim()}
            className="rounded border border-subtle px-2 py-1 disabled:opacity-50"
            onClick={() => { onChange(editBreak(panels[1], issue, note, new Date().toISOString())); setNote(''); }}>
            {issue.approved ? 'Remove approval' : 'Approve as deliberate'}
          </button>
        </div>)}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
