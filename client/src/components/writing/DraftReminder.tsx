export function DraftReminder({
  source,
  draft,
  onReview,
  onDismiss,
  busy,
}: {
  source: 'Idea' | 'Story';
  draft: 'story' | 'screenplay';
  onReview: () => void;
  onDismiss: () => Promise<void>;
  busy?: boolean;
}) {
  return (
    <details className="mx-auto my-2 w-full max-w-[840px] text-sm text-text-muted">
      <summary className="cursor-pointer py-1 hover:text-text-primary">
        {source} updated · Your {draft} is unchanged
      </summary>
      <div className="mt-2 rounded-xl border border-subtle p-4">
        <p>
          Open a prompt in the writing partner to check this {draft} against the latest{' '}
          {source.toLowerCase()}. You can edit it before sending. Dismissing this reminder keeps
          your {draft} as written.
        </p>
        <div className="mt-3 flex flex-wrap gap-4 text-text-primary">
          <button type="button" className="underline" onClick={onReview}>
            Preview AI review prompt
          </button>
          <button type="button" disabled={busy} onClick={() => void onDismiss()}>
            {busy ? 'Dismissing…' : 'Dismiss reminder'}
          </button>
        </div>
      </div>
    </details>
  );
}
