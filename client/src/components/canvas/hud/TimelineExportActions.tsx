import { useEffect, useState } from 'react';
import type { MotionJob } from '../../../../../server/src/domain/motionComposition';
import type { FilmProject } from '../../../types';
import { apiJson, projectRevision } from '../../../services/api';
import { useProjectEditor } from '../../../services/projectEditing';
import { mediaUrl } from '../../timeline/productionAssembly';
import { Button } from '../../ui/button';

export function TimelineExportActions({ project, timelineId, onUpdateProject }: {
  project: FilmProject;
  timelineId: string;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [job, setJob] = useState<MotionJob>();
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const editor = useProjectEditor();
  const route = `/api/projects/${project.id}/timelines/${timelineId}`;
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await apiJson<{ job?: MotionJob }>(route + '/status', { errorToast: false });
        if (!active) return;
        setJob(result.job);
        if (result.job?.status === 'running') timer = setTimeout(() => void poll(), 1000);
        else if (result.job?.status === 'complete') {
          const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`);
          if (active) onUpdateProject(fresh);
        }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'Could not read export status.'); }
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [route, job?.id]);
  const run = async (action: 'export' | 'source-export') => {
    setBusy(true); setError(''); setFolder('');
    try {
      if (editor && !await editor.save(async () => {})) return;
      const result = await apiJson<{ job?: MotionJob; folder?: string }>(route + '/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: projectRevision(project.id) || project.revision || 0 }), errorToast: false,
      });
      if (result.job) setJob(result.job);
      if (result.folder) setFolder(result.folder);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Export failed.'); }
    finally { setBusy(false); }
  };
  const running = busy || job?.status === 'running';
  const output = project.nodes[timelineId];
  return <div className="space-y-3 text-sm">
    <div className="flex flex-wrap gap-2">
      <Button disabled={running} onClick={() => void run('export')}>Render MP4</Button>
      <Button disabled={running} variant="secondary" onClick={() => void run('source-export')}>Export source folder</Button>
    </div>
    {job && <div role="status"><p>{job.error || job.message}</p>{job.status === 'running' && <progress aria-label="Export progress" value={job.progress} max={1} className="w-full" />}</div>}
    {error && <p role="alert">{error}</p>}
    {folder && <p role="status" className="break-words">Source folder saved: {folder}</p>}
    {output?.artifacts.mediaUrl && !output.isStale && <Button asChild variant="secondary"><a href={mediaUrl(project.id, output.artifacts.mediaUrl)} download>Download rendered MP4</a></Button>}
  </div>;
}
