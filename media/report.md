# Stream P: the official plugins against today's app (hardening pass, 2026-12-05)

Branch to land: `pass/P-plugins-repo` (20 commits, at 118e8f4, rebased on the plugins repo's main 1e9355f). Nothing is
released, tagged or version-bumped. Tested against the app's main at 505b8f1da.

Every number comes from a made-up vault of 5,000 notes with 1,250 task lines, unless it says otherwise. Before and after
runs were taken in turns, and each figure is a median. Other jobs kept the machine busy, so the load average was between
2 and 35; each section says which runs it used.

Checks: `node test.ts` against the app's main says "All 39 plugins and the bundles pass". The typecheck finds no errors
in the plugins (24 remain inside the app's own files, listed under "What the app's side must fix").

## What broke against today's app, and why

At the start, 10 of 39 plugins failed their tests against the app's main.

- **Cursor, Hermes, OpenClaw and OpenCode crashed** (a 500 error) when reading usage or a session. The app changed
  `parseJson` in `core/agents.ts` (commit 0d0cf9e4c, 2026-11-13) so it now requires a schema, and these plugins call it
  without one. Each plugin now parses JSON with its own small helper, so it works on old and new apps alike.
- **Grok Bot** failed only because it reads through Cursor's plugin. It passes again with Cursor's fix.
- **The Agents, Life OS and Tab rail bundles** were missing two look settings the app added in 0.15.0 (`iconPickerEmoji`,
  `sidebarFoot`). The bundle check requires a bundle to state every look setting the app's own bundles set. Both are
  added, with the app's defaults.
- **Six plugins no longer typechecked** (Books, Dispatch, Kanban, Tasks, Periodic notes, Obsidian plugins). The app's API
  types got stricter: `ctx.api` returns `unknown`, op parameters are inferred from their schema, and sockets are the new
  multiplexed `ServedSocket`. Only types changed; the code behaves as before.
- **Page tabs:** the app can now draw a note for printing (a new `print` place for things drawn at a note's top). The
  views strip no longer prints.
- **Tests that broke without any plugin bug:**
  - Antigravity and Cursor had test data with fixed dates that has now expired.
  - App windows still expected the app's old wording for settings in docs.
  - A Dataview time limit was too tight for a busy machine.
  - Today's test ran this machine's real Claude Code (17.6 s), which broke the test's connection. It now runs with a
    home of its own and no claude on the path.
- **Obsidian plugins:** on Node 26, the server died when an Obsidian plugin left a file open (Node ends the process when
  garbage collection finds an open file handle). The bridge now closes a file handle the page lets go of. In the data
  check (made-up Obsidian vault, real community plugins), working plugins went from 3 of 19 to 17 of 19.
- **Notebook navigator:** a folder of over 2,000 notes showed previews for only some of them, because the server answers
  at most 2,000 paths per request. The list now asks in batches. In a 5,000-note folder, previews went from 3,210 to 5,000.
- **Browser checks (QA scripts):**
  - Several QA scripts only worked on a Mac (Meta keys, a hard-coded Mac Chrome path).
  - Some still expected the app's old screens: the tab menu now keeps file actions under "More file actions", File
    history was redesigned, and the status bar's buttons are now found by their tip.
  - These scripts are updated.

## Speed: what changed, with numbers

**Dataview: an edit no longer compares every file name, note by note.** After any change, each of the 5,000 notes
compared a 300 KB string of all file names with the one it was parsed with: equal content, but a new string every time.
Now the same names keep the same string, so the comparison is instant.
- Query time after an edit, table / task / list: 115 / 109 / 114 ms before, 27 / 23 / 22 ms after.
- 3 runs each, load 7–8.

**Git: saving a note git already shows as changed no longer runs git.**
- The Source control panel asked for git status about 600 ms after every save: 4 git processes each time.
- Status is now reused while every file saved since is already listed as changed or new and still there, git's own
  files (index, HEAD, its log, FETCH_HEAD, config) are unchanged, and the last full read is under 25 s old.
- New files, deletions, staging or committing outside the app, and the 30-second refresh all still run git. The plugin's
  test checks those four cases.
- Status request while typing: 140–333 ms before, 5–21 ms after (load 20–35, so expect noise).

**Style settings: YAML loads only for a snippet with settings.**
- The app's own section is now written out in code, and a test checks it reads the same as its YAML.
- Code loaded at start: 129.2 KB (39.3 KB compressed) before, 32.0 KB (9.4 KB) after.

**Tasks: a save that changes no task returns the last answer.**
- Answers are kept until any note's tasks change (a line, its text or its heading).
- Query time after an edit: 23.1 ms before, 15.0 ms after (3 runs, load 11–17).

**Dataview inline values stay shown while a save asks again.**
- Before, every save anywhere blanked each inline value to "…" until its answer came back.
- Frames showing "…" across 8 saves: 8 and 11 before, 0 and 0 after (sampled every frame).

**Notebook navigator: counting and sorting.**
- Each folder or tag's path is now worked out once, and each name once per sort.
- Work on every vault change, 3,183 notes:
  - Folder tree: 2.9 → 1.0 ms.
  - Tag tree: 1.9 → 1.3 ms.
  - Sort by title: 10.4 → 5.8 ms.
- 3 runs of 30, load about 2.

**Notebook navigator: dragging.** The list is drawn again only when what's dragged changes. Each move over 500 notes:
9.2 ms before, 6.8 ms after (6 runs each).

**Measured, not changed:**
- Today adds 165 KB to the app's first state load on a vault with 3 years of daily notes. Later loads are sent as
  changes only, so it isn't urgent.
- The server work for Tasks queries was already small: about 6 ms per query.

## Issue #40: Obsidian plugins' menu items (app issue #40)

Fixed for folders and files. Tested with the real Longform release, plus File Color, through Obsidian plugins on the
app's main:

- **Right-clicking a folder** shows "Create Longform Project" and File Color's "Set color". Clicking Longform's item
  opens its Create Project dialog with the multi-scene and single-scene choices.
- **Right-clicking a file** shows "Set color".
- **Right-clicking a selection of 3 files** showed no items from either plugin. Neither plugin adds items to that menu,
  so the selection menu is still unproven by a real plugin.

![The folder menu with Longform's item](longform-folder-menu.png)

## Proposal: export the list-order hook so the navigator draws only nearby rows

Worth doing for folders of 2,000 notes or more. This compares drawing every row (today) with drawing only the rows near
the screen (the windowed version from 2026-11-18), 5 runs each:

| Notes in folder | Open (ms) | Page elements | Memory (MB) | Worst 5% of frames while scrolling (ms) | Blocked time scrolling to the end (ms) | Typing delay, worst 5% (ms) |
|---|---|---|---|---|---|---|
| 500 | 85 → 31 | 3,180 → 709 | 20 → 17.9 | 16.8 → 16.7 | 0 → 0 | 21 → 19 |
| 2,000 | 176 → 40 | 10,680 → 713 | 25.5 → 18 | 33.4 → 16.8 | 92 → 0 | 26 → 19 |
| 5,000 | 562 → 39 | 25,679 → 713 | 33.4 → 18.2 | 117 → 16.8 | 47,587 → 0 | 37 → 19 |

At 500 notes it makes no difference. At 5,000, scrolling stalls and typing slows without it.

**Why it needs the app.** The app's selection (Select all, ⇧-click ranges) reads a list's order from the rows on
screen, `data-select-key` in `web/src/core/select.ts`. The windowed version broke selection for exactly that reason and
was reverted.

**What the app would add.** One optional field on `Selectable` in `web/src/core/select.ts`:
`order?: () => string[]`, the list's keys in order. Select all and ⇧-click would use it when it's given, and the rows on
screen otherwise. The navigator would pass
`useSelectable(ID, { menu, noun, order: () => shown.map((n) => n.path) })` and draw only the rows near the screen again.

## What the app's side must fix, by file

- **`core/agents.ts`:** `parseJson` (commit 0d0cf9e4c) now requires a schema. That broke four published plugins on the
  app's 0.15.0 release, Nightly and main. It should accept a call with no schema again (and return the parsed value), so
  plugins already installed work.
- **`core/vaultplugins.ts` (around line 240):** CSS imported only by a lazily loaded part of a plugin is put into the start
  bundle. Excalidraw's 249 KB stylesheet is added at every start, even with no drawing open: 18.5 ms of the page's time.
  CSS should load with the part that imports it.
- **`web/src/App.tsx:426`:** on Windows and Linux, "Navigate forward" is Alt+→, and it takes the key before the editor.
  So Org's demote heading (Alt+→, as in Emacs) never runs. Seen on Linux; Windows still needs a check.
- **`plugins/core/claude-code`:** the plan limits block runs the claude program on first draw. On this machine the Today
  page (`vau today`) took 17.6 s.
- **`core/htmlmd.ts`, `web/src/core/mock.ts`:** 24 type errors show in these app files when the plugins repo typechecks
  against the app's main.
- **`web/src/core/select.ts`:** the `order` field above, for the navigator proposal.

## Which plugins need a release, and how urgent

**Urgent: Cursor 1.0.1, Hermes 1.0.1, OpenClaw 1.0.1 and OpenCode 1.2.1.**
- Their released versions call `parseJson` without a schema. I checked the released tags.
- The app's 0.15.0 release already requires a schema, checked in its source. So the released versions crash on the
  stable 0.15.0, on Nightly and on main, not only on main:
  - Cursor: usage and the plan.
  - Hermes, OpenCode: a session's conversation.
  - OpenClaw: usage, sessions and what's running.
- The fix is on the branch. They need a version bump and a tag once it lands.
- Grok Bot needs no release of its own: Cursor's release fixes it.

**Soon: Obsidian plugins.** Its server dies on Node 26 when an Obsidian plugin leaves a file open.

**Whenever convenient:**
- Speed or smaller fixes, nothing broken: Dataview, Git, Tasks, Style settings, Notebook navigator, Page tabs.
- Bundles have no versions: the directory needs rebuilding (see below).

**No release needed:** Books, Dispatch, Kanban and Periodic notes. Their changes are types only. Periodic notes' change
is in its QA script.

## For the lander

- **Order:** land `pass/P-plugins-repo` as is, after rebasing on the plugins repo's main. It is one stream with no order
  inside it. It was rebased on main 1e9355f (Writing projects), which it doesn't touch.
- **App version:** no plugin needs a particular commit of the app. Every change runs on the app's 0.15.0 as well as main:
  - Each plugin's own JSON helper works on any app.
  - `useDrag` with a selector is in the app since before 0.15.0.
  - The `print` place is new, and older apps simply never pass it.
- **The checks need the app's main:** run them against main at 505b8f1da or later. The tests and QA scripts now expect
  main's docs wording, the redesigned File history and the tab menu's submenu. The checkout `../vaultite` on the mini PC
  was stale (87ec71d77), so point `VAULTITE_APP` at a fresh worktree of the app's origin/main.
- **Bundles changed** (Agents, Life OS, Tab rail). The repo's rules say: after pushing, rebuild the directory with
  `GITHUB_TOKEN=$(gh auth token) node ../vaultite/tools/plugin-index.ts --listed directory/listed.json --blocked directory/blocked.json --out directory/index.json`,
  then commit and push. Without that, Browse shows the old bundles until the daily index runs. No release or tag is part
  of this branch.
- **Browser checks:**
  - Passing on Linux: Tasks, Dataview, Kanban, Templater, Git, Quick add, Icons, Style settings, Excalidraw, Admonition,
    Page tabs, Health, Lessons, Logseq, Now playing.
  - Need a Mac run (the editor's own Mac shortcuts): Outliner, Advanced tables and Org.
  - Need the desktop app: App windows and Dock icon.
  - Not run: Remote save, cut off by a server restart. Dispatch needs real coding agents.

## Needs a real device

- A Mac: the QA runs for Outliner, Advanced tables and Org, and the desktop QA for App windows and Dock icon.
- Windows: Org's Alt+→ against the app's "Navigate forward".
- Nothing here needs the iPhone.
