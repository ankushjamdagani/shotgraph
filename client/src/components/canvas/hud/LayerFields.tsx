import { resolveSelectedVoiceTake } from '../../../../../server/src/domain/voiceContracts';
import type { FilmProject, ShotLayer } from '../../../types';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

export function LayerFields({ project, layers, duration, onChange }: {
  project: FilmProject;
  layers: ShotLayer[];
  duration: number;
  onChange: (layers: ShotLayer[]) => void;
}) {
  const sources = Object.values(project.nodes).flatMap((node) => {
    const options: { id: string; nodeId: string; kind: ShotLayer['kind']; title: string }[] = [];
    if (node.type === 'gen.voice') {
      const take = resolveSelectedVoiceTake(project.nodes, node.id);
      if (take?.artifacts.audioUrl) {
        options.push({ id: 'sound:' + take.id, nodeId: take.id, kind: 'sound', title: take.title + ' (voice)' });
      }
    } else if (node.stage !== 'script' && node.artifacts.audioUrl) {
      options.push({ id: 'sound:' + node.id, nodeId: node.id, kind: 'sound', title: node.title + ' (sound)' });
    }
    if (node.artifacts.alphaOverlayUrl || (node.stage === 'vfx' && node.artifacts.mediaUrl)) {
      options.push({ id: 'overlay:' + node.id, nodeId: node.id, kind: 'overlay', title: node.title + ' (overlay)' });
    }
    return options;
  });
  const edit = (id: string, patch: Partial<ShotLayer>) =>
    onChange(layers.map((layer) => layer.id === id ? { ...layer, ...patch } : layer));
  return <div className="space-y-2">
    {Boolean(sources.length) && <Select value="" onValueChange={(value) => {
      const source = sources.find((item) => item.id === value);
      if (!source) return;
      onChange([...layers, { id: crypto.randomUUID(), nodeId: source.nodeId, kind: source.kind, offsetSec: 0, durationSec: Math.min(1, duration) }]);
    }}>
      <SelectTrigger aria-label="Add sound or overlay" className="w-full"><SelectValue placeholder="Add sound or overlay" /></SelectTrigger>
      <SelectContent>{sources.map((item) => <SelectItem key={item.id} value={item.id}>{item.title}</SelectItem>)}</SelectContent>
    </Select>}
    {layers.map((layer) => <div key={layer.id} className="space-y-2 border-t border-subtle pt-2 text-xs">
      <p>{project.nodes[layer.nodeId]?.title} ({layer.kind})</p>
      <div className="grid grid-cols-2 gap-2">
        <label>Offset (s)<Input type="number" min="0" step="0.01" value={layer.offsetSec}
          onChange={(event) => edit(layer.id, { offsetSec: Number(event.target.value) })} /></label>
        <label>Length (s)<Input type="number" min="0.01" step="0.01" value={layer.durationSec}
          onChange={(event) => edit(layer.id, { durationSec: Number(event.target.value) })} /></label>
      </div>
      <Button variant="quiet" onClick={() => onChange(layers.filter((item) => item.id !== layer.id))}>Remove layer</Button>
    </div>)}
  </div>;
}
