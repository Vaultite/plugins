## Writing projects
A writing project is Longform's format (github.com/kevboh/longform), so a vault that used it opens as it is. Its root is
an index note whose frontmatter has a `longform` entry:

    ---
    longform:
      format: scenes
      title: The Lighthouse Keeper
      draftTitle: Draft 2
      workflow: Default Workflow
      sceneFolder: /
      scenes:
        - Arrival
        - - The lamp room
          - Night watch
        - Storm
      sceneTemplate: Templates/Scene.md
      ignoredFiles:
        - "*-notes"
        - manuscript
    status: drafting
    ---

- `format`: `scenes` (many notes, in order) or `single` (the index note is the whole piece).
- `title`: the project's title; unset, the note's name. Projects with the same title are drafts of one project,
  told apart by `draftTitle`.
- `sceneFolder`: where the scenes are, from the index note's folder (`/`: beside it). Each scene is a note there, named
  as listed (without `.md`).
- `scenes`: the order. A nested list is one level in: The lamp room and Night watch are under Arrival.
- `ignoredFiles`: notes in the scene folder that aren't scenes (`*` any run of characters, `?` one).
- `workflow`: the compile workflow it used last. Workflows live in the plugin's `workflows.json`, or Longform's settings
  until one is saved here.

Change projects with the ops, not by hand: `writing_projects_list` reads them, `writing_projects_scene_new` adds a
scene (its note too), `writing_projects_scene_move` moves or indents one, `writing_projects_scene_rename` renames one
(links follow), `writing_projects_compile` makes the manuscript note. Other frontmatter keys and the index note's text
are left as they are.
