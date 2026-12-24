# Shotgraph design system

The approved Projects listing is the visual reference for future screens. This is an incremental system: reuse its language, then extend it as each screen is reviewed. Do not restyle unreviewed editor screens incidentally.

## Source of truth

| Concern | Implementation |
| --- | --- |
| Theme, color, size, radius and motion tokens | `src/styles/tokens.css` |
| Tailwind token mappings and named animations | `tailwind.config.js` |
| Reusable controls and colocated stories | `src/components/ui/` |
| Collection layout and hover recipes | `collection-appearance.ts`, `collection-hover.ts` |
| Welcome composition and procedural artwork | `project-start-panel.tsx`, `ascii-art.tsx` |
| Notifications | `toaster.tsx` (Sonner, shared by app and Storybook) |

Use Radix primitives for keyboard behavior, focus management, menus and dialogs. Style through Tailwind, CVA variants and semantic tokens; use `cn` to merge classes. Do not introduce another component framework, notification renderer or page-specific control override.

## Approved visual language

**Warm Stock** is the shared flat page/panel ground: the theme's app color mixed with 5% warm stock (#bda788). Paper & Ink uses charcoal text on white-derived surfaces; Film Lab uses light text on black-derived surfaces. Keep controls, branding, project creation tiles and typography neutral. Saturated color belongs to semantic feedback and the decorative **Cobalt Signal** ASCII gradient, not CTA fills or full-page washes.

Use Plus Jakarta Sans for UI and JetBrains Mono for technical data and ASCII. Use a 4px spacing rhythm with 2px adjustments inside compact controls. Standard UI text is 14px; supporting metadata and compact controls are 12px. The welcome heading scales from 30px to 48px. Important content must remain readable rather than shrinking to fit.

In the Linear writing sections, size follows what the text is, not which section it is in. ESLint rejects other sizes there and in the parts Linear shares with Nodes (the list is in `eslint.config.mjs`).

| Role | Class | Size | Use for |
|---|---|---|---|
| Film title | `text-film` | 32–48px | The project title in Idea, nowhere else. The only size that scales with width |
| Section title | `text-section` | 28px | The Story title |
| Heading | `text-heading` | 20px | A step's name, a group's heading, the current question, a look's name |
| Writing | `text-writing` | 17px | Everything written for the film: brief, premise, answers, angle, synopsis, feel, pace, screenplay, what a shot shows |
| Interface | `text-sm` | 14px | Labels, fields, buttons, options, notices, scene cards, section navigation |
| Small | `text-xs` | 12px | Times, counts, hints, shot names, card actions. Nothing is smaller, except a scene card's heading while its row collapses |

For more emphasis use weight or colour, not another size. Placeholders match the text that replaces them. The screenplay stays in Courier at the writing size.

| Element | Approved value |
| --- | --- |
| Small / standard / large controls | 28 / 34 / 40px, including icon buttons |
| Control / thumbnail / dialog radius | 6 / 12 / 16px |
| Gallery preview height | 200px |
| Gallery column / row gap | 24 / 28px |
| Quiet row padding | 16px horizontally and vertically |
| Toolbar-to-results gap | 16px |
| Focus ring | 1px with 1px offset |

Borders are 1px. Projects search, theme/design controls, view switch, secondary actions, thumbnails, panel frames and dialog Cancel use `border-subtle`; `Button` and `Input` expose `borderTone="subtle"`. General forms retain `border-control` where a stronger boundary is needed. Focus and error borders use their semantic tokens. Do not add local border colors to solve inconsistencies.

## Components and behavior

- **Button / IconButton:** primary, secondary, ghost, quiet and destructive variants. Use standard sizes; accessible labels are required for icon-only controls. Primary actions stay neutral. Loading prevents duplicate submission.
- **Input / Textarea / Label:** connect labels and error descriptions. Search suppresses native appearance. Use `aria-invalid` for errors.
- **Checkbox / Switch / Select / SegmentedControl:** Radix behavior; segmented controls provide roving keyboard focus. Grid/list controls use the same border family as search.
- **Story suggestions:** suggested text shows in the place it would fill, in `.story-suggested` (the page art's colour), until the writer uses it. The writer's own text is hidden, never replaced, while a suggestion is on show. Suggestions refresh only when asked.
- **Popover:** `PopoverContent` shares the menu/tooltip surface (8px radius, `border-subtle`, `shadow-dialog`, enter motion) and defaults to opening above, end-aligned, for the status bar. Status-bar popovers (History, System status, Project size) use it; do not restyle Radix popover content locally.
- **DropdownMenu / CollectionSort:** accessible radio groups separate sort field (last opened, created, name) from direction. Compact trigger shows the current sort. Creation items remain pinned first.
- **Dialog / AlertDialog:** use dialogs for focused tasks and alerts for consequential confirmation. Delete uses **Paper Veil**: 85% app-color overlay with 2px blur. Explain what will be moved to Trash and recovery limits. Cancel comes first; keep the dialog open while awaiting the result and restore focus on close. Projects are deleted only through `DeleteProjectDialog`, on the Projects page and in the project menu: Move to Trash is the main action, Remove from list keeps the files and offers Undo, and failures show inside the dialog.
- **InlineRename:** edit in the existing fixed-height title slot. Enter saves; Escape or blur cancels. Editing must not shift adjacent content.
- **Thumbnail / Table / ProjectNameCue:** transparent bordered previews, plain rows and a shared Preview Veil interaction. Keep names truncated and actions independent of the full-card/row opening target.
- **NewItemIndicator:** notification-blue marker at card thumbnail top-right or list thumbnail top-left. Animate briefly and remove after six seconds; never persist it.
- **Toaster:** Sonner at bottom right, close control inside the body on the right. Match surface, subtle border, dialog radius and compact typography; descriptions remain clearly readable. Report rename/copy/delete success only after completion; errors must be visible. Preserve Undo where supported.

## Collection composition

The approved desktop composition is **Split · Framed welcome**: a broad framed left panel occupies 36% of width; the right pane owns search, compact sort and grid/list controls. No visible Projects heading, aspect filters, count, footer or sidebar. Narrow layouts retain creation actions above the collection.

The left panel places branding and theme at the top. The introduction sits slightly above center, with New Project and Open Folder below it. Living Meadow is the default ASCII scene; frame-by-frame character motion and a changing Cobalt Signal gradient give the neutral page life. Keep artwork out of content bounds with 20px breathing room. Panel and page share the same base ground. Do not reintroduce body linework or page gradients.

Grid uses one column on small screens and two from medium widths. List uses **Quiet rows**: thumbnail/name/metadata plus hover actions, no column headings, surface fill, enclosing shadow or frame. Both views include a fully clickable New Project item first when matching results exist. With no results, show No matches found and retain creation actions outside the collection.

## Interaction and motion

**Preview Veil** is the only collection hover treatment: preview media recedes to 10% opacity, a plain Open/Create cue appears, the title gains subtle tracking and a small arrow, and metadata gains contrast. Apply it to existing projects and New Project in both views. Do not add thumbnail fills, contrasting action pills, lift, tilt, pan or zoom on hover. Keyboard focus provides the same cue; quick actions remain available on touch.

Use shared durations: fast 150ms, normal 240ms. Collection reorder uses FLIP at 240ms. New cards zoom in over 520ms; rows use a smaller 340ms entrance. Deletion fades before reflow without horizontal translation or transient horizontal scroll. Reserve scroll gutter and fixed title height. Honor reduced motion for transitions and artwork; pause artwork while the document is hidden.

## Storybook and verification

Run `npm run storybook` (localhost:6006). Use the global Paper & Ink / Film Lab theme selector. Foundations shows current semantic tokens; Patterns/Collections covers the framed welcome, quiet rows, hover and inline editing. Navigation covers sorting; Overlays covers Paper Veil and real Sonner feedback with dummy data. Stories must not access production projects.

For shared changes run `npm run check`, `npm run build`, and `npm run build-storybook`. Check relevant pointer, keyboard, empty, loading/error and long-title states in both themes. `node client/scripts/check-contrast.mjs` checks primary/muted text and strong control/focus boundaries against theme surfaces. Subtle decorative borders are intentionally quieter and are not a claim of 3:1 control-boundary contrast; controls also need clear labels and visible keyboard focus.

## Extending the system

1. Read this guide and find an existing component/story before adding UI.
2. Reuse semantic tokens and approved recipes. Add a variant only for a real repeated need.
3. Add stories for new shared behavior and relevant states in both themes.
4. Record approved decisions here; remove rejected experiments instead of appending a review history.


Custom CSS is limited to semantic tokens, legacy editor styles, Sonner integration and effects not reasonably expressed by utilities. Procedural ASCII geometry/content exclusions and collection FLIP coordinates are behavior-specific exceptions. Keep reusable motion in named Tailwind animations. Existing legacy CSS is not precedent for new screens.

## Project creation

Creation is a full-screen Radix dialog on Warm Stock. The approved Quiet focus composition uses a compact column (832px maximum); balanced, wide and full widths remain available without persisting experiments. The header contains branding and close. Only the middle content scrolls; the full-width body footer stays flush with the viewport bottom and wraps on narrow screens. ASCII artwork ends above the footer.

The visible order is Brief → Story → Mood → Look → Review. Brief contains the idea and reference links only. The selected story supplies the default project title and folder name. Review exposes the editable title, folder picker/manual path, format, duration and optional general instructions. A manually edited title remains stable when stories change; unedited titles follow the active story. Entering creation starts a real structured-response connection test for the configured supported engine in the background. Leaving Brief waits when the test is pending, with retry on failure. Story generation begins after that check. Format and duration are edited independently in Review, followed by an optional general Custom prompt. Changing these settings does not regenerate the chosen story. Mood analysis uses the selected story. Verification is never restored from a saved draft. Closing the wizard discards its draft and cancels pending requests; reopening starts fresh. Drafts restore input and the current step on direct reload at `/projects/new`; the listing stays hidden while the wizard loads.

Story spread is the approved story layout; Cover flow is the approved mood/look option layout. Story choices are complete story panels in a Radix single-select horizontal collection. Comparisons are Editorial carousel, Screenplay deck, Filmstrip, Story spread, Focus stage and Story gallery; each changes the full story composition. There is one Story layout control, with no separate switcher experiments. Previous/next controls cycle the selected story; adjacent full story panels provide context. The selected panel determines the stage height, with no nested story scrollbar. The custom-direction alternate replaces the collection while writing. Restored drafts normalize older multiple selections to one story; custom directions replace the active selection. Mood context, Look, Review and submission all consume the chosen story, and guided submission requires one valid story. Mood and Look cards support explicit arrow buttons, keyboard selection and touch swipes. Wheel scrolling never changes the selected card. Editable custom text keeps normal spaces and cursor movement. Custom story directions have an explicit Add direction action. Suggestions remain optional and never replace a user's mood selection.

Progress is hidden by default (None); comparisons include Counter, Breadcrumb, Track and Chapters. Footer comparisons are Split (approved), Stacked, Toolbar and Minimal. The floating Skip setup / Create empty project shortcut is outside the form and its footer actions; it remains available during story generation and disables during submission. There is no setup reset action. Header comparisons are Brand, Compact (approved, step context) and Framed. Quiet focus shows Shotgraph without an adjacent New project label. Text inputs default to Soft on bg-card; comparisons include Plain, Outlined, Underline, Inset and Editorial consistently across title, brief, notes and custom story/mood/look fields. Empty libraries compare Invitation, Workspace and Minimal; search misses remain distinct. Horizontal mood and look rails use up to 1240px of viewport width, independent of the form column. Rails have no side fades and reserve vertical space for transformed cards. Custom mood/look inputs sit below the presets as alternatives, never as cards. Visual does not repeat the story title. Keep the primary Continue/Create action prominent.

Reference links use shared bordered previews with a link icon, host, path, open cue and independent remove action. Links open in a new tab. Creation success owns the editor handoff and must not invoke the cancellation callback. Errors retain user input. Shared progress, footer and reference-link stories cover the comparison variants in both themes.

Story ideation generates short prose concepts (premise, subject, tension and emotional promise), not timed beats, scenes or a screenplay. The chosen concept is preserved in the created Idea node; scene structure and timing belong to the later script stage.

Story content is compared independently of Story layout: Original paragraph (retained default), Hook + three lines, Pitch card, Progressive detail, Highlight the difference, and Concept + reference image. AI suggestions include concise subject/tension/payoff, pitch and distinguishing idea fields alongside the original prose. Older drafts gracefully fall back to supplied prose. Read full concept toggles detail outside the story radio button. Reference-image attachments are local preview comparisons and are not persisted as project assets.

The development-only Flow structure control compares Original (retained comparison), Aligned bands, Framed workspace and Quiet focus for vertical composition; Chapter rail, Split introduction and Action rail restructure the desktop shell. Chapter rail places step navigation on the left, Split introduction places the active heading and navigation beside the form, and Action rail places progress and actions on the right. Below the large breakpoint these structures stack with visible navigation and accessible actions. All variants share one content tree, preserve form values when switched, and keep content scrolling independently of the actions. The separate Header, Footer and Form width controls remain available for comparisons. Storybook Patterns/Setup flow covers each structure in both themes.

Additional split comparisons retain step information and the step list on the left, with form content and actions on the right: Split anchored separates the introduction from bottom-aligned navigation; Split sidebar uses a distinct navigation surface and active rows; Split workspace frames the right pane while leaving the introduction outside; Split open removes desktop dividers and uses a spacious bounded composition; Split compact narrows the left pane to prioritize the form. They share the existing stacked mobile adaptation and keep Split introduction available. The row navigation treatment is a shared StepIndicator appearance, independent of its progress variant.

Quiet focus places its actions in a full-width body footer, flush with the viewport bottom and outside the padded content column. Its ASCII layer belongs to the body region above that footer, so the art ends at the panel boundary. The header retains Shotgraph branding without the adjacent New project label. Other shell variants retain their existing footer placement and branding.


## Approved creation preset and component ownership

`src/components/ui/setup-defaults.ts` is the typed source for the production wizard, development controls and Approved defaults Storybook example. Approved values are Quiet focus / compact width / Cover flow / None progress / Original paragraph / Story spread / Compact header / Soft inputs. The footer retains Split. Reset in the development panel returns to this preset. Comparison values stay development-only and are not written to drafts; draft restoration preserves project inputs, not visual experiments. Individual component fallback props remain generic; consumers compose the approved creation preset explicitly.

General creation failures (including an existing project folder), connection failures during submission and native folder-picker failures use `toast.error` through the shared Sonner Toaster. They preserve inputs and allow retry. Field/selection validation and recoverable story-generation or engine-check errors remain beside the affected step, with their existing recovery action.

Custom components are organized by responsibility, rather than every component in `ui/` being a universal primitive:

| Layer | Components | Responsibility |
| --- | --- | --- |
| Shared controls | Button / IconButton, Input / Textarea / Label, ChoiceGroup, StepIndicator, Select, SegmentedControl | Reusable controls, semantic tokens, Radix behavior where interactive primitives apply |
| Shared task patterns | SetupFlow, SetupHeader, SetupActions, ReferenceLinks | Shell regions, navigation/action placement, reference-link presentation |
| Creation domain patterns | ProjectTitleField, ProjectSettingsFields, EmptyProjectAction, StoryDeck, StoryContent, MoodPicker, LookPicker, SetupReview | Project-specific content and selection; MoodPicker and LookPicker share VisualChoiceList |
| Shared visual infrastructure | AsciiArt, page-background, Toaster | Procedural artwork, Warm Stock appearance, Sonner feedback |
| Screen orchestration | NewProjectWizard | Drafts, requests, validation, step transitions and creation payload |

Each shared pattern has colocated Storybook coverage; Patterns/Setup flow → Approved defaults demonstrates the promoted shell and input treatment in both themes. Existing comparison stories remain review tools. NewProjectWizard still contains the step composition and some inline status/recovery markup; these are screen-specific, not new design-system primitives. StepIndicator is the shared navigation component; the unused legacy SetupProgress component and its story have been removed.

The API transport supports caller-owned error feedback (`errorToast: false`); creation uses this for submission, folder picking and contextual AI recovery so the API layer and wizard do not emit duplicate toasts. Other callers retain automatic mutation error toasts.

Review settings use the shared ProjectSettingsFields pattern: separate Format and Duration radio groups, then an optional Custom prompt with reference links. Extra instructions are retained in the creation payload and the Idea node’s text/metadata. Older drafts paused on the removed Format step reopen at Brief with their values preserved.

The main brief uses ProjectIdeaInput, a dedicated primary-input pattern with no visible Description label and an accessible Project idea name. Its DEV-only Idea input comparisons are Framed canvas (approved default), Original (retained comparison), Open canvas, Editorial page, Focus prompt and Compact composer; these are independent of the smaller setup-field treatments. All variants preserve the same value, reference-link extraction and helper text. Step headings and content center together vertically when they fit; taller content begins at the top of the scroll region, keeping the body footer fixed. Split compositions retain their introduction in the left pane and center the right-hand content.

## Project saving and history

The header keeps the project dropdown and layout Undo/Redo; there is no Save project button or save status in the header. The dropdown begins with its project summary. Save as follows Duplicate Project and uses the shared small icon treatment; History is accessed only from the footer. Cmd/Ctrl+S and the command palette retain explicit saving.

A flat 24px footer status bar sits below the canvas and timeline. It shows saved, saving, unsaved, invalid, failed, or conflicting state, the full project path, project size, and one System status chip. The chip's label is the studio connection; its dot is the worst state, where only the studio connection can turn it red and optional monitoring (Langfuse, GlitchTip) at most amber, with a short note naming the monitor. Its popover lists Studio service first, then Optional monitoring as compact rows (dot, name · purpose, summary, inline actions); commands and env vars in copy render as inline code, and stopping a monitor confirms inline. Project size shows the total, a thin proportional bar in a neutral ramp (one fixed shade per category: generations, imported media, caches, traces, history, other), a legend with share and size, generation kinds nested under Generations largest first, and a footer with the measurement age and Open gallery. Empty categories are hidden; small ones read <1%. History opens a bounded Radix popover above the footer without resizing the canvas.

History is a position selector. Clicking a row returns the whole saved project to the state after that edit; the popover stays open and marks that row Current. Newer entries remain selectable, so moving forward works the same way. Each move first saves current drafts and preserves later states. Internal restore transactions stay out of the edit list, and the selected position survives reloads. No revision numbers or revision-detail screens appear. Recent timestamps use Just now, minutes/hours ago, Yesterday, and days ago; older items use calendar dates. The exact timestamp is available on hover, and relative labels refresh while the popover is open. A secondary row menu retains Open as new project. Busy moves disable other actions, and failures preserve the selected position with inline feedback.

The AI Providers settings tab shares the icon size, spacing, font weight, monospace label, and active underline of the other settings tabs.

Save as uses a Radix dialog with a project name, new destination path, optional native parent-folder picker, inline errors, and a busy state. It saves open authoring changes before copying managed media and opens the new independent project. Existing destination folders are preserved. Project/Status bar and Project/History list stories cover the shared states in both themes.

## Assembly workspace

Preview and Timeline are independent right/bottom docks, defaulting to preview right and timeline bottom. Dock and internal split separators support pointer/keyboard resizing; placement, collapse and sizes persist locally. The status bar stays outside the workspace. Add and Zoom live in the Timeline header. The ruler is sticky vertically; current time and lane labels remain anchored horizontally. Headers wrap at narrow dock widths without losing placement controls.

Shot selection has no form inspector. Reorder shots within a scene by dragging or hover/focus arrows; reorder scene groups by dragging their labels. Alt+Left/Right provides keyboard reordering. Trim through edge handles or one-frame arrow adjustments. Take selection, split-at-playhead and placement removal are available on each shot. Layer bodies move content; edge handles trim it; compact item controls own typography, transforms and mixing. Timing overruns have visible warnings and block delivery.

The application uses independent Video nodes for clip assembly and Shot-owned Motion Takes and independent downstream Motion compositions. Editor/Assembly workspace and Editor/Motion composition provide examples in both themes. See `docs/assembly-workspace.md` for data ownership, saving and delivery behavior.

## Node variants

A project has one editable Idea. Alternatives use a stable variant family identity and separate A/B/C labels, while saved revisions remain history. Story treatments from project creation are one family. Top/bottom handles and dashed vertical links identify alternatives; left/right handles retain production dependencies. Only the selected alternative receives the visible upstream ownership connection. Each branch keeps its descendants.

Create variant keeps the existing selection. Choose variant or Use this variant switches the relevant branch, cut, placement, or consuming reference. Multiple placements and shared references require a target choice. Scene switches replace a slot and restore its shot sequence on return; shot switches preserve placement identity and attached layers while restoring variant-specific take and trim choices. Node duplication is unavailable. Graph/Variant families documents both themes.


## Video and Motion editing

Video retains the preview and timeline docks for clip assembly, mixing and delivery. Motion Take opens a source inspector for a Shot-owned web/Remotion project. Independent Motion opens the whole-composition inspector beside the stable graph: isolated preview, transport, ordered and trimmed source Takes, and output settings. It has no native object/keyframe manager. Remotion and web/Three.js scenes remain complete source projects. Rendered output stays on its Take or Motion composition node and feeds Video directly. Editor/Motion Take and Editor/Motion composition cover both themes.

Variants share the existing wording and behavior: creation keeps selection, choosing one is explicit. Settings and source edits use the save coordinator; preview transport is local state. Errors and job progress remain inline, cancellation preserves previous output, and stale renders remain available for review.

## Node inspector

Selecting a node opens its properties in one docked panel on the right. It spans the full height below the header, beside the canvas, preview and timeline dock, and never floats over the graph. Width is resizable (340–720px, arrow keys step 24px) and remembered. The header holds a breadcrumb of ancestor kinds (Idea › Story › Script) followed by the node title, a Pin toggle and Close panel. Pinned keeps the current node while other nodes are selected; double-click a node to open it anyway. Clicking empty canvas keeps the panel open. Closing, switching or replacing the node always runs the unsaved-changes guard. Node editors fill the panel and carry no close buttons of their own; HUDs that scroll internally mark the container with `data-inspector-scroll`. Panel-level feedback (generations, close review) sits in the panel footer.

## Asset pickers

Speakers and locations are picked with `AssetCombobox` (combobox + listbox, `aria-activedescendant`), never typed as free text. Options are assets of one category, the current Story's first; a typed name with no exact match offers `Create character "<name>"` / `Create location "<name>"` as the last option. While a create is pending, Apply is disabled. Displayed names always come from the asset, so a rename shows everywhere.

## AI actions

Every AI action is one split button (`AiActionButton` with `useAiAction`): the main part runs, the chevron opens the model menu. The menu groups Local and Hosted models, marks the Default, ticks the current choice and disables unavailable models with their reason. The choice is saved per project per action (`aiActionModels`). The main part names the model only when it differs from the default. No silent fallback: when the chosen model cannot run, the main part reads "<Action>: choose a model", opens the menu, and nothing is sent. Every other entry point to the same action (Enter in a refine bar, field-level refine) checks `ready` and shows the same reason. Generation-specific options (sketch style, frame style) go in the menu's `menuExtra` section, not beside the button.

## Node status

Every card carries one status row under its header: a badge and, when there is one, the next action. States and colours: Running (primary text, spinning loader), Failed (`danger`), Stale (`warning`), Approved (`success`), Draft (secondary text), Empty (muted). The badge background is the state colour at 12%; draft and empty use `bg-hover`. `warning` and `success` are semantic tokens in both themes and must hold 4.5:1 on `bg-card` (`check-contrast.mjs` checks them). The next action reads "Next: Generate keyframe" and opens the node in the panel on the right tab; a stale node's action names what to review. Running and failed show the job detail after the badge. The status comes only from `nodeStatus()`; cards never derive their own status text.

## Graph browsing and creation recovery

Graph nodes use a 12px silhouette, quiet type headers, and readable titles. Treatment cards show the mood, look preset name, and palette swatch, and link to a Story via a Treatment edge. The minimap keeps its canvas drag behavior and adds a top-left resize handle with arrow-key resizing.

The Story step owns engine verification and generation loading. Reloading an unfinished draft reattaches with the same draft identity and inputs, recovering shared in-flight work or the server's persisted successful result. Failed recovery offers Retry story directions; an empty deck never displays a zero-of-zero counter. Operational failures use Sonner toasts; recovery actions remain in context.

## Look shift

In the Scene panel, Look shift overrides individual Treatment fields as removable `Field: value` chips. Picking a field from the Shift look menu pre-fills it from the Story's linked Treatment and opens an inline editor; inherited values appear as muted text. When the Story has no Treatment, the section offers a one-click action to create and link one.

## Moodboard and style frames

In the Treatment panel, **Moodboard** uses a square thumbnail grid (`object-cover`, `border-subtle`, 6px/12px radius) with an `Add images` button, drag-and-drop onto the grid, and per-tile remove buttons. **Style frames** uses an `AiActionButton` (`treatment.styleFrames`) paired with a 1–6 count selector, followed by a 16:9 version grid (newest first) with approve toggle (`aria-pressed`), delete, and a Radix `Dialog` lightbox for full-size inspection. Both sections mutate immediately through their routes rather than the text draft.

## Previs

The live card uses the linked storyboard reference with camera, duration and approval status on a quiet surface. Selecting the card opens its 3D view. The inspector defaults to Board, with paired reference and camera frames and a way to restore camera and timing from the panel. Camera owns playback and framing. Blocking distinguishes the shared scene layout from shot-specific start and end marks. Detail level switches between Blocking, Staging and Look for each Previs variant while preserving its camera, timing and marks. The card shows the saved detail level. Storyboard suggestions include recognizable proxies, named framing targets and timed action marks. Blocking previews the generated camera angle and side. Timeline placement renders the approved plan. Assets and Export stay in their own tabs.

## Voice takes

Voice generation lives on Script dialogue lines rather than separate Voice or Voice Take nodes. Each dialogue line shows a compact voice row with its status marker (`Take ready`, `Missing take`, `Stale`, or `Choose a current take`), a play button for the preferred take, a collapsible version strip (★ preferred, play, delete), a one-line delivery note field, and an `AiActionButton` (`voice.generate`) for Generate/Regenerate. The Script panel header provides **Read**, which generates missing or stale takes in script order and plays a client-side table read with 0.4 s gaps and active-line highlighting.

