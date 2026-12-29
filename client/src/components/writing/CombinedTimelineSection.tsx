import { useLayoutEffect, useRef, useState } from 'react';
import type { FilmProject } from '../../types';
import type { EditStepHost } from '../timeline/edit/EditStep';
import { usePhone } from '../ui/usePhone';
import { TimelineEditorWorkspace } from '../timeline/TimelineEditorWorkspace';

interface CombinedTimelineSectionProps extends EditStepHost {
  project: FilmProject;
  /** Opening the editor saves a cut, so it waits until the step is near: the film stage says when. */
  forceActivate?: boolean;
  onUpdateProject: (updated: FilmProject) => void;
}

/** The Edit step. It fills the page, so the preview and the whole timeline are in view together. */
export function CombinedTimelineSection({ project, forceActivate = false, onUpdateProject, ...host }: CombinedTimelineSectionProps) {
  const cutId = project.activeWorkingCutId;
  const [activated, setActivated] = useState(() => forceActivate || Boolean(cutId && project.timelines?.[cutId]?.filmSources));
  const phone = usePhone();
  const [height, setHeight] = useState<number>();
  const place = useRef<HTMLDivElement>(null);
  if (forceActivate && !activated) setActivated(true);

  useLayoutEffect(() => {
    const page = place.current?.closest('main');
    if (!page) return;
    const observer = new ResizeObserver(() => setHeight(page.clientHeight));
    observer.observe(page);
    setHeight(page.clientHeight);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={place} data-art-exclusion className={phone ? undefined : 'min-h-[620px]'} style={phone ? undefined : { height: height ?? '100dvh' }}>
      {activated && (
        <TimelineEditorWorkspace
          key={cutId ?? 'empty'}
          edit={host}
          project={project}
          node={cutId ? project.nodes[cutId] : undefined}
          onUpdateProject={onUpdateProject}
          onSelectNode={() => {}}
        />
      )}
    </div>
  );
}
