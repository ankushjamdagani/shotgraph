import { useEffect, useState } from "react";

export interface NodeAsciiAppearance {
  kind: "36" | "40" | "41" | "44";
  motion: "running" | "paused";
  depth: number;
  palette: "amber" | "sky" | "bronze" | "cobalt" | "silver";
  hue: number;
  saturation: string;
}

export const defaultNodeAsciiAppearance: NodeAsciiAppearance = {
  kind: "36",
  motion: "running",
  depth: 0.85,
  palette: "amber",
  hue: 38,
  saturation: "76%",
};

let currentAppearance: NodeAsciiAppearance = { ...defaultNodeAsciiAppearance };
const listeners = new Set<(appearance: NodeAsciiAppearance) => void>();

export function getNodeAsciiAppearance(): NodeAsciiAppearance {
  return currentAppearance;
}

export function setNodeAsciiAppearance(next: Partial<NodeAsciiAppearance>) {
  currentAppearance = { ...currentAppearance, ...next };
  listeners.forEach((listener) => listener(currentAppearance));
}

export function useNodeAsciiAppearance(): NodeAsciiAppearance {
  const [appearance, setAppearance] = useState<NodeAsciiAppearance>(currentAppearance);

  useEffect(() => {
    listeners.add(setAppearance);
    return () => {
      listeners.delete(setAppearance);
    };
  }, []);

  return appearance;
}
