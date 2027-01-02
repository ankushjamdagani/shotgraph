# Review instructions (used for slice 3)

> Before the run, put the diff and the brief into `.tmp-e2e/` (ignored by git), because agy may only read inside the repo. Delete both afterwards. Change the numbered list to fit the slice.

Review one change. Do not edit, create or delete any file. The change is in .tmp-e2e/slice3.diff and what it has to do is in .tmp-e2e/slice3-brief.md. The code in this folder already contains it. Read AGENTS.md for the rules of the repo.

Read files with your file tools. If you need the shell, only: grep, rg, ls, cat, sed -n, head, tail, wc, git diff, git show, git status. One plain command per call, no pipes, no && and no tests: any other command ends your run.

Look for real faults, and check each against the code before you report it:
1. Several jobs at once: polling, resume after reload, one failing or cancelled, Try again making only the missing ones, which frame becomes the working one, a shot changed or closed meanwhile.
2. Changing a frame: what is sent (frame first, marked copy second, limit 1), validation, the temporary file in every ending, freshness inherited from the parent (fresh, old, imported), all readers of source/refinement/madeFrom/promptHash.
3. framePictures: new roles, order, limits, and that neither path enters promptHash; other callers unchanged.
4. Words and notes: dropped or kept at the right time, never shown on another shot or frame; the Nodes workspace (ShotFramesPanel) still right.
5. Selection in the screen: exactly one pressed tile, New frame, leaving and coming back, approving the right frames.
6. Keys and accessibility: arrows in pins and the compare line must not change the shot, Escape order, names, focus after adding a note, 44 px on a phone, touch dragging.
7. What the brief asks for and is missing, and tests that would pass although the feature is broken.

Report only what you verified, most serious first: file:line, what goes wrong with which steps, and the smallest fix. Say so if a group is clean. No praise, no style remarks.
