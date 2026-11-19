import { useState } from 'react';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';

export function OverlayRenderPanel({ node, project, onUpdateProject }: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
}) {
  const [composition, setComposition] = useState('');
  const [rendering, setRendering] = useState(false);
  const [message, setMessage] = useState('');
  const render = async () => {
    setRendering(true);
    setMessage('');
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/render-overlay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ composition }),
      });
      const result = await response.json();
      if (response.ok && result.project) {
        onUpdateProject(result.project);
        setMessage('Render saved as a variant. Add it as an overlay on a shot or the working cut.');
      }
    } finally {
      setRendering(false);
    }
  };
  return <section className="space-y-2 border-t border-subtle p-4 text-text-primary">
    <h3 className="text-sm font-medium">Render composition</h3>
    <label className="block text-xs">Folder inside compositions
      <Input value={composition} onChange={(event) => setComposition(event.target.value)} placeholder="opening-title" />
    </label>
    <Button variant="quiet" disabled={rendering || !composition.trim()} onClick={() => void render().catch(() => {})}>
      {rendering ? 'Rendering…' : 'Render with HyperFrames'}
    </Button>
    {message && <p role="status" className="text-xs text-text-muted">{message}</p>}
  </section>;
}
