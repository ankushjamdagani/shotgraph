export interface ShotVideoNoteInput {
  atSec: number;
  text: string;
}

export interface ShotVideoAsked {
  note?: string;
  notes?: ShotVideoNoteInput[];
  leaveOut?: string;
  after?: string;
}

export interface ShotVideoJob {
  id: string;
  nodeId: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed';
  startedAt: number;
  error?: string;
  group?: string;
  saved?: boolean;
  cancellationRequested?: boolean;
  modelId?: string;
  asked?: ShotVideoAsked;
}

export interface TakeJobFailure {
  /** How many were asked for with that press. */
  total: number;
  message: string;
  /** The job it was, once there was one. */
  jobId?: string;
  /** The answer never came, so it may be on its way: Try again could pay twice. */
  unclear?: boolean;
  asked: ShotVideoAsked & { seed?: number; reference?: string };
}

/**
 * Classifies jobs of a shot:
 * - `waiting`: still on its way, or done and being saved
 * - `lost`: `submitting` with an error (may already be in the queue; never offer Try again)
 * - `unsaved`: done, and saving it did not work
 * - `owed`: either `lost` or `unsaved` (blocks making any new takes)
 * - `failed`: failed jobs when nothing is `owed`
 */
export function classifyShotJobs(jobs: readonly ShotVideoJob[], failures: readonly TakeJobFailure[], notSaved: ReadonlySet<string> = new Set()) {
  const waiting: ShotVideoJob[] = [];
  const lost: ShotVideoJob[] = [];
  const unsaved: ShotVideoJob[] = [];
  for (const job of jobs) {
    if (job.status === 'submitting' && job.error) lost.push(job);
    else if (job.status === 'complete' && notSaved.has(job.id)) unsaved.push(job);
    else if (job.status !== 'failed' && !job.saved) waiting.push(job);
  }
  const unclear = failures.filter((failure) => failure.unclear);
  const owed = lost.length > 0 || unclear.length > 0 || unsaved.length > 0;
  return {
    waiting,
    /** Each that may be in the queue, and what it was asked. */
    lost: [...lost.map((job) => ({ jobId: job.id, asked: { ...job.asked } as TakeJobFailure['asked'] })), ...unclear],
    unsaved,
    owed,
    failed: owed ? [] : [...failures],
  };
}

/** Waiting jobs that belong to the current selection (New take when `selectedTakeId` is undefined). */
export function waitingForSelection(waiting: readonly ShotVideoJob[], selectedTakeId?: string): ShotVideoJob[] {
  return selectedTakeId
    ? waiting.filter((job) => job.asked?.after === selectedTakeId)
    : waiting.filter((job) => !job.asked?.after);
}

/** Human-readable error message for one or more failed takes in a batch. */
export function failureMessage(failures: readonly TakeJobFailure[]): string {
  if (!failures.length) return '';
  const { total, message } = failures[0]!;
  if (total > 1) {
    return `${failures.length} of ${total} takes ${failures.length === 1 ? 'was' : 'were'} not made: ${message}`;
  }
  return `The take was not made: ${message}`;
}

/** The newest list of the server, and what was added here after it was asked for. */
export function mergeJobs(known: readonly ShotVideoJob[], list: readonly ShotVideoJob[], knownWhenAsked: ReadonlySet<string>): ShotVideoJob[] {
  const listed = new Set(list.map((job) => job.id));
  return [...list, ...known.filter((job) => !listed.has(job.id) && !knownWhenAsked.has(job.id))];
}
