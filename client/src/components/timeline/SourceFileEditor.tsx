import { Button } from '../ui/button';

export function SourceFileEditor({ value, loading, error, disabled, dirty, onChange, onRetry, onSave }: {
  value: string; loading: boolean; error: string; disabled: boolean; dirty: boolean;
  onChange: (value: string) => void; onRetry: () => void; onSave: () => void;
}) {
  const readOnly = disabled || loading || !!error;
  return <div className="space-y-2">
    {loading && <p role="status">Loading source file…</p>}
    {error && <div className="space-y-2"><p role="alert">{error}</p><Button size="sm" variant="secondary" disabled={disabled} onClick={onRetry}>Retry loading source</Button></div>}
    <textarea aria-label="Source code" aria-busy={loading} value={value} onChange={event => onChange(event.target.value)} disabled={readOnly} className="h-80 w-full rounded border border-border-subtle bg-app p-3 font-mono text-xs" />
    <Button size="sm" variant="secondary" disabled={readOnly || !dirty} onClick={onSave}>Save source</Button>
  </div>;
}
