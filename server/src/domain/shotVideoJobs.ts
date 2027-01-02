export interface ShotJobLike {
  id: string;
  nodeId: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed';
  startedAt: number;
  error?: string;
  group?: string;
  /** Its take was saved once, even if somebody deleted it since. */
  saved?: boolean;
}

/**
 * Jobs of one shot that have no take yet, oldest first: those on their way, and those that are done and were never
 * saved, because the page that asked for them was closed. A done one without a group was asked for elsewhere.
 * A lost job (submitting with an error) is left out once a job of a newer group was started for the shot after it;
 * jobs without a group count as a group of their own.
 */
export function filterActiveShotJobs<T extends ShotJobLike>(
  jobs: readonly T[],
  nodeId: string,
  hasTake: (job: T) => boolean,
): T[] {
  const shotJobs = jobs.filter((job) => job.nodeId === nodeId);
  return shotJobs
    .filter((job) => {
      if (job.status === 'failed' || job.saved || hasTake(job)) return false;
      if (job.status === 'complete' && !job.group) return false;
      if (job.status === 'submitting' && job.error) {
        const superseded = shotJobs.some((other) =>
          other.id !== job.id &&
          other.startedAt > job.startedAt &&
          (job.group === undefined || other.group !== job.group),
        );
        if (superseded) return false;
      }
      return true;
    })
    .sort((left, right) => left.startedAt - right.startedAt);
}
