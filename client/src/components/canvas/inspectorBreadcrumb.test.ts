import { describe, expect, it } from "vitest";
import type { VersionNode } from "../../types";
import { inspectorBreadcrumb } from "./inspectorBreadcrumb";

function makeNode(
  id: string,
  stage: VersionNode["stage"],
  title: string,
  parentId: string | null = null,
): VersionNode {
  return {
    id,
    parentId,
    stage,
    title,
    versionLabel: "v1",
    position: { x: 0, y: 0 },
    prompt: "",
    modelEngine: "antigravity-cli",
    artifacts: {},
    metadata: { createdAt: "2026-01-01T00:00:00Z", status: "ready" },
  };
}

describe("inspectorBreadcrumb", () => {
  it("returns path in root-first order ending with the active node", () => {
    const project = {
      nodes: {
        idea: makeNode("idea", "ideation", "Pitch", null),
        script: makeNode("script", "script", "Draft 1", "idea"),
        scene: makeNode("scene", "scene", "Scene 2", "script"),
        shot: makeNode("shot", "shot", "", "scene"),
      },
    };

    expect(inspectorBreadcrumb(project, "shot")).toMatchObject([
      { id: "idea", title: "Pitch", stage: "ideation", kindLabel: "Idea" },
      { id: "script", title: "Draft 1", stage: "script", kindLabel: "Script" },
      { id: "scene", title: "Scene 2", stage: "scene", kindLabel: "Scene" },
      { id: "shot", title: "shot", stage: "shot", kindLabel: "Shot" },
    ]);
  });

  it("stops cleanly when a parent node is missing", () => {
    const project = {
      nodes: {
        scene: makeNode("scene", "scene", "Scene 2", "missing-script"),
        shot: makeNode("shot", "shot", "Shot 3", "scene"),
      },
    };

    expect(inspectorBreadcrumb(project, "shot")).toMatchObject([
      { id: "scene", title: "Scene 2", stage: "scene" },
      { id: "shot", title: "Shot 3", stage: "shot" },
    ]);
  });

  it("does not loop on a parent cycle", () => {
    const project = {
      nodes: {
        a: makeNode("a", "script", "A", "b"),
        b: makeNode("b", "scene", "B", "a"),
      },
    };

    expect(inspectorBreadcrumb(project, "b")).toMatchObject([
      { id: "a", title: "A", stage: "script" },
      { id: "b", title: "B", stage: "scene" },
    ]);
  });

  it("returns empty array for null, undefined, or unknown node id", () => {
    const project = {
      nodes: {
        idea: makeNode("idea", "ideation", "Pitch", null),
      },
    };

    expect(inspectorBreadcrumb(project, null)).toEqual([]);
    expect(inspectorBreadcrumb(project, undefined)).toEqual([]);
    expect(inspectorBreadcrumb(project, "unknown")).toEqual([]);
  });
});
