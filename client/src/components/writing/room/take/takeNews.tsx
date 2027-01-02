import { Button } from '../../../ui/button';
import type { NewsItem } from '../layout/News';
import type { ShotFlag } from '../shotFlag';
import { failureMessage } from './takeJobs';
import type { useTakeJobs } from './useTakeJobs';

export function buildTakeNews({
  makes,
  makingHere,
  frameApproved,
  ready,
  canStart,
  flag,
  shown,
  name,
  said,
  hasMedia,
  code,
  hasCodeInfo,
  hasWorkingFrame,
  takeBusy,
  keepingFrame,
  onOpenCamera,
  onOpenFrame,
  onKeep,
  onMakeAgain,
  onMakeSingle,
}: {
  makes: ReturnType<typeof useTakeJobs>;
  makingHere: boolean;
  frameApproved: boolean;
  ready: boolean;
  canStart: boolean;
  flag?: ShotFlag;
  shown?: { generatedAgainst?: unknown; isStale?: boolean };
  name: string;
  said: string;
  hasMedia: boolean;
  code: boolean;
  hasCodeInfo: boolean;
  hasWorkingFrame: boolean;
  takeBusy: boolean;
  keepingFrame: boolean;
  onOpenCamera: () => void;
  onOpenFrame: () => void;
  onKeep: () => Promise<boolean>;
  onMakeAgain: (after: string | undefined, again: () => Promise<string[] | undefined>) => Promise<void>;
  onMakeSingle: () => void;
}): NewsItem[] {
  const news: NewsItem[] = [];
  if (makes.lost.length > 0) {
    news.push({
      id: 'lost',
      alert: true,
      title: 'It is not clear whether the take was started',
      actions: (
        <Button size="sm" variant="secondary" disabled={!frameApproved || makes.busy} onClick={() => void onMakeAgain(makes.lost[0].asked.after, makes.remakeLost)}>
          It is not there, make it
        </Button>
      ),
      children: 'Look at the queue of your video server first. If the take is there, another one costs twice.',
    });
  }
  if (makes.unsaved.length > 0) {
    news.push({
      id: 'unsaved',
      alert: true,
      title: 'The take was not saved',
      actions: <Button size="sm" variant="secondary" onClick={() => void makes.attachAll()}>Try again</Button>,
      children: makes.error || 'The video finished, but saving it failed.',
    });
  }
  if (makes.failures.length > 0) {
    news.push({
      id: 'failed',
      alert: true,
      title: failureMessage(makes.failures),
      actions: (
        <Button size="sm" variant="secondary" disabled={!ready || makes.busy} onClick={() => void onMakeAgain(makes.failures[0].asked.after, makes.retryFailed)}>
          Try again
        </Button>
      ),
      children: 'Your words are safe.',
    });
  } else if (makes.error && !makingHere && !makes.unsaved.length) {
    news.push({
      id: 'error',
      alert: true,
      title: 'Takes can’t be made now',
      children: makes.error,
    });
  }
  if (flag?.kind === 'rehearsal_outdated') {
    news.push({
      id: 'camera',
      title: flag.message,
      actions: <Button size="sm" variant="secondary" onClick={onOpenCamera}>Go to the camera</Button>,
      children: 'Look at the camera again, then approve it.',
    });
  }
  const oldFrame = flag?.kind === 'frame_camera' || flag?.kind === 'frame_plan' ? flag : undefined;
  if (oldFrame) {
    news.push({
      id: 'old-frame',
      title: `The frame still shows the old ${oldFrame.kind === 'frame_camera' ? 'camera' : 'plan'}`,
      actions: (
        <>
          <Button size="sm" onClick={onOpenFrame}>Go to the frame</Button>
          <Button size="sm" variant="secondary" disabled={keepingFrame || takeBusy} onClick={() => void onKeep()}>Keep the frame</Button>
        </>
      ),
      children: hasMedia && shown?.generatedAgainst ? `${name} was made from it. Make the frame again, or keep it.` : 'Make it again, or keep it. Then a take can be made.',
    });
  }
  const oldTake = shown && (flag?.kind === 'take_frame' || flag?.kind === 'take_camera') ? flag : undefined;
  if (oldTake) {
    news.push({
      id: 'old-take',
      title: `${name} still shows the old ${oldTake.kind === 'take_camera' ? 'camera' : 'frame'}`,
      actions: (
        <>
          <Button size="sm" disabled={!canStart} onClick={onMakeSingle}>Make it again</Button>
          <Button size="sm" variant="secondary" disabled={takeBusy || makingHere} onClick={() => void onKeep()}>Keep {said}</Button>
        </>
      ),
      children: oldTake.kind === 'take_camera' ? 'Another camera was approved after it.' : 'Another frame was approved after it.',
    });
  }
  if (!frameApproved && !oldFrame && shown) {
    news.push({
      id: 'no-frame',
      title: 'A take is made from an approved frame',
      actions: <Button size="sm" variant="secondary" onClick={onOpenFrame}>Go to the frame</Button>,
      children: hasWorkingFrame ? 'Approve one to make another take.' : 'Make one to make another take.',
    });
  }
  if (code && hasCodeInfo && hasMedia && shown?.isStale) {
    news.push({ id: 'code-stale', title: 'The code changed after this was drawn', children: 'Open it to draw it again.' });
  }
  return news;
}
