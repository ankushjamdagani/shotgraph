import type { ReactNode } from 'react';
import { Button } from '../ui/button';
import { Checkbox, Switch } from '../ui/switch';

export type ConnectionModel = { id: string; name: string; output: 'Text' | 'Image' | 'Video'; detail?: string; available?: boolean };
export type ModelAccess = { enabled: boolean; allowed: string[] };

export function ModelConnectionCard({ model, access, isDefault, pending, onAccess, onDefault, children }: {
  model: ConnectionModel;
  access: ModelAccess;
  isDefault: boolean;
  pending: boolean;
  onAccess: (access: ModelAccess) => void;
  onDefault: () => void;
  children?: ReactNode;
}) {
  const allowed = access.allowed.includes(model.output);
  return (
    <li className="min-w-0 rounded-xl border border-subtle bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="min-w-0 break-words text-sm font-semibold">{model.name}</h4>
        <Switch checked={access.enabled} disabled={pending} aria-label={`Enable ${model.name}`}
          onCheckedChange={enabled => onAccess({ ...access, enabled })} />
      </div>
      {model.detail && <p className="mt-1 text-xs text-text-muted">{model.detail}</p>}
      <fieldset className="mt-2 min-w-0">
        <legend className="text-xs font-semibold">Outputs</legend>
        <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-subtle py-1">
          <label className="flex min-h-8 items-center gap-2 text-sm">
            <Checkbox checked={allowed} disabled={pending} aria-label={`Allow ${model.output} for ${model.name}`}
              onCheckedChange={checked => onAccess({ ...access, allowed: checked ? [model.output] : [] })} />
            {model.output}
          </label>
          <Button size="sm" variant="quiet" disabled={pending || (!isDefault && (model.available === false || !access.enabled || !allowed))}
            onClick={onDefault}>{isDefault ? 'Clear default' : 'Set as default'}</Button>
        </div>
      </fieldset>
      {children}
    </li>
  );
}
