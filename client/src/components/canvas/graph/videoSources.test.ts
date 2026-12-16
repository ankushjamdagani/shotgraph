import { expect, it } from 'vitest';
import { editorSources } from '../../timeline/editorAdapters';
it('offers a code take to the timeline once it has a composition source, rendered or not', () => {
  const source: any = { id: 'code', type: 'source.motion', stage: 'footage', shotId: 'shot', artifacts: { metadata: {} } };
  const project: any = { nodes: { code: source }, edges: {} };
  expect(editorSources(project)).not.toContain(source);
  source.artifacts.metadata.motionSourceRoot = 'compositions/motion/code';
  expect(editorSources(project)).toContain(source);
  source.isStale = true;
  expect(editorSources(project)).toContain(source);
  expect(editorSources(project, 'other')).not.toContain(source);
});
