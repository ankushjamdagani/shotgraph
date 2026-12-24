# Lens-ring outline and floating tools

Status: agreed and built from the board "2C. In the page" (2026-12-24). Linear only: Nodes has its own canvas, minimap and
toolbar, and nothing there scrolls through steps.

## Outline (`writing/StepOutline.tsx`, geometry in `outlineRing.ts`)

- A 38 px strip hanging from the header's lower edge: scale and line on top, step names under it. It replaces the left sidebar.
- A step's width follows its share of the screen. Names far from the middle get smaller; they are never squeezed.
- The scale spans the whole width at every window size. Where the window is too narrow for every name, the ring keeps the
  current step in the middle and is dragged, or turned with the arrow keys, to the others.
- Pressing a name does what the sidebar did, including going to what a closed step still needs. Dragging scrolls the page,
  and past its end turns the ring alone, to the steps that are still closed.
- Only steps are shown. Scrolling cannot tell which scene or field is being worked on.
- The stage is pinned, so its steps share the screen by how far it has turned from one to the next, not by height.
- The shot room covers the outline, as it covered the sidebar.

## Floating cast and tools

- The cast column loses its background: round faces of the current scene at the top right, the scene picker above, "All" below.
- Tools at the bottom right: All generations, Next, Ask AI. Next goes to the first thing the film still needs and counts how
  many there are. None of them starts paid work.
- From 1024 px the page keeps a gutter clear for both. Below it the header opens the cast, and the tools lie in a row.
- The shot room has its own Next and Ask AI, so the tools step aside there.

## Where the sidebar's other contents went

- Reminders (story changed, script draft notices): beside the Script title (`StepNotice`), with a dot on the step in the
  outline. The Story has its own notice in the page.
- Scene lists under Scenes, Previs and Takes: the film strip.
- Clip count and length: the Edit step shows them.
