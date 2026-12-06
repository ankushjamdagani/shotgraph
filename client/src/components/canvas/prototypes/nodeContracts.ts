/**
 * Prototype-only: the proposed single-owner contract for every node type.
 *
 * Rule: each creative decision has exactly one owning node. Downstream nodes
 * receive it read-only through the hierarchy (Idea → Story → Script → Scene →
 * Storyboard → Previs → Shot → Video Take) and may only narrow it, never redefine it.
 */
import {
  AudioLines,
  BookOpen,
  Box,
  Camera,
  Clapperboard,
  Download,
  FileText,
  Film,
  Image,
  Layers,
  Lightbulb,
  Palette,
  PanelsTopLeft,
  Scissors,
  Sparkles,
  Volume2,
  type LucideIcon,
} from 'lucide-react';

export type NodeTypeId =
  | 'idea' | 'mood' | 'look' | 'asset' | 'story' | 'script' | 'scene'
  | 'storyboard' | 'previs' | 'shot' | 'take' | 'voice' | 'sound'
  | 'motionTake' | 'motion' | 'vfx' | 'video' | 'export';

export type NodeLane = 'direction' | 'narrative' | 'picture' | 'audio' | 'finish';

export interface NodeContract {
  id: NodeTypeId;
  label: string;
  lane: NodeLane;
  icon: LucideIcon;
  /** Upstream node in the primary hierarchy. */
  parent?: NodeTypeId;
  /** What this node alone decides. */
  owns: string[];
  /** Read-only context arriving from ancestors (owner in brackets). */
  inherits: string[];
  /** What it hands downstream. */
  emits: string;
  /** Overlap found in the current build that this contract removes. */
  overlap?: string;
  hasVariants?: boolean;
}

export const laneLabels: Record<NodeLane, string> = {
  direction: 'Global direction',
  narrative: 'Narrative',
  picture: 'Picture',
  audio: 'Audio',
  finish: 'Finishing',
};

export const nodeContracts: NodeContract[] = [
  {
    id: 'mood', label: 'Mood & Tone', lane: 'direction', icon: AudioLines,
    owns: ['Emotional register', 'Pacing temperament', 'Music/tone references'],
    inherits: [],
    emits: 'Tone guide, applied to the whole film',
    overlap: 'Mood ports exist on Story, Script, Scene and Storyboard, yet effectiveDirection() only reads the Idea link. Attach once at the root.',
  },
  {
    id: 'look', label: 'Visual Look', lane: 'direction', icon: Palette,
    owns: ['Palette', 'Film stock / texture', 'Contrast & grade intent'],
    inherits: [],
    emits: 'Look guide, applied to every picture node',
    overlap: 'Shot also sets lighting style and haze, which compete with Look and Scene lighting.',
  },
  {
    id: 'asset', label: 'Asset', lane: 'direction', icon: Image,
    owns: ['Character / prop / location identity', 'Reference variants'],
    inherits: [],
    emits: 'Asset pool, bound at Story / Script / Scene and narrowed below',
  },
  {
    id: 'idea', label: 'Idea', lane: 'narrative', icon: Lightbulb,
    owns: ['Logline', 'Protagonist want & flaw', 'Stakes', 'Dramatic question', 'Ending feel'],
    inherits: ['Mood & Look (root links)'],
    emits: 'Premise',
    overlap: 'Shot brief never receives the logline, protagonist or stakes.',
  },
  {
    id: 'story', label: 'Story', lane: 'narrative', icon: BookOpen, parent: 'idea',
    owns: ['Structure & acts', 'Characters & arcs', 'Payoff'],
    inherits: ['Premise (Idea)', 'Direction'],
    emits: 'Story spine + cast',
  },
  {
    id: 'script', label: 'Script', lane: 'narrative', icon: FileText, parent: 'story',
    owns: ['Scene list & sluglines', 'Action lines', 'Dialogue & delivery'],
    inherits: ['Story spine', 'Cast', 'Direction'],
    emits: 'Screenplay beats',
  },
  {
    id: 'scene', label: 'Scene', lane: 'narrative', icon: Clapperboard, parent: 'script',
    owns: ['Location look', 'Time & weather', 'Lighting setup', 'Spatial layout & 180° axis', 'Entering / exiting continuity', 'Planned duration'],
    inherits: ['Screenplay scene', 'Cast', 'Direction', 'Asset pool'],
    emits: 'Staging context',
    overlap: 'Scene owns 3D previsBlocking objects as well as Previs; blocking text and blocking geometry live on two nodes.',
  },
  {
    id: 'storyboard', label: 'Storyboard', lane: 'picture', icon: PanelsTopLeft, parent: 'scene', hasVariants: true,
    owns: ['Panel breakdown & order', 'Composition: shot size, angle, subject, eyeline', 'Beat → panel mapping', 'Transition & panel timing', 'Key frame image'],
    inherits: ['Screenplay beats (Script)', 'Staging (Scene)', 'Direction', 'Asset pool'],
    emits: 'One panel per shot intent',
    overlap: 'Panel also carries lens and movement, which Previs and Shot re-declare as camera overrides.',
  },
  {
    id: 'previs', label: 'Previs', lane: 'picture', icon: Box, parent: 'storyboard', hasVariants: true,
    owns: ['Camera position & target', 'Lens mm & aperture', 'Move path & speed', 'Actor marks & blocking geometry', 'Exact timing'],
    inherits: ['Panel composition (Storyboard)', 'Spatial layout & axis (Scene)', 'Dialogue timing (Voice)'],
    emits: 'Approved rehearsal (locked camera + blocking + duration)',
  },
  {
    id: 'shot', label: 'Shot', lane: 'picture', icon: Camera, parent: 'previs', hasVariants: true,
    owns: ['Performance beat selection', 'Generation model & workflow', 'Prompt finishing (action wording only)', 'Seed / variation strategy', 'Preferred take'],
    inherits: ['Approved rehearsal (Previs)', 'Panel frame (Storyboard)', 'Staging & continuity (Scene)', 'Dialogue (Script/Voice)', 'Premise & cast (Idea/Story)', 'Direction', 'Asset pool'],
    emits: 'Generation brief',
    overlap: 'shotContextOverrides duplicates lens, movement, lighting and aspect; the brief drops scene environment, continuity and panel composition.',
  },
  {
    id: 'take', label: 'Video Take', lane: 'picture', icon: Film, parent: 'shot',
    owns: ['Rendered media', 'Provenance (model, seed, brief hash)'],
    inherits: ['Generation brief (Shot)'],
    emits: 'Clip for the edit',
  },
  {
    id: 'voice', label: 'Voice', lane: 'audio', icon: AudioLines, parent: 'scene',
    owns: ['Casting per character', 'Line delivery settings', 'Voice takes'],
    inherits: ['Dialogue (Script)', 'Cast (Story)'],
    emits: 'Dialogue stems + timings for Previs',
  },
  {
    id: 'sound', label: 'Sound', lane: 'audio', icon: Volume2, parent: 'scene',
    owns: ['Ambience', 'Foley', 'Music cues'],
    inherits: ['Staging (Scene)', 'Mood'],
    emits: 'Audio stems',
  },
  {
    id: 'motionTake', label: 'Motion Take', lane: 'finish', icon: Clapperboard, parent: 'shot',
    owns: ['Editable motion source (Remotion / Three.js)'],
    inherits: ['Shot framing'],
    emits: 'Motion code + render',
  },
  {
    id: 'motion', label: 'Motion', lane: 'finish', icon: Layers, parent: 'motionTake',
    owns: ['Composition order & trims of motion takes'],
    inherits: ['Motion takes'],
    emits: 'Motion master',
  },
  {
    id: 'vfx', label: 'Effect', lane: 'finish', icon: Sparkles,
    owns: ['Overlay type, blend, in/out'],
    inherits: ['Source media'],
    emits: 'Composited media',
  },
  {
    id: 'video', label: 'Video (edit)', lane: 'finish', icon: Scissors,
    owns: ['Cut order', 'Trims', 'Audio mix lanes', 'Titles'],
    inherits: ['Takes', 'Audio stems', 'Effects'],
    emits: 'Conformed timeline',
  },
  {
    id: 'export', label: 'Export', lane: 'finish', icon: Download, parent: 'video',
    owns: ['Delivery format', 'Handoff package'],
    inherits: ['Conformed timeline / motion master'],
    emits: 'Deliverable',
  },
];

export const contractById = Object.fromEntries(nodeContracts.map((c) => [c.id, c])) as Record<NodeTypeId, NodeContract>;
