import { useLayoutEffect, useRef, useState } from 'react';
import type { FilmProject } from '../../types';
import type { TimelineRequest } from '../canvas/workingCuts';
import type { EditStepHost } from '../timeline/edit/EditStep';
import { TimelineEditorWorkspace } from '../timeline/TimelineEditorWorkspace';

interface CombinedTimelineSectionProps extends EditStepHost {
  project: FilmProject;
  /** Opening the editor saves a cut, so it waits until the step is near. */
  forceActivate?: boolean;
  /** Asks the player to start. */
  request?: TimelineRequest;
  onUpdateProject: (updated: FilmProject) => void;
}

/** The Edit step. It fills the page, so the preview and the whole timeline are in view together. */
export function CombinedTimelineSection({ project, forceActivate = false, request, onUpdateProject, ...host }: CombinedTimelineSectionProps) {
  const cutId = project.activeWorkingCutId;
  const [activated, setActivated] = useState(() => forceActivate || Boolean(cutId && project.timelines?.[cutId]?.filmSources));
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

  useLayoutEffect(() => {
    if (activated || !place.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setActivated(true);
    }, { rootMargin: '320px 0px' });
    observer.observe(place.current);
    return () => observer.disconnect();
  }, [activated]);

  return (
    <div ref={place} data-art-exclusion className="min-h-[620px]" style={{ height: height ?? '100dvh' }}>
      {activated && (
        <TimelineEditorWorkspace
          key={cutId ?? 'empty'}
          edit={host}
          request={request}
          project={project}
          node={cutId ? project.nodes[cutId] : undefined}
          onUpdateProject={onUpdateProject}
          onSelectNode={() => {}}
        />
      )}
    </div>
  );
}
