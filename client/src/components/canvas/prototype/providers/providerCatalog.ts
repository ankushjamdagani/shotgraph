export const media = ['Text', 'Image', 'Video', 'Voice', 'Sound effects', 'Music'] as const;
export type Media = typeof media[number];
type Capability = 'reference' | 'image-to-video';
export type Operation = {
  id: string;
  label: string;
  surface: string;
  output: Media;
  capability?: Capability;
  existing?: boolean;
  rules?: boolean;
};

export const stages: { label: string; operations: Operation[] }[] = [
  { label: 'Project setup', operations: [
    { id: 'moods', label: 'Suggest moods', surface: 'New project', output: 'Text' },
    { id: 'sharpen', label: 'Develop an idea', surface: 'New project · Idea node', output: 'Text' },
    { id: 'directions', label: 'Explore story directions', surface: 'New project · Canvas', output: 'Text' },
    { id: 'refine', label: 'Refine a direction', surface: 'Direction node', output: 'Text' },
  ] },
  { label: 'Writing', operations: [
    { id: 'hooks', label: 'Generate opening hooks', surface: 'Skill registry', output: 'Text' },
    { id: 'taste', label: 'Analyze creative references', surface: 'Taste Analyzer skill', output: 'Text' },
    { id: 'beats', label: 'Develop a beat script', surface: 'Inspector', output: 'Text' },
    { id: 'story', label: 'Develop story arc', surface: 'Story node', output: 'Text' },
    { id: 'script', label: 'Write screenplay', surface: 'Script node', output: 'Text' },
    { id: 'rewrite', label: 'Revise screenplay', surface: 'Script node', output: 'Text' },
    { id: 'staging', label: 'Plan scene staging', surface: 'Scene node', output: 'Text' },
  ] },
  { label: 'Picture', operations: [
    { id: 'plan', label: 'Plan storyboard panels', surface: 'Storyboard node', output: 'Text' },
    { id: 'frames', label: 'Generate storyboard frames', surface: 'Storyboard · Single frame or batch', output: 'Image' },
    { id: 'reference-frame', label: 'Generate a frame from a reference', surface: 'Storyboard · Reference attached', output: 'Image', capability: 'reference' },
    { id: 'enrich', label: 'Enrich generation prompt', surface: 'Shot · Take', output: 'Text', rules: true },
    { id: 'synthesize', label: 'Write a platform-specific prompt', surface: 'Node prompt synthesis', output: 'Text', rules: true },
    { id: 'previs', label: 'Generate 3D blocking', surface: 'Previs · Three.js layout', output: 'Text' },
    { id: 'motion-code', label: 'Generate motion composition source', surface: 'Motion workspace · Motion take', output: 'Text' },
    { id: 'motion', label: 'Animate a reference frame', surface: 'Shot · Motion workspace · ComfyUI', output: 'Video', capability: 'image-to-video' },
  ] },
  { label: 'Assets', operations: [
    { id: 'identity', label: 'Draft asset identity', surface: 'Asset library', output: 'Text' },
    { id: 'variants', label: 'Propose asset variants', surface: 'Asset library', output: 'Text' },
    { id: 'asset', label: 'Generate asset artwork', surface: 'Asset library · ComfyUI', output: 'Image' },
    { id: 'asset-voice', label: 'Audition character voice', surface: 'Asset library', output: 'Voice' },
  ] },
  { label: 'Audio & edit', operations: [
    { id: 'voice', label: 'Generate dialogue takes', surface: 'Voice node · Line, re-roll or batch', output: 'Voice' },
    { id: 'table-read', label: 'Run a table read', surface: 'Script · Rehearsal', output: 'Voice' },
    { id: 'cues', label: 'Spot sound cues', surface: 'Earshot', output: 'Text', rules: true },
    { id: 'foley', label: 'Generate Foley', surface: 'Sound node · Earshot', output: 'Sound effects' },
    { id: 'score', label: 'Generate a score', surface: 'Sound node · Currently imports music', output: 'Music', existing: false },
    { id: 'edit', label: 'Suggest a montage recipe', surface: 'Video · Composition', output: 'Text', rules: true },
  ] },
];

export type Model = {
  id: string;
  name: string;
  provider: string;
  media: Media[];
  capabilities?: Capability[];
  connected?: boolean;
  proposed?: boolean;
  identifier?: string;
  source?: string;
};

export const models: Model[] = [
  { id: 'gemini-flash', name: 'Gemini Flash', provider: 'Google', media: ['Text'] },
  { id: 'gemini-image', name: 'Gemini Image', provider: 'Google', media: ['Image'], capabilities: ['reference'] },
  { id: 'gemini-speech', name: 'Gemini Speech', provider: 'Google', media: ['Voice'] },
  { id: 'codex', name: 'Codex CLI', provider: 'Local CLI', media: ['Text'] },
  { id: 'claude', name: 'Claude CLI', provider: 'Local CLI', media: ['Text'] },
  { id: 'antigravity', name: 'Antigravity CLI', provider: 'Local CLI', media: ['Text', 'Image'], capabilities: ['reference'] },
  { id: 'ollama', name: 'Ollama', provider: 'Local', media: ['Text'] },
  { id: 'flux', name: 'FLUX workflow', provider: 'ComfyUI', media: ['Image'] },
  { id: 'wan', name: 'Wan workflow', provider: 'ComfyUI', media: ['Video'], capabilities: ['image-to-video'] },
  { id: 'earshot', name: 'Earshot procedural Foley', provider: 'Shotgraph', media: ['Sound effects'] },
  { id: 'eleven-voice', name: 'ElevenLabs Voice', provider: 'ElevenLabs', media: ['Voice'], proposed: true },
  { id: 'eleven-sfx', name: 'ElevenLabs SFX', provider: 'ElevenLabs', media: ['Sound effects'], proposed: true },
  { id: 'eleven-music', name: 'Eleven Music', provider: 'ElevenLabs', media: ['Music'], proposed: true },
  { id: 'runway', name: 'Runway', provider: 'Runway', media: ['Video'], capabilities: ['image-to-video'], connected: false, proposed: true },
];

export type Policy = Record<string, { enabled: boolean; allowed: Media[] }>;

export function newPolicy(): Policy {
  return Object.fromEntries(models.map(model => [model.id, {
    enabled: !model.proposed,
    allowed: [...model.media],
  }]));
}

export function unavailableReason(model: Model, operation: Operation, policy: Policy) {
  if (operation.capability && !model.capabilities?.includes(operation.capability)) return 'Required input unsupported';
  if (model.connected === false) return 'Connection required';
  if (!policy[model.id].enabled) return 'Disabled in settings';
  if (!policy[model.id].allowed.includes(operation.output)) return 'Media type disallowed';
  return '';
}
