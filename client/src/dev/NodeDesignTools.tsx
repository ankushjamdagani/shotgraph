import { useEffect, useState } from "react";
import { LevaPanel, useControls, useCreateStore, button } from "leva";
import { SlidersHorizontal, X } from "lucide-react";
import { IconButton, Tooltip } from "../components/ui";
import {
  setNodeAsciiAppearance,
} from "./nodeAppearanceStore";

export const asciiSceneOptions = {
  "36 · Living Meadow (Default)": "36",
  "40 · Rain & Ripples": "40",
  "41 · Sine Waves": "41",
  "44 · Petal Drift": "44",
} as const;

export const asciiPaletteOptions = {
  "Amber (Idea Gold)": { palette: "amber", hue: 38, sat: "76%" },
  "Sky (Story Blue)": { palette: "sky", hue: 200, sat: "80%" },
  "Bronze (Warm Tone)": { palette: "bronze", hue: 24, sat: "80%" },
  "Cobalt (Homepage)": { palette: "cobalt", hue: 215, sat: "76%" },
  "Silver (Monochrome)": { palette: "silver", hue: 0, sat: "0%" },
} as const;

export default function NodeDesignTools() {
  const [open, setOpen] = useState(false);
  const store = useCreateStore();

  const [values, set] = useControls(
    "DAG Nodes · ASCII Appearance",
    () => ({
      scene: {
        value: "36 · Living Meadow (Default)",
        options: Object.keys(asciiSceneOptions),
        label: "ASCII Scene",
      },
      motion: {
        value: false,
        label: "Dynamic Motion",
      },
      depth: {
        value: 85,
        min: 15,
        max: 100,
        step: 5,
        label: "Art Intensity %",
      },
      palette: {
        value: "Amber (Idea Gold)",
        options: Object.keys(asciiPaletteOptions),
        label: "Color Palette",
      },
      Reset: button(() => {
        set({
          scene: "36 · Living Meadow (Default)",
          motion: false,
          depth: 85,
          palette: "Amber (Idea Gold)",
        });
      }),
    }),
    { store }
  );

  useEffect(() => {
    const kind = asciiSceneOptions[values.scene as keyof typeof asciiSceneOptions] || "36";
    const paletteConfig =
      asciiPaletteOptions[values.palette as keyof typeof asciiPaletteOptions] ||
      asciiPaletteOptions["Amber (Idea Gold)"];

    setNodeAsciiAppearance({
      kind,
      motion: values.motion ? "running" : "paused",
      depth: values.depth / 100,
      palette: paletteConfig.palette as any,
      hue: paletteConfig.hue,
      saturation: paletteConfig.sat,
    });
  }, [values.scene, values.motion, values.depth, values.palette]);

  return (
    <>
      <div className="fixed bottom-5 right-5 z-50">
        <Tooltip label={open ? "Hide node ASCII controls" : "Node ASCII controls (Leva)"}>
          <IconButton
            variant="secondary"
            borderTone="subtle"
            label={open ? "Hide node ASCII controls" : "Node ASCII controls"}
            onClick={() => setOpen(!open)}
            className="shadow-xl bg-zinc-900 border border-white/10 hover:border-amber-400 text-amber-300"
          >
            {open ? <X /> : <SlidersHorizontal />}
          </IconButton>
        </Tooltip>
      </div>
      <LevaPanel
        store={store}
        hidden={!open}
        titleBar={{ title: "Node · ASCII Debugger", drag: true }}
        theme={{ sizes: { rootWidth: "310px" } }}
      />
    </>
  );
}
