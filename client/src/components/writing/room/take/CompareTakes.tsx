import { useEffect, useState } from 'react';
import { useSoleSound } from '../../../../services/soleSound';
import { Button } from '../../../ui/button';
import { CompareView } from '../layout/CompareView';

export interface CompareChoice { id: string; name: string; src: string; video: boolean }
const fill = 'absolute inset-0 size-full object-contain';

/** Two takes in step with one another, or a take beside its frame or its camera. Only one of them sounds. */
export function CompareTakes({ name, src, choices, video, onVideo, onHeard, onStop }: {
  name: string; src: string; choices: CompareChoice[];
  /** The take's own player, which the controls under the picture drive. */
  video: HTMLVideoElement | null; onVideo: (video: HTMLVideoElement | null) => void;
  /** The player whose sound the controls turn on and off. */
  onHeard: (video: HTMLVideoElement | null) => void;
  onStop: () => void;
}) {
  const [against, setAgainst] = useState('');
  const beside = choices.find(({ id }) => id === against) ?? choices[0];
  const [other, setOther] = useState<HTMLVideoElement | null>(null);
  const [hearOther, setHearOther] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Playing the camera's clip has nothing to hear.
  const canHearOther = Boolean(other) && beside?.id !== 'camera';
  useEffect(() => setHearOther(false), [beside?.id]);
  useSoleSound(playing, () => video?.pause());

  useEffect(() => {
    if (!video) return;
    const seek = () => { if (other && Number.isFinite(other.duration)) other.currentTime = Math.min(video.currentTime, other.duration); };
    const play = () => { setPlaying(true); seek(); void other?.play().catch(() => {}); };
    const pause = () => { setPlaying(false); other?.pause(); };
    // A decoder that falls behind is set right, but not for every tick.
    const follow = () => {
      // It had come to its end, and the other went back to before that.
      if (other && !video.paused && other.paused && video.currentTime < other.duration) { seek(); void other.play().catch(() => {}); return; }
      if (other && !video.paused && !other.ended && video.currentTime < other.duration && Math.abs(other.currentTime - video.currentTime) > 0.15) seek(); };
    const events = [['play', play], ['pause', pause], ['ended', pause], ['seeked', seek], ['timeupdate', follow]] as const;
    for (const [event, run] of events) video.addEventListener(event, run);
    if (!video.paused) play(); else seek();
    other?.addEventListener('loadedmetadata', seek);
    return () => {
      for (const [event, run] of events) video.removeEventListener(event, run);
      other?.removeEventListener('loadedmetadata', seek);
    };
  }, [video, other]);

  useEffect(() => {
    if (!video) return;
    onHeard(hearOther && other ? other : video);
    if (!hearOther || !other) return;
    const silent = video.muted;
    other.muted = silent;
    video.muted = true;
    // The buttons of a full screen turn the sound of the first one on by themselves.
    const back = () => { if (!video.muted) setHearOther(false); };
    video.addEventListener('volumechange', back);
    return () => {
      video.removeEventListener('volumechange', back);
      video.muted = other.muted && video.muted;
      other.muted = true;
    };
  }, [hearOther, video, other, onHeard]);

  if (!beside) return null;
  return (
    <div data-sound-part className="contents">
      <CompareView leftName={name} choices={choices.map((choice) => [choice.id, choice.name] as const)} value={beside.id} onChange={setAgainst} onStop={onStop}
        left={<video ref={onVideo} src={src} playsInline aria-label={name} className={fill} />}
        right={beside.video ? <video key={beside.id} ref={setOther} src={beside.src} muted playsInline aria-label={`Beside it: ${beside.name}`} className={fill} /> : <img src={beside.src} alt={beside.name} className={fill} />}
        note={beside.video ? `Both play together.${canHearOther ? ` You hear ${hearOther ? beside.name : name}.` : ''}` : undefined}
        extra={canHearOther && <Button size="sm" variant="ghost" aria-pressed={hearOther} onClick={() => setHearOther(!hearOther)}>Hear {hearOther ? name : beside.name}</Button>} />
    </div>
  );
}
