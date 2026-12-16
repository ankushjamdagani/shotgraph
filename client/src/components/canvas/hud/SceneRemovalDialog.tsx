import React from 'react';
import { Button } from '../../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';

/** A removed Script scene whose Scene node already has work under it (server 409 `needsDecision`). */
export interface SceneRemovalCandidate {
  scriptSceneId: string;
  sceneNodeId: string;
  title: string;
  /** Totals across every Scene variant bound to the script scene. */
  shotCount: number;
  hasPrevis: boolean;
  variantCount?: number;
  /** Why "delete" is not possible (e.g. a take with saved media); only "keep" is offered. */
  deleteBlocker?: string;
}

export type SceneRemovalDecision = 'delete' | 'keep';

/** Scene variants share one script scene: ask once per script scene. */
export function uniqueRemovalCandidates(candidates: SceneRemovalCandidate[]): SceneRemovalCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.scriptSceneId)) return false;
    seen.add(candidate.scriptSceneId);
    return true;
  });
}

export function describeRemovalCandidate(candidate: SceneRemovalCandidate): string {
  const parts = [`${candidate.shotCount} ${candidate.shotCount === 1 ? 'shot' : 'shots'}`];
  if (candidate.hasPrevis) parts.push('previs');
  if ((candidate.variantCount ?? 1) > 1) parts.push(`${candidate.variantCount} variants`);
  return `${candidate.title} — ${parts.join(', ')}`;
}

/** The `removedScenes` PATCH field, or undefined until every candidate has a decision. */
export function removedScenesBody(
  candidates: SceneRemovalCandidate[],
  decisions: Record<string, SceneRemovalDecision | undefined>,
): Record<string, SceneRemovalDecision> | undefined {
  const body: Record<string, SceneRemovalDecision> = {};
  for (const candidate of uniqueRemovalCandidates(candidates)) {
    const decision = decisions[candidate.scriptSceneId];
    if (!decision) return undefined;
    body[candidate.scriptSceneId] = decision;
  }
  return body;
}

export function SceneRemovalDialog({
  candidates,
  busy,
  onCancel,
  onConfirm,
}: {
  candidates: SceneRemovalCandidate[] | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (removedScenes: Record<string, SceneRemovalDecision>) => void;
}) {
  const [decisions, setDecisions] = React.useState<Record<string, SceneRemovalDecision | undefined>>({});
  React.useEffect(() => setDecisions({}), [candidates]);
  const unique = candidates ? uniqueRemovalCandidates(candidates) : [];
  const body = candidates ? removedScenesBody(candidates, decisions) : undefined;

  return (
    <Dialog
      open={Boolean(candidates)}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent>
        <DialogTitle>Remove scenes with work</DialogTitle>
        <DialogDescription>
          These scenes already have work. Choose what happens to each Scene node before the Script is saved.
        </DialogDescription>
        <div className="space-y-3 py-2">
          {unique.map((candidate) => {
            const chosen = decisions[candidate.scriptSceneId];
            return (
              <div key={candidate.scriptSceneId} className="space-y-2 rounded-lg border border-subtle bg-card p-3">
                <div className="text-xs font-medium text-text-primary">{describeRemovalCandidate(candidate)}</div>
                {candidate.deleteBlocker && <p className="text-[11px] text-text-muted">{candidate.deleteBlocker}</p>}
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={chosen === 'delete' ? 'primary' : 'secondary'}
                    aria-pressed={chosen === 'delete'}
                    disabled={busy || Boolean(candidate.deleteBlocker)}
                    onClick={() => setDecisions((prev) => ({ ...prev, [candidate.scriptSceneId]: 'delete' }))}
                  >
                    Delete scene and its shots
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={chosen === 'keep' ? 'primary' : 'secondary'}
                    aria-pressed={chosen === 'keep'}
                    disabled={busy}
                    onClick={() => setDecisions((prev) => ({ ...prev, [candidate.scriptSceneId]: 'keep' }))}
                  >
                    Keep as orphan
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy || !body}
              onClick={() => body && onConfirm(body)}
            >
              {busy ? 'Saving…' : 'Save script'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
