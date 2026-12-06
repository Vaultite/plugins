// Writing projects in the app: the panel (sidebar, tab, phone), New writing project on a folder's menu, a status bar
// count, commands to move between scenes and compile, and the background that keeps the projects and says when a goal is met.
import { useEffect } from "react"
import { Feather } from "lucide-react"
import {
  choose, currentFile, definePlugin, getStore, isViewOpen, notify, op, openFile, openView, useDesktop, useFocusedFile, useLive, type OpenFile,
} from "@vaultite"
import { indentScene, neighbour } from "./model"
import { compileProject, newProject, WritingPanel } from "./Panel"
import { progress } from "./sessions"
import { current, data, fmt, ID, projectOf, refresh, run, select, setScenes, version, type Data } from "./state"

/** Keeps the projects as the server says, again whenever notes change; and says once when the session's goal is met. */
function Keeper() {
  const v = version.use()
  const { data: d } = useLive<Data>(ID, v, true)
  useEffect(() => { if (d) data.set(d) }, [d])
  const { path } = useFocusedFile()
  useEffect(() => {
    const at = projectOf(path)
    if (at) select(at.project.path)
  }, [path, !!d]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!d?.session || !d.settings.notifyOnGoal || d.settings.sessionGoal <= 0) return
    const scope = d.settings.applyGoalTo, p = current(d)
    const paths = scope === "project" && p ? (p.format === "single" ? [p.path] : p.scenes.map((s) => s.path)) : scope === "note" ? [path] : []
    const done = progress({ ...d.session, base: {} }, scope, paths), key = `${d.session.start}:${scope}:${scope === "all" ? "" : scope === "project" ? p?.path : path}`
    if (done >= d.settings.sessionGoal && !met.has(key) && seen.has(key)) notify(`Session goal met: ${fmt(done)} words`)
    if (done >= d.settings.sessionGoal) met.add(key)
    seen.add(key)
  }, [d, path])
  return null
}
const met = new Set<string>(), seen = new Set<string>()

/** The focused file as a scene of its project. */
const here = () => { const at = projectOf(currentFile()); return at && at.scene >= 0 ? at : null }
function go(dir: -1 | 1, same: boolean) {
  const at = here()
  if (!at) return
  const j = neighbour(at.project.scenes, at.scene, dir, same)
  if (j < 0) return notify(dir > 0 ? "This is the last scene" : "This is the first scene")
  openFile(at.project.scenes[j].path)
}

function View() {
  const desktop = useDesktop(), { path } = useFocusedFile()
  return <WritingPanel mode={desktop ? "tab" : "phone"} file={path} />
}

/** The status bar: the open scene's words and its project's. */
function Count({ file }: { file: OpenFile }) {
  const d = data.use()
  const at = projectOf(file.path, d ?? undefined)
  if (!d?.settings.statusBar || !at) return null
  const scene = at.scene >= 0 ? at.project.scenes[at.scene].words : null
  return (
    <button type="button" onClick={() => { select(at.project.path); openView(ID, { newTab: !isViewOpen(ID) }) }} data-writing-count
      data-tip={`${at.project.title}: ${fmt(at.project.words)} words`} className="cursor-pointer tabular-nums hover:text-foreground">
      {scene !== null ? `${fmt(scene)} / ${fmt(at.project.words)} words` : `${fmt(at.project.words)} words in project`}
    </button>
  )
}

export default definePlugin({
  sidebar: {
    writing: { title: "Writing", sort: 42, view: ID, flyout: { icon: Feather, width: 320 }, names: ["writing projects", "scenes", "longform", "manuscript"],
      render: ({ open, file }) => (open ? <WritingPanel mode="panel" file={file} /> : null) },
  },
  views: { [ID]: { icon: Feather, title: () => "Writing", render: () => <View /> } },
  status: { count: { title: "Project word count", sort: 20, render: (file) => <Count file={file} /> } },
  folderMenu: (folder) => [
    { label: "New writing project…", icon: Feather, run: () => newProject(folder) },
    ...(getStore()?.files.files.some((f) => f.path.startsWith(`${folder}/`) && !f.path.slice(folder.length + 1).includes("/") && f.path.endsWith(".md"))
      && !data.get()?.projects.some((p) => p.path.startsWith(`${folder}/`) && !p.path.slice(folder.length + 1).includes("/"))
      ? [{ label: "Make writing project from these notes", icon: Feather, run: async () => {
        const r = await run<{ path: string; scenes: number }>("convert", { folder }, "Couldn't make the project")
        if (r) { select(r.path); notify(`${r.scenes} notes are its scenes, in name order`); openView(ID, { newTab: !isViewOpen(ID) }) }
      } }]
      : []),
  ],
  onMove: (from, to) => {
    // (a scene renamed in the file tree: its project's list follows; ops follow on the server)
    if (to && from.endsWith(".md") && projectOf(from)) void op(`${ID}.follow`, { from, to }).then(refresh, () => {})
  },
  commands: [
    { id: `${ID}:open`, name: "Open writing projects", run: () => openView(ID, { newTab: !isViewOpen(ID) }), icon: Feather, label: "Writing" },
    { id: `${ID}:new`, name: "New writing project", run: () => newProject(""), icon: Feather },
    { id: `${ID}:jump-project`, name: "Jump to writing project", when: () => !!data.get()?.projects.length, run: () => {
      const d = data.get()!
      choose({ title: "Jump to writing project", placeholder: "Project…", current: current()?.path,
        items: d.projects.map((p) => ({ id: p.path, label: p.title, detail: [p.draftTitle, `${fmt(p.words)} words`].filter(Boolean).join(" · "), icon: Feather })),
        onPick: (it) => { select(it.id); openView(ID, { newTab: !isViewOpen(ID) }) } })
    } },
    { id: `${ID}:jump-scene`, name: "Jump to scene", when: () => current()?.format === "scenes" && !!current()?.scenes.length, run: () => {
      const p = current()!
      choose({ title: `Scenes of ${p.title}`, placeholder: "Scene…", current: p.scenes.find((s) => s.path === currentFile())?.path,
        items: p.scenes.filter((s) => s.exists).map((s) => ({ id: s.path, label: `${" ".repeat(s.indent)}${s.title}`, detail: `${s.number} · ${fmt(s.words)} words` })),
        onPick: (it, how) => openFile(it.id, { newTab: how.mod }) })
    } },
    { id: `${ID}:next`, name: "Open next scene", keys: ["Alt+PageDown"], when: () => !!here(), run: () => go(1, false) },
    { id: `${ID}:previous`, name: "Open previous scene", keys: ["Alt+PageUp"], when: () => !!here(), run: () => go(-1, false) },
    { id: `${ID}:next-same`, name: "Open next scene at this indent", when: () => !!here(), run: () => go(1, true) },
    { id: `${ID}:previous-same`, name: "Open previous scene at this indent", when: () => !!here(), run: () => go(-1, true) },
    { id: `${ID}:indent`, name: "Indent scene", when: () => !!here(), run: () => { const at = here()!; void setScenes(at.project, indentScene(at.project.scenes, at.scene, 1)) } },
    { id: `${ID}:unindent`, name: "Unindent scene", when: () => !!here() && here()!.project.scenes[here()!.scene].indent > 0,
      run: () => { const at = here()!; void setScenes(at.project, indentScene(at.project.scenes, at.scene, -1)) } },
    { id: `${ID}:compile`, name: "Compile writing project", keys: ["Mod+Alt+E"], when: () => !!current(), run: () => void compileProject(current()!) },
    { id: `${ID}:session`, name: "Start a new writing session", run: () => void run("session.new", {}, "Couldn't start a session").then((r) => r && notify("A new writing session started")) },
  ],
  background: () => <Keeper />,
})
