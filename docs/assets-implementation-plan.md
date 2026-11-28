# Assets — Project Asset Library, Variants & Preflight Plan

Status: Approved architecture (2026-11-28). Ready for clean-slate implementation (`T01`–`T05`).

## 1. Purpose and Scope

Replace graph-node assets with a **Project Asset Library** (like Figma’s Assets panel / DaVinci Resolve’s Media Pool) so the canvas DAG remains pure creative flow (`Idea → Story → Script → Scene → Storyboard → Shot → Take / Motion Take / Previs → Motion / Video / Export`) without cross-canvas asset wire spaghetti.

### Architectural Priority — Clean-Slate Rewrite
- **No backward compatibility**: Remove `stage: 'assets'`, `asset.entity`, `asset.group`, `asset_member`, `asset_binding` ports/edges, `AssetFloatingHud`, `AssetGroupFloatingHud`, and `Story.artifacts.characters` duplication.
- **One source of truth**:
  - Assets live in `project.assets` (and optional reusable kits in `project.assetGroups`).
  - **1 Asset = 1 Real-World Entity** (`character`, `prop`, `environment`, `product`), holding its core identity + internal **`variants[]`** (outfits, angles, lighting/mood looks).
  - Production nodes (`story`, `script`, `scene`, `storyboard`, `shot`, `previs`, `vfx`) reference assets via `assetBindings` / `assetGroupIds` + per-shot `excludedAssetIds`, resolved by one function: `resolveNodeAssets(project, nodeId)`.
  - Visual style lives in `direction.look` and `STYLE.md` / `styleTokens`.

---

## 2. Core User Experience

1. **Docked Asset Library Drawer**:
   - Always accessible beside the canvas, searchable, and filterable by **All | Characters | Environments | Props | Products | Story-scoped** and **Asset Groups**.
   - **Drag-and-drop** any Asset or Asset Group onto a **Story**, **Scene**, **Storyboard**, or **Shot** card on the canvas—or bind via the **`+ Add Asset`** picker inside any HUD.
   - **Hover-to-highlight**: Hovering an Asset in the Library highlights every Scene and Shot card on the canvas where it is currently active.
2. **Unified Cast & World (Story ↔ Assets + Scene-Introduced Assets)**:
   - **Story**: Creating or refining a Story (`skill-story-arc`) creates/updates `ProjectAsset`s and binds them to that `Story`—no separate `artifacts.characters` text list to keep in sync.
   - **Scene / Shot Introduced**: A filmmaker can create a new Asset directly from a **Scene** or **Shot** HUD (e.g., a one-scene prop or background character) and bind it straight to that Scene/Shot without adding it to `Story`.
3. **Internal Variants & "Adapt to Scene"**:
   - Each `ProjectAsset` holds `variants[]` + `defaultVariantId` (e.g., *Anya: Charcoal Blazer*, *Anya: Rainy Trench*, *Anya: Neon Night*).
   - **"Adapt to Scene Mood/Lighting"**: From a Scene HUD (or Asset Studio), 1-click generates a new variant inside `asset.variants[]` combining the asset's base image + `coreDescription` with the Scene's effective `Mood` / `Visual Look`, and pins that `variantId` on the Scene.
4. **Card Pills & Shot Generation Preflight**:
   - **At rest on cards**: Story, Scene, Storyboard, and Shot cards show compact **Asset Pills** (thumbnail + name + active variant).
   - **Before Shot Generation (Preflight Panel)**: Right above **Generate Take**, the Shot HUD displays **"Included in Generation (N)"**:
     - Every active (non-muted) asset & variant resolved from Scene + Storyboard + Shot, with inline **Variant Switcher**, **Mute**, **Solo**, and **Match from Shot Prompt** helpers.
     - Exact **Reference Image Thumbnails** that will be sent (never silently capped; warns only if the chosen workflow/model has fewer image slots than active assets).
     - Live **Compiled Prompt Preview** showing exact asset descriptions included.

---

## 3. Data Model

```ts
export type AssetCategory = 'character' | 'prop' | 'environment' | 'product';

export type AssetAngle =
  | 'portrait'
  | 'three_quarter'
  | 'full_body'
  | 'macro_detail'
  | 'wide_plate'
  | 'elevation'
  | 'custom';

export interface AssetMediaRecord {
  mediaUrl: string;           // assets/library/<assetId>/<variantId>_<mediaId>.<ext>
  source: 'generated' | 'imported';
  providerId?: string;        // 'comfyui' | 'gemini' | 'antigravity-cli' | 'external'
  modelId?: string;
  contentHash: string;        // SHA-256 of file bytes
  width?: number;
  height?: number;
  jobId?: string;
  seed?: number;
  createdAt: string;
}

export interface AssetVariant {
  id: string;                 // e.g. "var_..."
  label: string;              // e.g. "Charcoal Blazer (Default)", "Rainy Trench"
  angle: AssetAngle;
  promptDelta?: string;       // Wardrobe, state, lighting, or mood delta
  generation: {
    providerId: string;
    modelId?: string;
    aspectRatio?: string;
    additionalPrompt?: string;
    refinementInstruction?: string;
    referenceVariantId?: string | null;
    referenceStrength?: number;
  };
  media?: AssetMediaRecord;
  createdAt: string;
}

export interface ProjectAsset {
  id: string;                 // e.g. "asset_..."
  schemaVersion: 1;
  name: string;
  category: AssetCategory;
  coreDescription: string;
  negativeGuards?: string;
  tags?: string[];
  storyId?: string | null;    // Optional Story branch scope; null/undefined = project-wide
  modelEngine: 'antigravity-cli' | 'codex-cli' | 'claude-cli' | 'ollama' | 'external';
  modelName?: string;
  defaultVariantId: string;
  variants: AssetVariant[];
  createdAt: string;
  updatedAt: string;
}

export interface AssetGroup {
  id: string;                 // e.g. "agrp_..."
  schemaVersion: 1;
  name: string;
  description?: string;
  assetIds: string[];
  storyId?: string | null;
  createdAt: string;
}

export interface AssetBinding {
  assetId: string;
  variantId?: string;         // Overrides asset.defaultVariantId for this node (and children)
}

export interface InputAssetSnapshot {
  assetId: string;
  variantId: string;
  mediaContentHash?: string;
  descriptionHash: string;
}
```

### Additions on `FilmProject` & `VersionNode`
- `FilmProject`:
  - `assets: Record<string, ProjectAsset>`
  - `assetGroups: Record<string, AssetGroup>`
- `VersionNode`:
  - `assetBindings?: AssetBinding[]` (on `story`, `script`, `scene`, `storyboard`, `shot`, `previs`, `vfx`, `footage`, `motion_take`)
  - `assetGroupIds?: string[]` (on the same bindable stages)
  - `excludedAssetIds?: string[]` (mutes inherited assets on `storyboard`, `shot`, `footage`, `motion_take`, `previs`, `vfx`)
  - `inputAssetSnapshots?: InputAssetSnapshot[]` (stamped on generated `footage`, `motion_take`, `previs`, `storyboard`, `vfx`)

---

## 4. Resolution & Inheritance Rules (`resolveNodeAssets`)

1. **`story`**: Direct `assetBindings` + expanded `assetGroupIds`. Non-cascading.
2. **`script`**: Parent `story`'s resolved assets + Script's direct `assetBindings` / `assetGroupIds` (direct overrides Story's `variantId` for the same `assetId`). Non-cascading to Scenes/Shots.
3. **`scene`**: Direct `assetBindings` + expanded `assetGroupIds`. **Cascades** to Storyboard, Shot, Take, Motion Take, Previs.
4. **`storyboard`**: Scene's bindings + Storyboard's direct bindings (Storyboard `variantId` overrides Scene `variantId`), minus `excludedAssetIds`.
5. **`shot`**: Scene + Storyboard + Shot direct bindings (Shot `variantId` overrides inherited `variantId`), minus `excludedAssetIds`.
6. **`footage` / `motion_take` / `previs` / `vfx`**: Inherits parent Shot's resolved assets + node's direct bindings/exclusions.
7. **Staleness**: `computeAssetSnapshots` hashes `coreDescription`, `negativeGuards`, variant `promptDelta`, and `media.contentHash`. Any edit to a bound asset/variant or binding change marks affected downstream renders `isStale = true` without deleting or invalidating existing playable media.

---

## 5. Generation & Prompting

- **Headless CLI Prompting** (`antigravity-cli`, `codex-cli`, `claude-cli`, `ollama`):
  - **Draft Identity**: Expands a short brief into `coreDescription`, `negativeGuards`, and `tags` aligned with `STYLE.md`.
  - **Propose Variants**: Suggests `2–4` cohesive variant deltas (`label`, `angle`, `promptDelta`).
- **Pluggable `ImageProviderRegistry`**:
  - `comfyui` (`kind: 'image'` workflows), `gemini` (`imagen-3.0-generate-002`, `gemini-2.5-flash-image`), `antigravity-cli` (sandboxed file output), `external` (copyable prompt + import).
- **Single, Batch (`count: 2–4`), and Refine (`mode: 'refine'`)**:
  - Batch generation appends new `AssetVariant` entries into `asset.variants[]` for side-by-side comparison.
  - Refine pre-loads the target variant's `media.mediaUrl` + `refinementInstruction`, saving either as a **new variant** in `variants[]` (default) or **replacing** that variant's image in place (moving old unshared file to Trash).

---

## 6. API Surface

All mutations accept `revision` (`409` on conflict) and return `{ success: true, ..., project }`.

- `GET /api/assets/providers`
- `POST /api/projects/:id/assets` (create asset; optionally bind to `bindToNodeId`)
- `PATCH /api/projects/:id/assets/:assetId` (update identity, `defaultVariantId`, or variant metadata)
- `DELETE /api/projects/:id/assets/:assetId` (clean up `assetBindings`, `assetGroups`, `excludedAssetIds`; move unshared media files to Trash)
- `POST /api/projects/:id/assets/:assetId/variants` (add/duplicate variant or adapt to a `sceneNodeId`'s Mood/Visual Look)
- `DELETE /api/projects/:id/assets/:assetId/variants/:variantId` (trash unshared media)
- `POST /api/projects/:id/assets/:assetId/draft-identity` (headless CLI)
- `POST /api/projects/:id/assets/:assetId/propose-variants` (headless CLI)
- `POST /api/projects/:id/assets/:assetId/generations` (generate single, batch `2–4`, or refine target `variantId`)
- `GET /api/projects/:id/assets/:assetId/generations/:jobId`
- `POST /api/projects/:id/assets/:assetId/variants/:variantId/import` (binary/base64 image import)
- `POST /api/projects/:id/asset-groups` / `PATCH /api/projects/:id/asset-groups/:groupId` / `DELETE /api/projects/:id/asset-groups/:groupId`
- `POST /api/projects/:id/nodes/:nodeId/asset-bindings` (bind/unbind asset or group, change `variantId`, or toggle `excludedAssetIds`—with instant staleness sync)

---

## 7. Work Breakdown

- **T01 — Domain Schemas & Resolver (`server/src/domain/assets.ts`, `client/src/types.ts`, `projectService.ts`, `projectValidation.ts`)**:
  - Replace node/edge asset types with `ProjectAsset`, `AssetVariant`, `AssetGroup`, `AssetBinding`, `resolveNodeAssets`, and `detectAssetStaleness`; remove `stage: 'assets'` from graph stages and remove `Story.artifacts.characters`.
- **T02 — Media Pipeline & Providers (`imageMediaPipeline.ts`, `imageProviders.ts`)**:
  - Store variant media under `assets/library/<assetId>/<variantId>_<mediaId>.<ext>`, support variant-level generation/batch/refine across `comfyui`, `gemini`, `antigravity-cli`, and `external`.
- **T03 — Asset Library & Group Routes (`server/src/routes/assetRoutes.ts`, `graphDeletion.ts`, `index.ts`)**:
  - Implement full CRUD, variant generation/refine/import, CLI draft/propose, Scene mood/look adaptation, and node binding endpoints; remove `asset.entity`/`asset.group` node routes.
- **T04 — Graph Cleanup, Prompt Synthesis & Story/Script/Shot Integration**:
  - Remove `assets` ports/creation from `graphTopology.ts`, `graphEngine.ts`, `graphPorts.ts`, `graphCreation.ts`.
  - Wire `resolveNodeAssets` into `creativePlan.ts`, `promptReferences.ts`, `comfyWorkflows.ts`, `skillStoryArc.ts`, `skillScreenplayWriter.ts`, and Take `inputAssetSnapshots`.
- **T05 — Docked Asset Library Drawer, Asset Studio, Card Pills & Shot Preflight**:
  - Build `AssetLibraryDrawer.tsx`, `AssetStudioModal.tsx`, `AssetPills.tsx` (on Story/Scene/Storyboard/Shot cards), Scene **"Adapt to Mood/Look"**, and Shot **"Included in Generation" Preflight** panel.
  - Remove `AssetFloatingHud.tsx`, `AssetGroupFloatingHud.tsx`, and `assets` stage handling from `SpatialDirectorCanvas.tsx`.
