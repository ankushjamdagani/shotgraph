import { expect, it } from 'vitest';
import { isGraphConnectionValid } from './graphPorts';
import { editorAdapters, editorSources } from '../../timeline/editorAdapters';
it('allows fresh rendered Motion media ports and menus, while rejecting empty or stale renders', () => {
  const source: any = { id: 'motion', type: 'source.motion', stage: 'motion_take', artifacts: { mediaUrl: 'render.mp4' } };
  const video: any = { id: 'video', type: 'editor.video', stage: 'assembly', artifacts: {} };
  const project: any = { nodes: { motion: source, video }, edges: {} };
  const connection = { source: source.id, target: video.id, sourceHandle: 'out_media', targetHandle: 'in_media' };
  expect(isGraphConnectionValid(project, connection)).toBe(true);
  expect(editorSources(project, editorAdapters.video)).toContain(source);
  source.isStale = true;
  expect(isGraphConnectionValid(project, connection)).toBe(false);
  expect(editorSources(project, editorAdapters.video)).not.toContain(source);
  source.isStale = false; delete source.artifacts.mediaUrl;
  expect(isGraphConnectionValid(project, connection)).toBe(false);
  source.type = 'editor.motion'; source.stage = 'motion'; source.artifacts.mediaUrl = 'master.mp4';
  expect(isGraphConnectionValid(project, connection)).toBe(true);
});
