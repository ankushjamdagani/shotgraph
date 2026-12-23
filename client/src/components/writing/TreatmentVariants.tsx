import { Check, Plus } from 'lucide-react';
import { lookPreset } from '../../../../server/src/domain/lookPresets';
import type { VersionNode } from '../../types';

export function TreatmentVariants({
  treatments,
  currentId,
  busy = false,
  onPick,
  onCreate,
}: {
  treatments: readonly VersionNode[];
  currentId?: string;
  busy?: boolean;
  onPick: (treatmentId: string) => void;
  onCreate: () => void;
}) {
  return (
    <div role="group" aria-label="Treatment variants" className="flex flex-col gap-1.5">
      <div className="max-h-56 space-y-0.5 overflow-y-auto">
        <button
          type="button"
          disabled={busy}
          onClick={onCreate}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-text-muted transition-colors duration-fast ease-studio hover:bg-row-hover hover:text-text-primary disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
        >
          <Plus size={13} aria-hidden="true" className="shrink-0" />
          <span>New treatment</span>
        </button>
        {treatments.map((item) => {
          const chosen = item.id === currentId;
          const presetName = item.treatment?.lookPresetId
            ? (lookPreset(item.treatment.lookPresetId)?.name ?? item.treatment.lookPresetId)
            : undefined;
          const label =
            presetName ||
            item.treatment?.lookWords?.trim() ||
            item.variantLabel ||
            item.title ||
            'Treatment';
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={chosen}
              aria-label={'Use treatment ' + label}
              disabled={busy}
              onClick={() => {
                if (!chosen) onPick(item.id);
              }}
              className={
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-fast ease-studio focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus ' +
                (chosen
                  ? 'bg-card font-medium text-text-primary'
                  : 'text-text-muted hover:bg-row-hover hover:text-text-primary')
              }
            >
              <span className="flex w-3 shrink-0 items-center justify-center">
                {chosen ? <Check size={12} className="text-text-primary" aria-hidden="true" /> : null}
              </span>
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
