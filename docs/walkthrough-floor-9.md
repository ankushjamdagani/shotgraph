# Walkthrough: "Floor 9"

One film taken through the whole product, one step at a time, to collect pain points. After each step Claude logs what it met, then the user reviews and adds their own points. The walkthrough pauses after step 7 (1 January 2027) to work on what was found; Edit and Export follow later. The order is under "Work list". To continue this work, start with the [handover](handover/README.md).

- **Film:** a lift repairwoman, alone at night, gets an emergency call from herself, twenty minutes from now. One actor in two roles, two or three places, a little dialogue, 45 seconds.
- **Project:** `~/Movies/VS_Projects/floor_9`, opened in Linear.
- **Limits:** no paid video generation.
- **Size:** checked at 1440 × 900, with a glance at about 1000 px wide.

Weight: **High** loses work or blocks, **Medium** confuses or slows, **Low** is polish. "Code" means read in the code, not tried.

| Step | State |
|---|---|
| 1. New project | Reviewed |
| 2. Idea | Reviewed |
| 3. Look | Reviewed |
| 4. Story | Reviewed |
| 5. Script | Reviewed |
| 6. Cast and places | Reviewed |
| 7. Shots: plan, camera, frame, take | Reviewed: the shot view needs a new design |
| 8. Edit | On hold |
| 9. Export | On hold |

## Work list

One package at a time; each is reviewed before the next one starts. "Design first" means: a proposal or prototype to look at, then the building.

| Package | What it settles | Points | Way | State |
|---|---|---|---|---|
| A. Saving | False "Couldn't save", autosave going off, the flicker, lost questions; a press for every question | 2.1, 2.2, 2.3, 2.8, 2.10, 4.6, 5.15, save status 1 to 5 | Build | Built, waiting for review |
| B. Shot editor | One open 3D editor in place of the mode buttons; what Plan is for; walls; the open shot in the strip; "Next to do" goes | 7.3, 7.5, 7.12, 7.13, your points on step 7 | Design first | Design approved, slices 1 to 4 of 9 built; slices 3 and 4 wait for review |
| C. One way to start AI | Model, time so far and Cancel at every AI button; one image model for the project; one list, with what works on top; one way of waiting | 2.4, 3.4, 3.5, 3.10, 4.4, 5.8, 5.9, 6.3, 6.10, 6.11, 7.7, 7.8 | Design first | |
| D. Story | Structure and model before writing, retelling as a new variant, your own text in the list of alternatives | 4.1, 4.3, 4.5, 4.10, 4.12, 4.13 | Design first, mostly agreed | |
| E. Floating bar | Remove it; new places for Play, the partner and the useful part of "Left to do" | 2.5, 2.6, 4.2, 7.9 | Build, after a short proposal | |
| F. Cast | Everybody from the script, descriptions filled in, a look keeps the face, looks and versions apart, standard backdrop, all pictures at once | 5.1, 5.4, 6.1 to 6.9, 6.12 to 6.15 | 6.1 and 5.1 build; the rest design first | |
| G. Shots and frames | Time divided by content, missing video model said early, "Change this frame" (done with B, slice 3), offer of the detailed set | 7.1, 7.2, 7.4, 7.6, 7.10, 7.11, 7.14, Frame fields | Build, after a short proposal | |
| H. Scene AI | One assistant with your own words; findings one can act on | 5.3, 5.5 to 5.7, 5.11, 5.13, speaker as a link | Design first | |
| I. New project | One screen that lands in Linear | 1.1 to 1.11 | Design first; needs the list of all ways to start | |
| J. Look and small things | Reference pictures that know the idea; wording and polish | 2.7, 2.9, 2.11, 2.12, 3.1 to 3.3, 3.6 to 3.9, 3.11 to 3.13, 4.7 to 4.9, 4.11, 4.14, 4.15, 5.2, 5.10, 5.12, 5.14, 5.16 | Build | |

### A. Saving: what was done

- Calls that only ask a model or start a job no longer count as saves. They wait for earlier saves, so they see what was just typed, but no save waits for them, and stopping one is no error. This covers the seven AI calls, planning and building 3D sets, planning shots, making takes, exporting a motion and "Show in Finder".
- Not done as suggested: unknown calls still count as saves. The other way round, a forgotten one could lose work without a word. Instead a test lists every route and fails until a new one is sorted.
- Opening a word of the brief is no change any more.
- The label keeps "Saved" during an ordinary save. It says "Saving…" after two seconds, "Unsaved changes" only for what needs a button, and speaks at once when something failed.
- A failed save offers "Save again", or "What happened?" when there is nothing left to send. "Project changed elsewhere" is kept for real conflicts. The next edit saves again by itself.
- A question that comes back after you typed on is kept. It is not marked as older.
- "That is enough" is gone, and every question is asked with "Next question".

**Audit of the queue, left over:** starting pictures and cameras (`keyframes`, `assets/…/generations`, `images/generate`, `previs-batch`, `motion/prepare`) still counts as a save. They check the project's revision, and some save before they answer, so each needs its own look.

## 1. New project

Done: Projects page → New Project → typed the idea and the name → Start Writing. Also looked into Guided setup.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 1.1 | High | Closing New Project throws the typed idea away without asking. A draft is saved while typing, but × deletes it (`closeAndDiscard` in `NewProjectWizard.tsx`). It only survives a reload. | Keep the draft on close and offer it next time. |
| 1.2 | High | Guided setup has no way back to the short form. The only exit in sight, ×, closes everything and triggers 1.1. | Add Back on its first step. |
| 1.3 | Medium | Three ways to start (Blank Canvas, Guided setup, Start Writing) with nothing on screen saying how they differ. The sentence that explains two of them is only there for screen readers. | One main way; explain or fold away the others. |
| 1.4 | Medium | Guided setup opens with the same title and the same idea box again, now "1 / 7", plus Skip, "Skip setup / Create empty project" and Sharpen Idea. Linear then covers the same ground (idea, look, story). | Decide whether Guided setup still earns its place. |
| 1.5 | Medium | The save location is cut off just where the new folder's name starts. | Show the end of the path, or only the folder with the full path below. |
| 1.6 | Medium | The name suggested from the idea ("Night shift") does not reach the location shown, which stays on `untitled_video_project`. | Build both from the same name. |
| 1.7 | Medium | The film is set to 30 seconds without a word; the length first appears on the Idea page. "Production defaults" lists only shape and frame rate. | Show the length there too. |
| 1.8 | Low | The suggested name is grey placeholder text, so it looks like an example and not like the name the project will get. It is also just the first sentence of the idea. | Fill it in as real, editable text. |
| 1.9 | Low | The empty Projects page shows New Project and Open Folder twice, side by side, in two spellings ("New Project", "New project"), and still offers search, sort and view with nothing to sort. | One pair of buttons; hide the tools while empty. |
| 1.10 | Low | "Settings" on the Projects page is plain grey text left of the search field and reads like a label. | Move it to a corner, with an icon. |
| 1.11 | Low | At about 1000 px wide the Projects page loses the product's name and any title; the theme switch comes first. | Keep the name in the narrow header. |

Good: the project was open within about a second, the idea and name arrived intact, and the folder follows a name typed by hand.

Seen on arrival, to look at in step 2: the "Layouts on trial" panel covers Shots and Edit in the header (development only), and "Choose the look" is on screen twice.

### Your points

- **Redesign New Project.** The onboarding needs refining: one new project screen that always lands in Linear. This settles 1.3 and 1.4: Blank Canvas no longer opens the node canvas from here.
- **At the end of the walkthrough:** list all the different ways a project can be started, as input for that design.
- The other points above stand as noted.

## 2. Idea

Done: filled in the brief (eerie, 45 seconds, live action, mystery, short film, English), answered three questions from Sharpen idea (two picked, one written by hand), added context, and took one suggestion from the writing partner. Not tried: Add cover, a rule, a second idea.

The film now: the caller begs Mara to cut the main cable. Tomas, the night guard, is asleep in the other lift, and cutting it would drop his car. His lift starts to rise on its own, and she gets into the one beside it to reach his brake.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 2.1 | High | Pressing Stop while the next question loads turns saving off. The header says "Couldn't save" although nothing was lost, and from then on typed text is not saved by itself: the context was missing from the project file until ⌘S. Cause: `next-question` writes nothing but counts as a save (`isAuthoringWrite` in `api.ts`), so stopping it counts as a failed one. | Take it out of the save queue, as `keyframes/inputs` is, and check the other `writing/` routes. |
| 2.2 | High | "Review latest", the only help offered then, opens "Project changed elsewhere". That was not true, and it offers no way to save. ⌘S fixes it, but nothing says so. | Say what failed, and offer Save again. |
| 2.3 | Medium | Every answer starts the next question by itself, 17 to 21 seconds each on Antigravity. There is no sign of how many are useful, and stopping leads to 2.1. | Ask before the next one, or say when the idea is clear enough. |
| 2.4 | Medium | The model menu calls Antigravity, Codex and Claude "Local". The programs run here, but the text goes to their companies. Only Ollama stays on the computer. | Name them "Your subscription" or similar; keep "Local" for what stays here. |
| 2.5 | Medium | "Choose the look" is on screen twice, close together: in the bar at the foot and in the floating tools. | Hide it in the tools while the bar is in view. |
| 2.6 | Medium | "Left to do" already lists export problems at the idea stage: "Active Video cut has no placed clips", "No Script / Screenplay node yet". It also speaks of nodes, which Linear does not show. | Show export checks once there is something to export, in Linear's words. |
| 2.7 | Low | Answers show one at a time, so three cannot be compared. "More answers" only appears on the last one. | Show all three. The trial panel has other layouts to judge. |
| 2.8 | Low | "That is enough" only removes itself; Next question stays. | Close the questions, or drop the button. |
| 2.9 | Low | The writing partner marks its suggestion "notes", but the field is called "Additional context" on the page. | Use the field's name. |
| 2.10 | Low | Opening a word of the brief shows "Unsaved changes" before anything is changed. | Only once a value differs. |
| 2.11 | Low | The words of the brief change order as they are filled in, so the next one is no longer where it was. | Keep the order fixed. |
| 2.12 | Low | The "Layouts on trial" panel covers Shots and Edit in the header (development only). | Decide on a layout and remove it. |

Good: the brief as a sentence is quick to fill in and reads well. The questions and answers were sharp and built on each other, own answers included. The questions are sent the brief as well. The writing partner knew the premise and gave a usable opening picture.

### Your points

- **The floating bar may go.** "Choose the look" and "Left to do" are redundant there: the panel at the foot of the page already leads to the next step. "Left to do" is irrelevant this early, since of course there is no clip or script yet. Keep watching it in the later steps; if it shows no value there either, remove the whole bar. (Its third button, Ask AI, then needs another place.)
- **Find out why the save status flickers and why it showed an error.** See "Save status" below.
- **For later: what else uses the save queue?** Go through every call that changes a project and sort it into "saves something" and "only asks or starts a job". Six are known (below). To check first, because the server code shows no direct save in them: planning and building 3D sets (`built-places`, `/plan`, `/build`, `parts/…/rebuild`), the batches (`shot-plan-batch`, `previs-batch`, `take-batch`), `draft-identity`, and `motion/export`.
- **Drop "That is enough"; ask for every question.** An answer no longer loads the next question by itself: the writer always presses Next question. That removes the need for the button, and most of the waiting and stopping in 2.3 and 2.1.

### Save status: why it flickers and why it showed an error

Measured on the Idea page with a recorder on the label and on every request. Nothing was ever lost on the server; saving itself takes about 20 ms. The label and the order of work are the problem.

**1. AI calls are treated as saves.** Every change to a project goes through one queue, one at a time (`apiFetch`, `ProjectSaveState.enqueue`). A list of exceptions says which calls are not saves (`isAuthoringWrite` in `api.ts`), and a new call counts as a save unless somebody adds it. These six only ask a model and write nothing, yet are missing from the list: `writing/next-question`, `writing/review-answers`, `writing/story-part`, `writing/screenplay`, `writing/alternatives` and `ai/writing-partner`. `assets/…/draft-identity` looks the same. Four things follow:

- **The error.** Stopping such a call counts as a failed save. By the code, so does a model that fails or runs out of quota.
- **Autosave goes off.** After any failed save, editors stop saving by themselves until somebody presses ⌘S (`useHudDraft`).
- **Typing waits for the AI.** A sentence typed while a question loaded was saved only when the question came back: the queue was busy for 22.6 seconds. Closing the page in that time could lose it. The label says "Saving…" all along.
- **The wrong dialog.** An error that cannot be retried gets the button and the dialog of a conflict with another tab, "Project changed elsewhere" (`project-save-controls.tsx`).

**2. An open menu counts as unsaved.** `BriefSentence.tsx:214` reports a change as soon as a word is open. Opening Mood for three seconds and closing it showed "Unsaved changes" for three seconds; nothing was sent.

**3. The label shows every step of a normal save.** Each pause in typing gives: "Unsaved changes" for 0.75 s (the autosave delay), "Saving…" for 0.07 s, then "Saved". That is the flicker.

Also found: typing while a question loads throws the finished question away ("Your draft changed. Try again…"), after a wait of over 20 seconds.

**Suggested fix, in this order**

1. Take the AI calls out of the save queue. Better: turn the list round, so that only calls named as saves count as saves. Add a test that stops a question and then types.
2. Count the brief as changed only when a value differs.
3. Calm the label: keep "Saved" during a normal autosave, show "Saving…" only when it takes longer than about a second, and speak up only when saving failed.
4. Give a failed save its own words and a Save again button; keep "Project changed elsewhere" for real conflicts. Let autosave try again on the next edit.
5. Keep a question that arrives after a small edit, and mark it instead of dropping it.

## 3. Look

Done: kept the look the app had chosen (Moody Chiaroscuro), wrote look details and light, set grain, switched to Gritty 16mm and back, and made two reference images with ChatGPT through Codex. Not tried: upload, image link, taking colours from an image, a second look.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 3.1 | High | Reference images are made without the idea. Only the look and an empty story are sent, because Look comes before Story (`buildTreatmentImagePrompt`). The portrait shows a young woman in a coat, not Mara, in her 50s and in overalls. The lifts were luck: "worn steel and brass" was in my look details. | Send the premise, answers and context while there is no story. |
| 3.2 | High | The second image is always a close-up of a face, from a fixed list of six "moments". References go along with later frames and video, so a stranger's face may slip into Mara's. To check in the Frame step. | Make places, light and surfaces, no recognisable faces; or let the writer say what to show. |
| 3.3 | Medium | Generate has no field to say what the picture should show, and does not show the words it will send. They can only be read afterwards, by opening the image. | One line for "what to show", with the full text one click away. |
| 3.4 | Medium | The default is a paid model (Gemini, through the API key) with four images, and no cost is shown. | Show the cost beside Generate, or start with a model from a subscription. |
| 3.5 | Medium | The model list opens with two models that are not installed, greyed out, with setup instructions in developer words. The ones that work have names like "Default CLI Image Agent · ChatGPT (Codex CLI) Local". | Working models first, called "ChatGPT" and "Antigravity"; the rest behind "Set up more". |
| 3.6 | Medium | Pressing "Choose the look" picks one for you, without saying so or why. The choice fits, but it looks as if somebody had already decided. | Say "Suggested for an eerie mystery", with the others beside it. |
| 3.7 | Medium | Light, Grain and Haze say "Not set", though a preset brings its own (Moody Chiaroscuro: "motivated key light"). | Show the preset's value in grey, "From the look". |
| 3.8 | Medium | The examples all show the same man in the same rainy alley. That makes them easy to compare, but says little about a lift at night. The switch to the film's own pictures only appears once there are some, and has to be pressed. | Show the film's own pictures as soon as they arrive. |
| 3.9 | Low | With one of two images done, two more were still shown as loading: three tiles for two images. | Take one loading tile away for each finished image. |
| 3.10 | Low | Two images took 1 min 42 s, one after the other, with only a spinner. | Show "1 of 2" and the time so far; make them side by side where the model allows. |
| 3.11 | Low | "2 of 2 sent" does not say where to. The explanation is a tooltip with terms like "assets" and "keyframes". | "Used for frames and video", in the words of the other steps. |
| 3.12 | Low | The name of the look stands in the heading and again right below it. With the film's pictures open, the same two pictures are there twice, plus the large one. | Show each once. |
| 3.13 | Low | The prompt repeats itself ("Look: Feel: Eerie · Look: Moody Chiaroscuro"), and the image window has the heading "default". | Clean up the text; name the model. |

**The floating bar here:** still no use. It says "Start the story" where the panel at the foot says "Choose the story", two names for one step. It also covers the name of the last look. "Left to do" shows the same three things as before.

Good: switching looks is instant, brings its colours along and keeps your own words. The model and the number of images are remembered. The first picture is very good and fits the film.

### Your points

- The points above stand as noted.

## 4. Story

Done: removed the portrait from the look's references (3.2), pressed "Choose the story", read three suggested stories and took "Water on Nine", asked for other endings, changed the structure to a loop, and wrote the pace and the ending myself. Not tried: New story, duplicate, Ask AI on a selection, more stories.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 4.1 | High | "Suggest stories" on a finished story shows the first suggestion in place of mine: title, angle and all three parts. It looks as if my text was lost. It comes back with Hide, and a written story is only replaced after asking (Code). | Keep my story on the page until I point at a suggestion, and label it "Preview" with a way back. |
| 4.2 | High | The floating bar lies on "Keep mine", the button that turns down a suggested ending. | One more reason to remove the bar. |
| 4.3 | Medium | The story starts as "three acts", although the idea is plainly a loop: she calls herself. The suggestions were written for three acts too. Nothing says that the structure should be chosen first. | Suggest a structure from the idea, or let each suggested story bring its own. |
| 4.4 | Medium | "Choose the story" starts the model at once. It took over 31 seconds, with no word of which model is used and no way to change it there. | Name the model beside "Writing three…". |
| 4.5 | Medium | On arrival, the top of the suggestions card is cut off by the header, so the first story is out of sight. | Scroll to the start of the step. |
| 4.6 | Medium | "Saving…" stays on while Alternatives thinks: the same queue as in step 2, now seen here too. | Part of the save status fix. |
| 4.7 | Medium | One of three stories wakes Tomas, though the context says he never fully wakes. The context is sent (Code), so the model did not keep to it. | Treat the context as facts to keep. |
| 4.8 | Medium | The suggestions are kept in this browser only (Code). In another browser, or after clearing its data, they are gone. | Save them with the project. |
| 4.9 | Low | The three stories share the same opening and middle, and differ only in the ending. The list shows the opening, so they look alike. | Show what differs: the ending. |
| 4.10 | High | Changing the structure renames the parts and redraws the curve, but the text stays as it was, without a word. | Offer "Retell as a loop". |
| 4.11 | Low | The curve is a fixed drawing for each structure. It takes a quarter of the screen and says nothing about this story. | Smaller, or marked with this story's moments. |
| 4.12 | Low | An ending can be taken or turned down, not combined. "Use this" replaces the text. The best ending was half mine and half the third. | "Add to mine", or copy one sentence. |
| 4.13 | Low | "Suggest" on an empty part becomes "Alternatives" on a filled one, and "Alternatives" also stands in the bar over selected text. | One word for one thing. |
| 4.14 | Low | The example in Pace, "4–8s shots with 1.5s holds", reads like settings for a machine. | "Slow at first, then faster". |
| 4.15 | Low | The three suggested stories are missing from the project's record of model use, though Alternatives and the images are in it. The request does not say which project it is for (Code). | Send the project with the request. |

**The floating bar here:** worse than before. It covers a working button, and says "Start the script" where the panel at the foot says "Generate the script".

Good: the best step so far. The stories are well written and use the answers from Idea. They are shown right on the page, in blue, before anything is taken. Three short parts are easy to read and to edit, and the brief is one line that opens when needed.

### Your points

- **Waiting for stories is a bad experience.** The page opens empty, with the loader in a corner card. Either keep the loader on the button at the foot of Look and open Story when the stories are there, or show a full loading screen. (See 4.4, 4.5.)
- **Alternatives should include the current text.** Three options are shown in place, but to see your own again you have to leave the list. Make the current one an entry in the same list: "Yours, 1 of 4". This also replaces "Keep mine". (See 4.2, 4.12.)
- **Ask for the model wherever AI is called**, as Idea and Look do. In Story it is missing for the suggested stories and for Alternatives. Check every other step for the same. (See 4.4.)
- **The structure should shape the story.** Choosing another structure should lead to a story told that way, not only to new headings and a new curve. Confirmed: ask for three acts, get a story written in three acts. Today the structure is sent with a request for stories (Code), but the first request starts by itself with "three acts", before anyone can choose, and a later change only renames the "More stories" button to "Refresh for your changes". So: choose the structure first, then write. (Raises 4.10 from Low to High; see also 4.3.)
- **Ask for structure and model before writing.** Agreed: on the Story page, not in the footer of Look. The footer only opens it; an empty Story shows structure (with its curves), model and "Write three stories", and the wait happens in the same place. A new story starts there too.
- **Changing the structure later needs a better experience**: tell the user what it means, or open a new empty variant when a root setting is switched. Agreed direction: an empty story just switches. A written one asks: "This story is written in three acts. Retell it as a loop?" Retelling makes a new variant, already written, and leaves the old one alone; "Keep my text" changes only the structure. The same for the other root settings (length, genre, language). Feel and pace only get a small note, "changed since this was written". Details to be worked out after the walkthrough.
- The points above stand as noted.

## 5. Script

Done: generated the script (4 scenes, 22 lines), read it, ran "Check continuity" and "Shorten scene" on scene 4, and wrote one missing action into scene 3. Not tried: voices (hosted, may cost), Expand, Improve pacing, Deepen emotional delivery, Rewrite dialogue, the writing partner, moving or deleting scenes, a second script.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 5.1 | High | Tomas is in two scenes, but not in the cast. Only Mara, who speaks, and the three places were created. The name is not underlined, and selecting it offers no way to add him. | Add everybody the script introduces, with or without lines; offer "Add as a character" on a selected name. |
| 5.2 | Low | Nothing says how long the script runs. The film should take 45 seconds, and the writer is told so (Code), but 23 lines in four scenes look like more. | Show an estimate for each scene and for the film, against the 45 seconds. |
| 5.3 | High | Pressing "Scene AI" on a scene that is not selected does nothing but select it: the card rearranges and the button moves away from under the pointer. The bin comes up in the same row. | Keep the card's layout fixed; let the first press work. |
| 5.4 | Medium | Mara and the Mara on the phone look the same on the page: both lines say "MARA". Only a small note tells them apart, although one is dry and the other soaked. | Show "on the phone" beside the name (the script already knows the line is off screen); allow two looks of one person. |
| 5.5 | Medium | "Check continuity" finds real mistakes, but answers with a wall of text, with code words such as `characters`, and nothing to press. It is gone as soon as another tool runs. | A list of findings, each with "Show" and "Fix". |
| 5.6 | Medium | "Shorten scene" only shortens sentences. It cannot take out or merge lines (Code), so the scene stays about as long. | Let it cut lines, and say how many seconds are saved. |
| 5.7 | Medium | Changes from Scene AI can only be taken all together. | Take or leave each line. |
| 5.8 | Medium | Scene AI has no choice of model and no field for one's own wish. (Your point from step 4.) | Model and "What should change?" in the box. |
| 5.9 | Medium | "Generate the script" starts at once: no model, no time, no Cancel. "Writing the script" stands there twice. It took 25 seconds. | The same start as agreed for Story. |
| 5.10 | Medium | The paper has no scene headings. They stand in a column on the left that scrolls on its own, so beside scene 4 the headings of all four scenes are stacked. Scenes have no numbers there, though the cast column says "Scene 4". | Heading and number on the paper, where each scene starts. |
| 5.11 | Medium | Three places for AI: Scene AI, the bar over selected text, and the writing partner. It is not clear which does what. | One assistant that knows what is selected. |
| 5.12 | Low | "Make 2 voices" and an orange cost warning stand beside the scene before the text has even been read. | Offer voices once, at the end of the step. |
| 5.13 | Low | "Rewrite dialogue" is greyed out and asks for a line to be selected, but the box covers the page. | Leave it out here, or let one pick the line in the box. |
| 5.14 | Low | Scene goals in the left column are cut off in the middle of the sentence ("Mara boards her lift"). | One full line, or none. |
| 5.15 | Low | "Saving…" shows while Scene AI thinks: the same queue again. | Part of the save status fix. |
| 5.16 | Low | "Write it myself" still stands beside "Plan the shots", after a script exists. | "Plan them myself". |

**A mistake in the story, found by the check:** the caller warns Mara about pressing nine, but nobody pressed it. My own ending in step 4 had left it out. Nothing in Story pointed to it. Fixed by hand: a ninth button now glows, and Mara presses it.

**The floating bar here:** for the first time it holds something of its own: Play and the writing partner. "Left to do" and "Plan the shots" still repeat what the page says, and the bar still covers text. If it goes, Play and the partner need a place in the header.

Good: the script itself. It is tense, easy to film, keeps to the three places, uses the look's cold light, and closes the loop in one word: "Hello?". Writing in it is quick: Enter starts a new line, and its kind can be changed right there. Changes from Scene AI are shown as before and after.

### Your points

- **One way of waiting, everywhere.** Script has a full-screen loader, Story a card in the corner, Look small tiles. Agree on one pattern: where the loader stands, the model, the time so far, Cancel. (See 4.4, 5.9.)
- **Scene AI has to be rethought.** Nothing on the button says that it opens a box with six actions. There is no choice of model, and no way to refine a scene with one's own words. Much to fix here in general. (See 5.3, 5.5 to 5.8, 5.11, 5.13.)
- **The speaker of a line should be a link to the actor, not a text box**, or a dropdown, or something else. Open. Today it is a free text box with the browser's own list of names. Typing in it drops the link to the character, and when the script is saved, a name that is not known yet becomes a new character (Code, not tried: a typing mistake may do so too). Proposal: a chip with face and name; pressing it opens a list of the cast to type into, with "Add TOMAS as a new character" as its own entry, and "On the phone" and "Voice over" in the same place. (See 5.1, 5.4.)
- **Running time (5.2) is not a high priority**, and hard to estimate from a script. Lowered to Low. Speech can be counted in words; action cannot. A real figure comes with the shots. To check in Shots: whether the planned lengths add up to 45 seconds, and whether that is shown.
- The other points above stand as noted.

## 6. Cast and places

Done: added Tomas, described both people and all three places, made one picture of each and a second look, "Soaked", for Mara in scene 4. All pictures with ChatGPT, about 50 seconds each. Not tried: voices (hosted, may cost), the 3D set (belongs to Shots), uploading a picture, "AI refine", other angles, props, tags, "Also called", deleting a person.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 6.1 | High | A new look can turn into another person. I made "Soaked" for Mara in Image settings and got a different woman in different overalls. The app does link a new look to the first picture, but "Save changes" removes that link, and the picture cannot be made before saving (Code). The same wish in the small card ("What should change?") kept her face, her clothes and even the torch. | Always make a new look from the first picture. Fix the lost link. |
| 6.2 | High | New people and places come without a description, although the script says "50s, grey overalls" and "20s, security uniform", and describes the brass panel and the red handset. I wrote all five by hand. | Fill the descriptions from idea, script and look, to be corrected. |
| 6.3 | High | "Make picture" in the small card names no model and no cost. It would use Gemini, which is paid (Code). Choosing ChatGPT for one person does not carry over: I chose it again for each of the five. | One image model for the project, shown beside every such button. |
| 6.4 | High | Three screens for one person: the small card, "Edit everything", then "Image settings". The last speaks another language ("Core Description", "Variant Description / Delta", "Negative guards") and has to be saved by hand, while everything else saves itself. | One page for a person, in one language, that saves itself. |
| 6.5 | High | Five pictures meant opening five people, one after the other, with about eight clicks each. | "Make all missing pictures", with model and number. |
| 6.6 | Medium | Faces cannot be recognised. "Portrait" gives a full body, and the round and square thumbnails show the chest and cut off the head. | Crop thumbnails to the face; make a close-up as well. |
| 6.7 | Medium | The people do not look like one set: Mara stands before a cold grey wall, Tomas before warm, peeling plaster. Both were sent the same look. | The same plain backdrop and light for every person. |
| 6.8 | Medium | The red handset with the cut cord matters in three scenes, but nothing suggests it as a prop. The phone in the lift and the one in the corridor already look different. An empty Props list only says "Nothing matches." | Suggest props from the script; say what a prop is good for. |
| 6.9 | Medium | The cast column shows the scene the cursor is in, not the one on screen: "Scene 1" stands beside scene 4. "Add" then ticks "Also in scene 1" by itself, which was wrong for Tomas. | Follow what is on screen; tick the scenes that name the person. |
| 6.10 | Medium | The model list is almost as wide as the page. It starts with models that are not installed, with their setup instructions, and lists some twice. Look has a different list. | One list everywhere: what works first, the rest under "Set up more". |
| 6.11 | Medium | While a picture is being made, only its own button and the scene card say so. The list of all people and places does not, and no time is shown. | Show it on the person's tile, with the time. |
| 6.12 | Low | The list of looks for a scene has "Default" twice. | Name the first "Same as the default". |
| 6.13 | Low | A look made from the small card is named after the whole sentence and cut off: "Soaked through: wet hair stuck to her…". | A short name of one or two words. |
| 6.14 | Low | Odd texts: "Mara looks like this from scene 1 on. Already so.", "That touches 0 shots", and "Not seen in scene 1", which reads like information but is a button: it says that somebody is only heard there (Code). | "Used from scene 1 on"; "Only heard in scene 1", as a switch. |
| 6.15 | Low | The panel lies over the script, so the text about a person cannot be read while describing them. Without a picture, "LC" and "MR" do not say whether they are people or places. | Panel beside the script; icons until there is a picture. |

**The floating bar here:** nothing for this step. "Left to do" was not needed, and the open panel covers half of the bar.

Good: the pictures. The three places look like one film and hold every detail asked for: eight buttons and none above, the cut cord, two hoist drums, the small monitor. The "Soaked" look from the small card is convincing. Looks can be set scene by scene. A new name is linked in script and scene cards at once. Pictures go on being made after the panel is closed, several at a time.

### Your points

- **Standard backdrops.** Every person should stand before the same backdrop, in the same light, whatever the film's look is. The look then shapes the person and the clothes, not the wall behind them. To decide later: one fixed backdrop for the whole app, or a few to choose from per project. Places need none; props could use the same one. (See 6.7.)
- **Versions and looks are mixed up.** They should be two different things:
  - A **look** is how somebody appears in the story, such as "Soaked". It is chosen scene by scene.
  - A **version** is another try at the same look. One of them is in use, and the others are kept.

  Today there are only looks (Code). "Generate" and "Refine" in Image settings replace the picture, and the old one goes to the trash. Asking for several pictures at once adds each one as a look of its own, called "Variant 3", "Variant 4" and so on. "Try" in the small card always makes a new look, even for a small correction. The screens also say "look" and "variant" for the same thing. Proposal: versions inside each look, to step through and choose from, as frames and takes have them; "Try again" makes a version, "New look" makes a look, and the word "variant" goes away here. (See 6.1, 6.4, 6.13.)
- The other points above stand as noted.

## 7. Shots: plan, camera, frame, take

Done: planned the whole film (12 shots), made the 3D set of the lift car, and took shot 1.2, "Lifting Severed Handset", through Plan, Camera and Frame with ChatGPT for the picture. Looked at Take, made none. Not tried: takes (only you start paid video), the other eleven shots, sketches, drawing, setting a camera by hand, recording a move, light, the end frame, "Refine the shot list", variants.

Times: plan about 50 seconds, 3D set about 4 minutes, frame 77 seconds.

| # | Weight | Pain point | Idea |
|---|---|---|---|
| 7.1 | High | No video model is connected, and Take is a dead end: the list says "No model selected — choose a model" and holds nothing to choose. One learns it only after plan, set, camera and frame. | Say what is missing and link to the settings; say it early, on the board. |
| 7.2 | High | The running time is divided evenly: 45 seconds over four scenes, 11.25 each, whatever happens in them (Code). The long line on the phone needs 6.4 seconds by the app's own estimate, but its shot has 4.8. Only "Left to do" says so; the shot itself does not. | Divide by content: words spoken, silences, action. Show the warning on the shot. |
| 7.3 | High | "Use a simple move" on the camera put it outside the lift, behind a wall: the picture went grey. Undo brought it back. | Stay inside the set, or keep the place and only simplify the move. |
| 7.4 | High | A shot needs a 3D set and a camera before its first picture. "Make the 3D set, then 3 cameras" is the main button of a scene, and Frame stays grey until then. "No camera needed" stands small at the bottom. | Explain the two ways at the start: quick (straight to the frame) or exact (set and camera). |
| 7.5 | Medium | The camera did not follow the plan. The plan says "chest up, past the button panel"; the camera showed Mara from the knees up, cut off the phone, and had no panel to be seen. No warning. The finished frame showed panel and phone, so it in turn did not follow the camera. | Compare the camera with the plan and say what is missing. |
| 7.6 | Medium | "Timed into this take" lists every line of the scene, none ticked, not even "Hello?", which the plan gave to this shot. | Tick what belongs to the shot; fold the rest away. |
| 7.7 | Medium | Frame starts with Gemini again, the third place to ask for an image model. Its list cuts names off ("Default CLI Image Agent · Cha…"), and ChatGPT is said to run "on your own server", which is not so. | One image model for the project; plain names; "Included in your ChatGPT plan". |
| 7.8 | Medium | "Plan the shots" starts at once, for the whole film, without model or number of shots. | The same start as agreed for Story. |
| 7.9 | Medium | Right after planning, "Left to do" calls a scene and its Previs "stale: Script changed", although the shots were just made from that script. It also shows a code name, "Vun4RW-pnl-3". | Planning clears the mark; name the shot, "Scene 1, shot 3". |
| 7.10 | Medium | The total length of the film is not on the board, only the length of each scene. | "45 s of 45 s" beside the title. |
| 7.11 | Low | The film map opens a large preview as soon as the pointer rests on it. After "All shots" it covered scene 1 and its Play button. | A short delay; not right after a click elsewhere. |
| 7.12 | Low | The lens list shows "35 mm" and "35mm" side by side. The hint says "Slide to go closer" while there is no slider, because the camera follows a path. | One entry; a hint that fits. |
| 7.13 | Low | The diagram of scene 2, shot 1 shows Tomas standing beside Mara. He is only on the monitor. | Mark people who are seen on a screen. |
| 7.14 | Low | Words: "Previs", "panel", "stale", "Variants of the previs". | Plain words, one for each thing. |

**The floating bar here:** useful for the first time. "Left to do" finds things nothing else shows, above all the line that is too long for its shot. But such a warning belongs on the shot. The next step in the bar ("Set up 2 cameras") still repeats the button of the scene.

Checked from before: the planned lengths do add up to 45 seconds, but only because they are divided that way. No stranger's face from the look pictures slipped into the frame.

Good: the plan is that of a film-maker: it keeps screen directions, the cut cord and the torch in mind from shot to shot. The frame is excellent: Mara's face, torch, cord and eight buttons are right. The Frame panel shows what it is made from, the model and the cost, and the waiting card shows name, time, Cancel and "You can leave". These two should be the pattern for every AI button in the app. In the 3D view the handset even moves to Mara's ear. Undo works on a camera.

### Your points

**The shot view is the biggest worry of the whole walkthrough.** It needs a new design, not single fixes.

Plan

- **The diagram explains nothing about itself.** Who made it, and from what? It is drawn by code from the shot's plan; no AI and no cost (Code). It also shows things that Plan has no field for: the lens, the camera move ("handheld", also the zigzag line), the cut, and the arrows for walking and looking. The planner wrote them, and they can only be changed in Nodes (Code). Proposal: everything in the diagram can be seen and changed in Plan, or it is not drawn. Say "Drawn from your plan".
- **What is the user meant to do in Plan?** The screen does not say. Today one can check or change what we see, who is in it, where, the shot size, the seconds and the notes, and optionally make a sketch. Proposal: call it a check, "Is this the shot you want?", and make it skippable. To decide: does Plan need a step of its own, or is it a panel beside the picture?

Camera

- **"This camera follows a path of its own" hides all controls.** They only come after "Use a simple move", which throws the path away. They should always be there, with "Custom" as one of the values when the camera was placed by hand or follows a path. (See 7.3, 7.12.)
- **The buttons How close, Which side and How high are not intuitive.** It should be done live in the picture, with handles for moving and turning as in 3D programs. Nodes already has such handles (Code); the shot view does not use them.
- **The small map from above should not be needed to move the camera.** One should act in the picture itself. The map may stay for selecting things.
- **An open editor.** Selecting a light shows the light's controls, selecting a person or thing shows its own: move, turn, size, steps.
- **Stuck behind a wall.** One can end up looking at a wall, and has to guess how to get out. "Move it out" exists, but only for a camera that stands inside something solid (Code). When a wall is merely in between, the only offer is "Go to 0.0s".
- **Good, keep it:** the timeline with its marks for movement and people.

The rest of the room

- **The cards at the bottom do not show which shot is open.** The open one needs a clear frame, number and name.
- **"Next to do" should go.** In this view the user wants to work on one shot only.
- **Frame: "What should be different?" and "Leave out" are unclear.** They look as if they changed the frame on screen. They do not: a new frame is made from scratch, from camera, place, people and look, with these words added. The current frame is not sent (Code), so everything else may change too. "Leave out" names what must not appear. Proposal: two clear actions, "Change this frame" (sends the current frame and keeps the rest) and "Try another" (from scratch). "Leave out" goes into the same field or under "More".
- **The detailed 3D set is hidden in the location's page**, and it is unclear when one needs it. Proposal: cameras are always set up in the rough set, which is quick and enough for framing. Detail is of use later, so that surroundings look the same from shot to shot. Offer it once per location, when its cameras are approved and before the frames are made, with time and model, and always optional. The place for it is the note in Frame that already says "The set is rough, so surroundings may vary between shots."

**Proposed direction: one open editor for the shot**

1. **Two views of the same set.** "Through the camera" is the picture itself: drag to look, scroll to go closer, hold and drag to move. "In the set" is a free view around it, in which the camera is a thing with handles, like people and lights. Handles for the camera only make sense in the second view, because in the first one stands inside it.
2. **Select, then change.** Nothing selected means the camera. The panel on the right always belongs to what is selected.
3. **Shortcuts instead of modes.** Close-up, chest up, wide, eye level and so on become quick starting points in the camera's panel, with "Custom" once something was moved by hand.
4. **Walls.** In the set, walls between the viewer and the scene fade by themselves. Through the camera nothing is hidden in secret, because the frame is made from this view: the camera stops at walls, and if one is in the way there are two buttons, "Move in front of the wall" and "Take this wall out for this shot", as on a real film set.
5. **The timeline stays below,** with marks for camera, people and light.
6. **One shot at a time.** No "Next to do"; a clear strip of shots to change between them.

This replaces the earlier choice of one dial with six modes on the picture ("Hold the camera", 29 December). To be tried as a clickable prototype before anything is built. Open: how much of this a phone gets.

**Package B, prototype (2027-01-02):** `docs/prototypes/shot-editor`, two directions for the Camera step: A builds the set (camera, people and lights with handles), B composes the camera's picture directly.

**Chosen: A, with the camera's picture in the corner.** The user likes the timeline. Asked for: Plan back in view, the controls over the set as an icon bar, a full-width and better shot strip, a redesigned right panel. All four are in round 2 of the prototype.

**Round 3 (2027-01-02), open for review:** every action of today's shot view has a place, see [shot-view-inventory.md](shot-view-inventory.md). Plan, Camera, Frame and Take share one layout: picture, timeline, panel, strip. Gone: the film map, the "Next waiting" card, the extra press to set up the camera after the 3D set, and named positions of people.

**Plan step (2027-01-02), two designs open for review:** the user did not like the look of round 3, so the sections are refined one at a time. Plan comes first: A "Storyboard" and B "Lined script", in the same prototype. **Chosen: B.** The list of shots and scenes goes from the shot view, in every step, because it is too cluttered. Fields and reasons are in its `NOTES.md`.

**Camera step (2027-01-02):** two designs, **chosen: A, in the set**, with the camera's picture at the top right and words that open menus of pictures. Every field was then checked against the code: added, reduced and removed fields, and what the app still needs, are in the prototype's `NOTES.md`. Second look the same day: the panel shows only the selected element, every part of the set can be placed, resized, turned and hidden, and "Update the plan" takes over what the camera changed.

**Frame step (2027-01-02):** two designs, **chosen: A, "On the picture"**. The panel shows what belongs to the selected frame; a "New frame" tile ends each list. Fields and reasons are in the prototype's `NOTES.md`.

**Take step (2027-01-02):** two designs, **chosen: A, one take watched large**, with a time axis and notes at a moment. Fields and reasons are in the prototype's `NOTES.md`.

**Design for the real app (2027-01-02), for review:** [2027-01-02-shot-editor-design.md](superpowers/specs/2027-01-02-shot-editor-design.md), with the place of every control, what has to be built, and the order. Approved the same day. Built so far: shared frame and Plan, Other ways to film it, Frame. State and next steps: [handover](handover/README.md).
