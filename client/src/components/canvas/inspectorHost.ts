import { createContext } from "react";

/**
 * Full-height right column for the node inspector. The studio workspace
 * owns the slot element (`setHost`) and the canvas portals the inspector
 * into it (`host`), so the panel spans the canvas and the timeline dock.
 * Without a provider (stories, tests) the inspector renders inline.
 */
export interface InspectorHostSlot {
  host: HTMLElement | null;
  setHost: (element: HTMLElement | null) => void;
}

export const InspectorHostContext = createContext<InspectorHostSlot | null>(null);
