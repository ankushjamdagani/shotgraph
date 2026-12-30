import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '../../../ui/button';
import { RoomLayout } from '../RoomLayout';
import type { CameraStepState } from './cameraState';

export interface WaitingActions {
  /** Sets the camera up in the set. */
  setUp: () => void;
  /** Opens the camera as the plan has it, for somebody who places it by hand. */
  myself: () => void;
  noCamera?: () => void;
  /** Opens the place, where its 3D set is made. */
  makeSet?: () => void;
  cancel?: () => void;
  toFrame: () => void;
  /** Takes "no camera needed" back. */
  afterAll: () => void;
}

/** Everything the Camera step says while there is no camera to look at. */
export function CameraWaiting({ state, action, busy, picture, next, act, error }: {
  state: CameraStepState; action?: string; busy: boolean; picture: ReactNode; next?: ReactNode; act: WaitingActions; error?: string;
}) {
  const place = 'place' in state ? state.place.name ?? 'this place' : '';
  const setUp = <Button key="set" disabled={busy} onClick={act.setUp}>{busy ? 'Setting up…' : 'Set up the camera'}</Button>;
  const again = <Button key="again" disabled={busy} onClick={act.setUp}>Try again</Button>;
  const make = act.makeSet && <Button key="make" disabled={busy} onClick={act.makeSet}>{state.kind === 'set-failed' ? 'Try again' : `Make the 3D set of ${place}`}</Button>;
  const cancel = act.cancel && <Button key="cancel" variant="secondary" onClick={act.cancel}>Cancel</Button>;
  const [title, words, buttons, working]: [string, string | undefined, ReactNode, boolean?] =
    state.kind === 'no-camera-needed' ? ['No camera for this shot', 'The frame is made from the plan.', <Button key="after" variant="secondary" disabled={busy} onClick={act.afterAll}>Set one up after all</Button>]
      : state.kind === 'no-set' ? (state.place.locationId
        ? [`${place} has no 3D set yet`, 'The set is for every shot there, not only this one.', make]
        : ['This shot has no place yet', 'Choose where it happens in the plan, or set the camera up yourself.', null])
      : state.kind === 'making-set' ? [`Making the 3D set of ${place}`, state.words, cancel, true]
      : state.kind === 'set-failed' ? ['The 3D set was not made', state.error, make]
      : state.kind === 'setting-up' ? ['Setting up from your plan', undefined, cancel, true]
      : state.kind === 'failed' ? ['The camera was not set up', [state.error, 'The plan is safe.'].filter(Boolean).join(' '), again]
      : ['No camera yet', `It is set up in the 3D set of ${place}, from your plan.`, setUp];
  const waits = state.kind === 'no-camera-needed';
  return (
    <RoomLayout
      picture={
        <div className="absolute inset-0 grid place-items-center overflow-hidden bg-canvas">
          <div aria-hidden="true" className="absolute inset-0 opacity-25 [&>*]:size-full [&>*]:object-contain">{picture}</div>
          <div role={working ? 'status' : undefined} className="relative max-w-md space-y-3 rounded-xl bg-app/90 px-8 py-6 text-center">
            <h2 className="flex items-center justify-center gap-2 text-heading font-semibold text-text-primary">
              {working && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}{title}
            </h2>
            {words && <p className="text-sm text-text-secondary">{words}</p>}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-center gap-2 empty:hidden">{buttons}</div>
          </div>
        </div>
      }
      fields={<section className="space-y-2">
        <h3 className="text-xs font-semibold text-text-primary">From your plan</h3>
        <p className="text-writing leading-relaxed text-text-secondary">{action?.trim() || 'Nothing is written for this shot yet.'}</p>
      </section>}
      action={<>
        {working && <p className="text-xs text-text-secondary">{state.kind === 'making-set' ? 'You can leave. The set is there when it is done.' : 'You can leave. The camera waits here when it is done.'}</p>}
        {waits ? <Button className="w-full" onClick={act.toFrame}>Go to the frame</Button> : <>
          <Button className="w-full" variant="secondary" disabled={busy || state.kind === 'setting-up'} onClick={act.myself}>Set it up myself</Button>
          {act.noCamera && <Button className="w-full" variant="ghost" disabled={busy} onClick={act.noCamera}>No camera needed</Button>}
        </>}
        {next}
      </>}
    />
  );
}
