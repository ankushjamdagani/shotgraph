export type ProjectSaveStatus = 'saved' | 'saving' | 'dirty' | 'invalid' | 'error' | 'conflict';
export interface ProjectDraft {
  dirty(): boolean;
  valid(): boolean;
  save(): Promise<boolean>;
  /** Its save writes only its own change onto the newest project. */
  rebases?: boolean;
  focus?(): void;
}
export interface ProjectSaveSnapshot {
  status: ProjectSaveStatus;
  pending: number;
  dirty: number;
  retryable: boolean;
  error?: string;
  lastSavedAt?: string;
}

/** One persistence boundary per open project, shared by transport and editors. */
export class ProjectSaveState {
  private drafts = new Map<string, ProjectDraft>();
  private listeners = new Set<() => void>();
  private writes = new Set<Promise<unknown>>();
  private failure?: { message: string; conflict: boolean; retry?: () => Promise<void> };
  private saving = false;
  private activeSave?: Promise<boolean>;
  private tail: Promise<unknown> = Promise.resolve();
  private snapshot: ProjectSaveSnapshot = { status: 'saved', pending: 0, dirty: 0, retryable: false };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;

  refresh = () => {
    const dirty = [...this.drafts.values()].filter(draft => draft.dirty());
    const status: ProjectSaveStatus = this.failure?.conflict ? 'conflict'
      : this.failure ? 'error'
      : dirty.some(draft => !draft.valid()) ? 'invalid'
      : this.saving || this.writes.size ? 'saving' : dirty.length ? 'dirty' : 'saved';
    this.snapshot = { ...this.snapshot, status, pending: this.writes.size, dirty: dirty.length, retryable: Boolean(this.failure?.retry), error: this.failure?.message };
    this.listeners.forEach(listener => listener());
  };
  register(key: string, draft?: ProjectDraft) {
    if (draft) this.drafts.set(key, draft); else this.drafts.delete(key);
    this.refresh();
  }
  acknowledge() {
    this.snapshot = { ...this.snapshot, lastSavedAt: new Date().toISOString() };
    this.refresh();
  }
  fail(message: string, conflict = false, retry?: () => Promise<void>) {
    this.failure = { message, conflict, retry };
    this.refresh();
  }
  /** Recovery is explicit; unrelated successful requests must not erase a failure. */
  clearFailure() { this.failure = undefined; this.refresh(); }
  hasUnsavedChanges() { return this.snapshot.status !== 'saved'; }

  /** Whether a newer project can be taken in without an open draft then overwriting it. */
  canRebase() {
    return !this.failure && [...this.drafts.values()].every(draft => draft.rebases || !draft.dirty());
  }

  enqueue<T>(action: () => Promise<T>): Promise<T> {
    const next = this.tail.catch(() => {}).then(action);
    this.tail = next;
    this.writes.add(next);
    this.refresh();
    void next.finally(() => { this.writes.delete(next); this.refresh(); }).catch(() => {});
    return next;
  }
  async waitForWrites() {
    while (this.writes.size) await Promise.allSettled([...this.writes]);
  }
  save(checkpoint: () => Promise<void>): Promise<boolean> {
    if (this.activeSave) return this.activeSave;
    const pending = this.performSave(checkpoint);
    this.activeSave = pending;
    void pending.finally(() => { this.activeSave = undefined; }).catch(() => {});
    return pending;
  }
  private async performSave(checkpoint: () => Promise<void>): Promise<boolean> {
    if (this.failure?.conflict) return false;
    const drafts = [...this.drafts.values()].filter(draft => draft.dirty());
    const invalid = drafts.find(draft => !draft.valid());
    if (invalid) { invalid.focus?.(); this.refresh(); return false; }
    this.saving = true;
    this.refresh();
    try {
      await this.waitForWrites();
      if (this.failure?.conflict) return false;
      const retry = this.failure?.retry;
      // Only revision-guarded PATCH requests have an explicit replay contract.
      if (this.failure && !retry && !drafts.length) return false;
      this.clearFailure();
      if (retry) await retry();
      if (this.failure) return false;
      for (const draft of drafts) {
        if (draft.dirty() && !draft.valid()) { draft.focus?.(); return false; }
        if (draft.dirty() && !await draft.save()) {
          if (!this.failure) this.fail('An editor could not save its changes. Review the editor and try again.');
          return false;
        }
      }
      await this.waitForWrites();
      if (this.failure) return false;
      await checkpoint();
      this.acknowledge();
      return true;
    } catch (error) {
      if (!this.failure) this.fail(error instanceof Error ? error.message : 'The project could not be saved.');
      return false;
    } finally { this.saving = false; this.refresh(); }
  }
}
const projects = new Map<string, ProjectSaveState>();
export function projectSaveState(projectId: string) {
  let state = projects.get(projectId);
  if (!state) { state = new ProjectSaveState(); projects.set(projectId, state); }
  return state;
}
