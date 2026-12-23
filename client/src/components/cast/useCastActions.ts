import { useMemo, useRef, useState } from 'react';
import { createCastActions, type CastActions, type CastDeps } from './castApi';

/** Every cast write of one workspace. `busy` while any of them is running. */
export function useCastActions(deps: CastDeps): CastActions & { busy: boolean } {
  const latest = useRef(deps);
  latest.current = deps;
  const [running, setRunning] = useState(0);

  const actions = useMemo(() => {
    const queue = createCastActions({
      getProject: () => latest.current.getProject(),
      onUpdate: (project) => latest.current.onUpdate(project),
      flush: () => latest.current.flush(),
      scriptDraftState: () => latest.current.scriptDraftState(),
    });
    const counted = Object.entries(queue).map(([name, action]) => [
      name,
      async (...args: unknown[]) => {
        setRunning((count) => count + 1);
        try {
          return await (action as (...values: unknown[]) => Promise<unknown>)(...args);
        } finally {
          setRunning((count) => count - 1);
        }
      },
    ]);
    return Object.fromEntries(counted) as unknown as CastActions;
  }, []);

  return useMemo(() => ({ ...actions, busy: running > 0 }), [actions, running]);
}
