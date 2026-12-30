import type { ReactNode } from 'react';
import { Check, Circle, Loader2 } from 'lucide-react';
import { AiActionButton } from '../../../ai/AiActionButton';
import type { AiActionState } from '../../../ai/useAiAction';
import { setSteps } from '../../../places/placeModel';
import { Button } from '../../../ui/button';
import { RoomLayout } from '../RoomLayout';
import type { CameraStepState } from './cameraState';

export interface WaitingActions {
  /** Sets the camera up in the set. */
  setUp: () => void;
  /** Opens the camera as the plan has it, for somebody who places it by hand. */
  myself: () => void;
  noCamera?: () => void;
  /** Makes the 3D set, and then this shot's camera. */
  makeSet?: () => void;
  /** Sets the camera up as soon as the set that is being made is there. */
  follow?: () => void;
  /** Opens the plan, where the place is chosen. */
  choosePlace: () => void;
  cancel?: () => void;
  toFrame: () => void;
  /** Takes "no camera needed" back. */
  afterAll: () => void;
}

/** A reason from the server may come without its full stop. */
const sentences = (reason: string | undefined, then: string) => reason ? `${reason.trim().replace(/[^.!?]$/, '$&.')} ${then}` : then;

/** Everything the Camera step says while there is no camera to look at. */
export function CameraWaiting({ state, action, busy, picture, next, act, error, sets }: {
  /** What makes a 3D set. */
  sets: AiActionState;
  state: CameraStepState; action?: string; busy: boolean; picture: ReactNode; next?: ReactNode; act: WaitingActions; error?: string;
}) {
  const place = 'place' in state ? state.place.name ?? 'this place' : '';
  const setUp = <Button key="set" disabled={busy} onClick={act.setUp}>{busy ? 'Setting up…' : 'Set up the camera'}</Button>;
  const again = <Button key="again" disabled={busy} onClick={act.setUp}>Try again</Button>;
  const make = act.makeSet && <AiActionButton key="make" action={sets} variant="primary" busy={busy} busyLabel="Starting…" onClick={act.makeSet}
    label={state.kind === 'set-failed' ? 'Try again' : `Make the 3D set of ${place}`} />;
  const follow = state.kind === 'making-set' && !state.follows && act.follow
    && <Button key="follow" disabled={busy} onClick={act.follow}>Then set up this camera</Button>;
  const cancel = act.cancel && <Button key="cancel" variant="secondary" onClick={act.cancel}>Cancel</Button>;
  const [title, words, buttons, working]: [string, string | undefined, ReactNode, boolean?] =
    state.kind === 'no-camera-needed' ? ['No camera for this shot', 'The frame is made from the plan.', <Button key="after" variant="secondary" disabled={busy} onClick={act.afterAll}>Set one up after all</Button>]
      : state.kind === 'no-set' ? (state.again
        ? [`The 3D set of ${place} has to be made again`, 'It has no plan, so no camera can be placed in it. The old set stays among its versions.', make]
        : state.place.locationId
        ? [`${place} has no 3D set yet`, 'It is made once, and every shot there uses it. This can take a while, and you can leave.', make]
        : ['This shot has no place yet', 'Choose where it happens in the plan, or set the camera up yourself on a plain floor.', <Button key="place" onClick={act.choosePlace}>Choose a place</Button>])
      : state.kind === 'making-set' ? [`Making the 3D set of ${place}`, undefined, <>{follow}{cancel}</>, true]
      : state.kind === 'set-failed' ? ['The 3D set was not made', sentences(state.error, 'Shots in other places go on.'), make]
      : state.kind === 'setting-up' ? ['Setting up from your plan', undefined, cancel, true]
      : state.kind === 'failed' ? ['The camera was not set up', sentences(state.error, 'The plan is safe.'), again]
      : ['No camera yet', `It is set up in the 3D set of ${place}, from your plan.`, setUp];
  const waits = state.kind === 'no-camera-needed';
  return (
    <RoomLayout
      picture={
        <div className="absolute inset-0 grid place-items-center overflow-hidden bg-canvas">
          <div aria-hidden="true" className="absolute inset-0 opacity-25 [&>*]:size-full [&>*]:object-contain">{picture}</div>
          <div role={working ? 'status' : undefined} className="relative max-w-md space-y-3 rounded-xl bg-app/90 px-8 py-6 text-center max-sm:space-y-2 max-sm:px-4 max-sm:py-3 max-sm:[&_button]:h-11">
            <h2 className="flex items-center justify-center gap-2 text-heading font-semibold text-text-primary">
              {working && state.kind !== 'making-set' && <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />}{title}
            </h2>
            {state.kind === 'making-set' && <ol className="space-y-1.5 text-left text-sm">
              {setSteps(state.words, state.follows).map(({ label, state: at }) => (
                <li key={label} aria-current={at === 'now' ? 'step' : undefined} className={at === 'now' ? 'flex items-center gap-2 text-text-primary' : 'flex items-center gap-2 text-text-muted'}>
                  {at === 'done' ? <Check aria-label="Done" className="size-4 shrink-0" /> : at === 'now' ? <Loader2 aria-hidden className="size-4 shrink-0 animate-spin motion-reduce:animate-none" /> : <Circle aria-hidden className="size-4 shrink-0" />}
                  {label}
                </li>
              ))}
            </ol>}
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
        {working && <p className="text-xs text-text-secondary">{state.kind === 'making-set' ? (state.follows ? 'You can leave. This shot’s camera follows by itself.' : 'You can leave. The set is there when it is done.') : 'You can leave. The camera waits here when it is done.'}</p>}
        {waits ? <Button className="w-full" onClick={act.toFrame}>Go to the frame</Button> : <>
          {!(state.kind === 'no-set' && state.again) && <Button className="w-full" variant="secondary" disabled={busy || state.kind === 'setting-up'} onClick={act.myself}>Set it up myself</Button>}
          {act.noCamera && <Button className="w-full" variant="ghost" disabled={busy} onClick={act.noCamera}>No camera needed</Button>}
        </>}
        {next}
      </>}
    />
  );
}
