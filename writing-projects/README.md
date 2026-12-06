# Writing projects

Novels and long essays as scenes in order. A panel (in the sidebar, a tab, or a phone screen) shows a project's scenes:
drag them to reorder, drag sideways or press Tab to nest one under another, rename in place, and add a new one from the
field at the bottom. It counts words per scene and per project, keeps writing sessions against a daily goal, and
compiles the scenes into one manuscript note through a workflow of steps.

## Coming from Longform

This plugin reads and writes [Longform](https://github.com/kevboh/longform)'s format, so nothing needs converting.
Every note with a `longform` frontmatter entry is a project: the same `scenes` list (nested lists for nesting),
`sceneFolder`, `ignoredFiles`, `sceneTemplate`, `title` and `draftTitle`. Reordering writes the list back in the shape
Longform writes it and leaves the rest of the note alone, so a vault can go back and forth.

Longform's settings carry over too: its compile workflows (`.obsidian/plugins/longform/data.json`) are used until a
workflow is saved here, and its scene template until this plugin's is set. The built-in steps have Longform's names
and options: strip frontmatter, remove comments, links, strikethroughs and checkboxes, prepend title (`$1`, `$2`,
`$3{#}`), concatenate, add frontmatter, and save as note. User script steps (JavaScript from the vault) don't run here:
a workflow with one says which step to replace.

To switch: turn this plugin on and open the vault. Right-click a folder for New writing project, or for Make writing
project from these notes on a folder of chapters.

## Thanks

Longform, by Kevin Barrett and its contributors, worked out this way of keeping a long piece in a vault: the index note,
the nested scene list, compile workflows. Its format and its documented behaviour are what this plugin follows. The
code here is our own (Longform is under its own license, not this repository's MIT), and the test vault is made up in
its format.

## Commands

- Open writing projects, Jump to writing project, Jump to scene
- Open next scene (⌥PageDown), Open previous scene (⌥PageUp), and the same at the scene's indent
- Indent scene, Unindent scene
- Compile writing project (⌘⌥E)
- New writing project, Start a new writing session

In the scene list: ↑ ↓ to move between scenes, Enter to open, ⌥↑ ⌥↓ to move one, Tab and ⇧Tab to nest, ← → to fold,
F2 to rename, ⌘Z and ⌘⇧Z to undo and redo.
