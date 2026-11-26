import { describe, expect, it } from 'vitest';
import { recoverLegacyScriptText, SCRIPT_TEXT_FORMAT, scriptVisualAction } from '../../src/domain/scriptText.js';

const beats = [
  { spokenVoiceover: 'Ten years as friends.', visualDescription: 'A candle glows.' },
  { spokenVoiceover: 'Happy birthday.', visualDescription: 'A handwritten wish.' },
];
const spoken = 'Ten years as friends. Happy birthday.';
const legacy = () => ({ stage: 'script', prompt: '', artifacts: { textContent: spoken, scriptBeats: structuredClone(beats), metadata: {} as Record<string, any> } });

describe('legacy script text recovery', () => {
  it('recovers independently identifiable dialogue without dropping beats or original text', () => {
    const node = legacy();
    recoverLegacyScriptText(node);
    expect(node.prompt).toBe(spoken);
    expect(node.artifacts.textContent).toBe('A candle glows.\n\nA handwritten wish.');
    expect(node.artifacts.scriptBeats).toEqual(beats);
    expect(node.artifacts.metadata.legacyGeneratedScriptText).toBe(spoken);
    const recovered = structuredClone(node);
    recoverLegacyScriptText(node);
    expect(node).toEqual(recovered);
  });
  it.each(['existing dialogue', 'ambiguous text', 'canonical empty dialogue', 'other stage'])('preserves %s', kind => {
    const node = legacy();
    if (kind === 'existing dialogue') node.prompt = 'Manually edited dialogue';
    if (kind === 'ambiguous text') node.artifacts.textContent = 'A visual direction not matching the saved spoken beats';
    if (kind === 'canonical empty dialogue') node.artifacts.metadata.scriptTextFormat = SCRIPT_TEXT_FORMAT;
    if (kind === 'other stage') node.stage = 'story';
    const original = structuredClone(node);
    recoverLegacyScriptText(node);
    expect(node).toEqual(original);
  });
  it('handles absent or malformed visual descriptions without losing valid beats', () => {
    expect(scriptVisualAction([null, {}, { visualDescription: 'A candle.' }, { visualDescription: 42 }])).toBe('A candle.');
    expect(scriptVisualAction(undefined)).toBe('');
  });
});

it('normalizes legacy data on load without rewriting the source until an explicit save', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { ProjectService } = await import('../../src/services/projectService.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'script-recovery-'));
  try {
    const project = await ProjectService.initProject(root, 'Birthday', { initGit: false });
    const node = project.nodes.node_scene_01_v1;
    node.prompt = '';
    node.artifacts = { textContent: spoken, scriptBeats: beats } as any;
    const file = path.join(root, '.studio', 'project.json');
    const raw = JSON.stringify(project);
    await fs.writeFile(file, raw);
    const loaded = await ProjectService.loadProject(root, { trackOpened: false });
    expect(loaded.nodes[node.id].prompt).toBe(spoken);
    expect(await fs.readFile(file, 'utf8')).toBe(raw);
    await ProjectService.saveProject(loaded);
    const reopened = await ProjectService.loadProject(root, { trackOpened: false });
    expect(reopened.nodes[node.id].prompt).toBe(spoken);
    expect((reopened.nodes[node.id].artifacts as any).scriptBeats).toEqual(beats);
    expect(reopened.nodes[node.id].artifacts.metadata?.legacyGeneratedScriptText).toBe(spoken);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
