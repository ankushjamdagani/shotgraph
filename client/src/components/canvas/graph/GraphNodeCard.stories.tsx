import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Play, Plus } from "lucide-react";
import { GraphNodeActions } from "./GraphNodeActions";
import {
  GraphNodeCard,
  graphNodeTypes,
  type GraphNodeKind,
} from "./GraphNodeCard";
import {
  AssetMonitorPreview,
  MotionPreview,
  PromptTextPreview,
  SceneShotsPreview,
  ScriptBeatPreview,
  ShotOpticsPreview,

  StoryCardPreview,
  VideoTakePreview,
} from "./StagePreviews";
import { Button } from "../../ui/button";
import { GraphNodeHud } from "./GraphNodeHud";
import { Input } from "../../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select";

const meta = {
  title: "Graph/Node card",
  component: GraphNodeCard,
  globals: { theme: "dark" },
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    summary: "Wide framing · 3s planned",
  },
  argTypes: {
    kind: { control: "select", options: Object.keys(graphNodeTypes) },
  },
} satisfies Meta<typeof GraphNodeCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Card: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    summary: "Wide framing · 3s planned",
    body: <ShotOpticsPreview lens="35mm Prime" motion="Slow Push-In" />,
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Antigravity CLI · gemini-2.5
      </div>
    ),
  },
  decorators: [
    (Story) => (
      <div className="min-h-56 p-6">
        <Story />
      </div>
    ),
  ],
};

const sampleTitles: Record<GraphNodeKind, string> = {
  idea: "The last delivery",
  story: "Night Courier",
  script: "The Long Way",
  scene: "Station Arrival",
  shot: "Platform wide",
  motionTake: "Reveal source",
  motion: "Product reveal",
  previs: "Camera blocking",
  take: "Rain on platform",
  asset: "Courier jacket",
  mood: "Quiet dread",
  look: "Warm tungsten",
  voice: "Narrator — Opening Beat",
  voiceTake: "Take 1 · Kore",
  sound: "Platform hum",
  effect: "Departure board",
  vfx: "Departure board FX",
  workingCut: "The Long Way Cut",
  export: "Master Deliverables",
};

const samplePreviews: Record<
  GraphNodeKind,
  { body?: React.ReactNode; footer?: React.ReactNode }
> = {
  idea: {
    body: (
      <PromptTextPreview
        text="A lone courier discovers a hidden signal in the city's pneumatic delivery network."
        label="Core Premise"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Antigravity CLI · gemini-2.5
      </div>
    ),
  },
  story: {
    body: (
      <StoryCardPreview
        synopsis="A night courier finds a missing passenger's parcel and follows its trail through the transit hubs of New Kowloon."
        payoff="She delivers the parcel to the passenger's daughter at the first morning train."
        cast={["Mei", "Lina"]}
        structure="Three-Act"
        pacing="Slow Burn"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Antigravity CLI · gemini-2.5
      </div>
    ),
  },
  script: {
    body: (
      <ScriptBeatPreview
        text="Wait for the green flare before you cross the rail line."
        hasAudio={true}
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Claude CLI · opus-4
      </div>
    ),
  },
  scene: {
    body: (
      <SceneShotsPreview
        shots={[
          {
            id: "shot_1",
            title: "Platform wide",
            duration: 3.5,
            covered: true,
            outdated: false,
          },
          {
            id: "shot_2",
            title: "Courier footsteps",
            duration: 2.0,
            covered: false,
            outdated: false,
          },
        ]}
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Antigravity CLI · gemini-2.5
      </div>
    ),
  },
  shot: {
    body: (
      <ShotOpticsPreview lens="50mm Anamorphic" motion="Dolly Track Right" />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Wan 2.1 · 1080p 24fps
      </div>
    ),
  },
  previs: {
    body: (
      <PromptTextPreview
        text="3D blocking wireframe: camera cranes down from platform canopy to track level."
        label="Blocking Plan"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Three.js Simulator
      </div>
    ),
  },
  motionTake: {
    body: (
      <MotionPreview
        isComposition={false}
        runtime="Remotion"
        durationSec={4.2}
        prompt="Dynamic typographic lower third with audio reactivity"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Remotion v4 · 60fps
      </div>
    ),
  },
  motion: {
    body: (
      <MotionPreview
        isComposition={true}
        prompt="Multi-layer kinetic title sequence with camera displacement"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Web Codecs Compositor
      </div>
    ),
  },
  take: {
    body: (
      <VideoTakePreview
        durationSec={3.5}
        prompt="Rain reflects overhead neon on wet subway tiles"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        ComfyUI · KSampler Take #02
      </div>
    ),
  },
  asset: {
    body: <AssetMonitorPreview title="Courier jacket" fps={24} />,
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Style Anchor · Master Reference
      </div>
    ),
  },
  mood: {
    body: (
      <PromptTextPreview
        text="Low-frequency synthesizer hum layered beneath persistent rainfall."
        label="Acoustic Palette"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">Direction DNA</div>
    ),
  },
  look: {
    body: (
      <PromptTextPreview
        text="Kodak 5219 tungsten balance, muted emerald shadow tones, soft bloom highlights."
        label="Color Grading"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">Direction DNA</div>
    ),
  },
  voice: {
    body: (
      <PromptTextPreview
        text="Every frame remembers what the city tried to forget."
        label="Voice Performance"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">Gemini · Kore</div>
    ),
  },
  voiceTake: {
    body: (
      <PromptTextPreview
        text="Take 1 · 3.4s WAV"
        label="Voice Take"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">Immutable Audio</div>
    ),
  },
  sound: {
    body: (
      <PromptTextPreview
        text="Field recording of distant maglev braking mixed with muffled station announcement."
        label="Audio Stem"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        24-bit 48kHz WAV
      </div>
    ),
  },
  effect: {
    body: (
      <PromptTextPreview
        text="CRT raster scanline displacement with chromatic aberration at screen edges."
        label="Shader Pass"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        GLSL Post-Processing
      </div>
    ),
  },
  vfx: {
    body: (
      <PromptTextPreview
        text="Volumetric atmospheric haze with particle condensation on camera lens element."
        label="VFX Pass"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        ComfyUI Depth Haze
      </div>
    ),
  },
  workingCut: {
    body: (
      <PromptTextPreview
        text="Current sequence assembly: 6 scenes, 14 shots, total runtime 48.5s."
        label="Timeline Assembly"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Master Sequence · Active Cut
      </div>
    ),
  },
  export: {
    body: (
      <PromptTextPreview
        text="Multi-destination deliverable bundle: ProRes 422 HQ, YouTube MP4, 9:16 vertical crop, DaVinci Resolve FCPXML."
        label="Delivery Package"
      />
    ),
    footer: (
      <div className="text-[10px] font-mono text-text-muted">
        Master Conformed · 4 Packages
      </div>
    ),
  },
};

export const NodeTypes: Story = {
  render: () => (
    <div className="flex flex-wrap items-start gap-5 p-6">
      {(Object.keys(graphNodeTypes) as GraphNodeKind[]).map((kind) => (
        <GraphNodeCard
          key={kind}
          kind={kind}
          title={sampleTitles[kind]}
          versionLabel="Variant A"
          sceneCode={
            ["scene", "shot", "previs", "take"].includes(kind)
              ? "LW · 01"
              : undefined
          }
          body={samplePreviews[kind]?.body}
          footer={samplePreviews[kind]?.footer}
        />
      ))}
    </div>
  ),
};

export const HoverActions: Story = {
  render: function HoverActions(args) {
    const [selected, setSelected] = useState(false);
    const [editing, setEditing] = useState(false);
    const [sceneOpen, setSceneOpen] = useState(false);
    const [title, setTitle] = useState(args.title);
    const [draftTitle, setDraftTitle] = useState(args.title);
    const [version, setVersion] = useState("Rain on platform");
    const [takes, setTakes] = useState(["Rain on platform", "Flickering sign"]);
    const [shotVersions, setShotVersions] = useState([args.title]);
    const [feedback, setFeedback] = useState("");
    return (
      <div className="min-h-96 min-w-[min(100%,640px)] p-6">
        <div className="relative w-fit">
          <GraphNodeCard
            {...args}
            title={title}
            selected={selected}
            onSelect={() => setSelected(true)}
            onEdit={() => {
              if (!editing) setDraftTitle(title);
              setEditing(true);
            }}
            actions={
              <GraphNodeActions
                versions={shotVersions.map((item) => ({
                  id: item,
                  label: item,
                  status: item === title ? "Viewing" : undefined,
                }))}
                onSelectVersion={setTitle}
                onCreateVariant={() => {
                  const name = args.title + " v" + (shotVersions.length + 1);
                  setShotVersions([...shotVersions, name]);
                  setFeedback(name + " added as an alternate");
                }}
                actions={[
                  {
                    label: "Preview take",
                    icon: Play,
                    run: () => setFeedback("Preview: " + version),
                  },
                  {
                    label: "Add take",
                    icon: Plus,
                    run: () => {
                      const name = "Take " + (takes.length + 1);
                      setTakes([...takes, name]);
                      setFeedback(name + " added");
                    },
                  },
                ]}
              />
            }
          >
            <p>Video take: {version}</p>
            <Select value={version} onValueChange={setVersion}>
              <SelectTrigger aria-label="Scene placement" className="mt-2">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {takes.map((take) => (
                  <SelectItem key={take} value={take}>
                    {take}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </GraphNodeCard>
          {editing && (
            <GraphNodeHud
              title="Edit shot"
              className="relative mt-2 w-72 rounded-dialog border border-control shadow-dialog sm:absolute sm:left-[calc(100%+3rem)] sm:top-0 sm:mt-0"
            >
              <label className="grid gap-1 text-sm">
                Title
                <Input
                  value={draftTitle}
                  onChange={(event) => setDraftTitle(event.target.value)}
                />
              </label>
              <Button
                className="mt-3"
                onClick={() => {
                  setTitle(draftTitle.trim());
                  setEditing(false);
                }}
                disabled={!draftTitle.trim()}
              >
                Save
              </Button>
            </GraphNodeHud>
          )}
        </div>
        <div className="relative mt-20 w-fit">
          <GraphNodeCard
            kind="scene"
            title="Station Arrival"
            sceneCode="LW · 01"
            summary="2 shots"
            selected={selected}
            onSelect={() => setSelected(true)}
            onEdit={() => setSceneOpen(!sceneOpen)}
          >
            <p>Platform wide and Courier turns</p>
          </GraphNodeCard>
          {sceneOpen && (
            <GraphNodeHud
              title="Station Arrival"
              className="relative mt-2 w-72 rounded-dialog border border-control shadow-dialog sm:absolute sm:left-[calc(100%+3rem)] sm:top-0 sm:mt-0"
            >
              <p className="text-xs text-text-muted">Platform wide · 3s</p>
              <p className="mt-1 text-xs text-text-muted">Courier turns · 2s</p>
            </GraphNodeHud>
          )}
        </div>
        <p role="status" className="mt-3 text-xs text-text-muted">
          {feedback}
        </p>
      </div>
    );
  },
};

export const MotionPaper: Story = {
  args: {
    kind: "motion",
    title: "Product reveal",
    summary: "2 Motion Takes · Complete composition",
  },
  globals: { theme: "light" },
};
export const MotionFilmLab: Story = {
  args: {
    kind: "motion",
    title: "Product reveal",
    summary: "2 Motion Takes · Complete composition",
  },
  globals: { theme: "dark" },
};

import type { NodeStatus } from "./nodeStatus";

const STATUS_STORIES: NodeStatus[] = [
  { state: "empty", label: "Empty" },
  {
    state: "draft",
    label: "Draft",
    next: { label: "Generate keyframe", nodeId: "shot_1", tab: "frames" },
  },
  { state: "approved", label: "Approved" },
  {
    state: "stale",
    label: "Stale",
    detail: "Previs camera changed",
    next: { label: "Review Previs", nodeId: "previs_1" },
  },
  {
    state: "running",
    label: "Running",
    detail: "Generating in ComfyUI",
  },
  {
    state: "failed",
    label: "Failed",
    detail: "ComfyUI workflow timed out",
  },
];

export const StatusEmpty: Story = {
  args: {
    kind: "idea",
    title: "The last delivery",
    status: STATUS_STORIES[0],
  },
};

export const StatusDraft: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    status: STATUS_STORIES[1],
    takeCount: 0,
    onOpenInPanel: () => {},
  },
};

export const StatusApproved: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    status: STATUS_STORIES[2],
    takeCount: 2,
  },
};

export const StatusStale: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    status: STATUS_STORIES[3],
    takeCount: 1,
    onOpenInPanel: () => {},
  },
};

export const StatusRunning: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    status: STATUS_STORIES[4],
    takeCount: 1,
  },
};

export const StatusFailed: Story = {
  args: {
    kind: "shot",
    title: "Platform wide",
    sceneCode: "LW · 01",
    status: STATUS_STORIES[5],
    takeCount: 1,
  },
};

export const VariantFamilyStates: Story = {
  render: function VariantFamilyStates() {
    const [activeId, setActiveId] = useState("a");
    const versions = [
      { id: "a", label: "Variant A · Platform wide", status: activeId === "a" ? "Active" : undefined },
      { id: "b", label: "Variant B · Platform low angle", status: activeId === "b" ? "Active" : undefined },
    ];
    return (
      <div className="flex flex-wrap items-start gap-8 p-10 pt-14">
        {/* Variant A */}
        <div className="relative">
          <GraphNodeCard
            kind="shot"
            title="Platform wide"
            sceneCode="LW · 01"
            summary="35mm Prime · Slow Push-In"
            hasVariants={true}
            isActiveVariant={activeId === "a"}
            versionLabel="Variant A"
            versions={versions}
            onSelectVersion={setActiveId}
            onActivateVariant={() => setActiveId("a")}
            body={<ShotOpticsPreview lens="35mm Prime" motion="Slow Push-In" />}
          />
        </div>

        {/* Variant B */}
        <div className="relative">
          <GraphNodeCard
            kind="shot"
            title="Platform low angle"
            sceneCode="LW · 01"
            summary="50mm Anamorphic · Crane Down"
            hasVariants={true}
            isActiveVariant={activeId === "b"}
            versionLabel="Variant B"
            versions={versions}
            onSelectVersion={setActiveId}
            onActivateVariant={() => setActiveId("b")}
            body={
              <ShotOpticsPreview
                lens="50mm Anamorphic"
                motion="Crane Down"
              />
            }
          />
        </div>

        {/* Solitary Node (No variants) */}
        <div className="relative">
          <GraphNodeCard
            kind="scene"
            title="Station Arrival"
            sceneCode="LW · 01"
            summary="Solitary scene (no variants)"
            hasVariants={false}
            body={
              <div className="text-xs text-text-muted">
                Clean header with no variant badge.
              </div>
            }
          />
        </div>
      </div>
    );
  },
};
