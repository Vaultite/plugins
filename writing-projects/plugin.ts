// Writing projects on the server: every note with a `longform` entry (Longform's format) as a project, its scenes'
// word counts, writing sessions, and the ops the panel and agents change projects with. Writes keep Longform's shape.
import fs from "node:fs"
import { OpError, Plugin, type OpCtx } from "@vaultite/core/plugins.ts"
import { setPropertyText } from "@vaultite/core/vault.ts"
import { DEFAULT_WORKFLOWS, inputsOf, runWorkflow, STEPS, type Workflow } from "./compile.ts"
import {
  dirOf, entryOf, indentScene, insertScene, joinPath, moveScenes, nameProblem, naturalCompare, numberScenes, parseProject, renameScene,
  sceneFolderOf, scenePath, stem, subtreeEnd, unknownFiles, withEntry, type Format, type Project, type Scene,
} from "./model.ts"
import { baseline, moved, newSession, tick, type Session } from "./sessions.ts"
import { countWords } from "./words.ts"

export const plugin = new Plugin(import.meta.url)
const v = () => plugin.vault
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>

const hidden = (p: string) => p.startsWith(".") || p.includes("/.")
const textOf = (p: string): string | null => {
  const e = v().entries.get(p)
  if (!e) return null
  if (typeof e.text === "string") return e.text
  try { return fs.readFileSync(v().abs(p), "utf8") } catch { return null }
}

/** Every project in the vault, by its index note's path. */
export function projects(): Project[] {
  const out: Project[] = []
  for (const [path, e] of v().entries) {
    if (hidden(path) || !e.fm || !e.fm.longform) continue
    const p = parseProject(path, e.fm.longform)
    if (p) out.push(p)
  }
  return out.sort((a, b) => naturalCompare(a.title, b.title) || (a.draftTitle ?? "").localeCompare(b.draftTitle ?? "") || a.path.localeCompare(b.path))
}
function project(path: string): Project {
  const p = projects().find((x) => x.path === path || x.path === `${path}.md`)
  if (!p) throw new OpError(`${path} isn't a writing project (a note with a longform entry): writing-projects.list lists them`, 404)
  return p
}

const counted = new Map<string, { text: string; n: number }>()
function words(path: string) {
  const text = textOf(path)
  if (text === null) return 0
  const c = counted.get(path)
  if (c?.text === text) return c.n
  const n = countWords(text)
  counted.set(path, { text, n })
  return n
}
/** The notes of a project whose words count: its scenes that are there, or its one note. */
const notesOf = (p: Project) => (p.format === "single" ? [p.path] : p.scenes.map((s) => scenePath(p, s.title)).filter((x) => v().entries.has(x)))
const namesIn = (folder: string) => [...v().entries.keys()].filter((k) => dirOf(k) === folder && /\.md$/i.test(k)).map(stem)

/** A project as the panel shows it. */
function view(p: Project) {
  const numbers = numberScenes(p.scenes)
  const scenes = p.scenes.map((s, i) => {
    const path = scenePath(p, s.title), exists = v().entries.has(path)
    return { ...s, path, exists, words: exists ? words(path) : 0, number: numbers[i].join(".") }
  })
  return {
    path: p.path, title: p.title, draftTitle: p.draftTitle, format: p.format, workflow: p.workflow, sceneFolder: p.sceneFolder,
    folder: p.format === "scenes" ? sceneFolderOf(p) : dirOf(p.path), sceneTemplate: p.sceneTemplate, ignoredFiles: p.ignoredFiles, scenes,
    unknown: p.format === "scenes" ? unknownFiles(p, namesIn(sceneFolderOf(p))) : [],
    words: p.format === "single" ? words(p.path) : scenes.reduce((a, s) => a + s.words, 0),
  }
}

// ---------- settings: this plugin's, and what Longform's own settings had (its workflows, its scene template)

const longformData = (): Obj => {
  try { return JSON.parse(fs.readFileSync(v().abs(".obsidian/plugins/longform/data.json"), "utf8")) ?? {} } catch { return {} }
}
export function config() {
  const s = plugin.settings({}) as Obj
  const num = (x: unknown, d: number) => (typeof x === "number" && x >= 0 ? x : d)
  return {
    sessionGoal: num(s.sessionGoal, 500), applyGoalTo: (["all", "project", "note"].includes(s.applyGoalTo) ? s.applyGoalTo : "all") as "all" | "project" | "note",
    newEachDay: s.startNewSessionEachDay !== false, countDeletions: s.countDeletionsForGoal === true, notifyOnGoal: s.notifyOnGoal !== false,
    keep: Math.max(1, num(s.keepSessionCount, 30)), statusBar: s.showWordCountInStatusBar !== false, numberScenes: s.numberScenes === true,
    sceneTemplate: (typeof s.sceneTemplate === "string" && s.sceneTemplate.trim()) || (typeof longformData().sceneTemplate === "string" && longformData().sceneTemplate) || null,
    writeProperty: s.writeProperty === true,
  }
}
export function workflows(): Record<string, Workflow> {
  const own = (plugin.settings({}, "workflows") as Obj).workflows
  if (own && typeof own === "object") return own
  const lf = longformData().workflows
  return lf && typeof lf === "object" && Object.keys(lf).length ? lf : DEFAULT_WORKFLOWS
}

// ---------- sessions: kept off the vault, the same on each machine serving it

const sessions = (): Session[] => plugin.kept("sessions", []) as Session[]
function counts() {
  const out: Record<string, number> = {}
  for (const p of projects()) for (const n of notesOf(p)) out[n] = words(n)
  return out
}
function tickSessions() {
  const c = config(), next = tick(sessions(), counts(), new Date(), { newEachDay: c.newEachDay, countDeletions: c.countDeletions, keep: c.keep },
    (p) => v().entries.get(p)?.stat?.born)
  if (JSON.stringify(next[0]) !== JSON.stringify(sessions()[0]) || next.length !== sessions().length) plugin.keep("sessions", next, { shared: true })
  return next
}
plugin.onChange(() => { try { tickSessions() } catch { /* (counted again on the next change) */ } })

plugin.route("GET", "writing-projects", () => {
  const list = projects(), s = tickSessions()
  return {
    projects: list.map(view), settings: config(), workflows: workflows(),
    steps: STEPS.map(({ run: _run, ...d }) => d),
    session: s[0] ? { start: s[0].start, day: s[0].day, total: s[0].total, written: s[0].written } : null,
    history: s.slice(0, 14).map((x) => ({ day: x.day, start: x.start, total: x.total })),
  }
})

// ---------- writing

async function save(ctx: OpCtx, path: string, change: (p: Project, text: string) => Project | null) {
  const text = textOf(path)
  if (text === null) throw new OpError(`${path} isn't there`, 404)
  const p = project(path), next = change(p, text)
  if (!next) return p
  const out = withEntry(text, entryOf(next))
  if (out !== text) await ctx.api("PUT", "file", { path, text: out, base: text })
  if (next.format === "scenes" && config().writeProperty) await writeOrder(ctx, next)
  return next
}

/** Longform's "write scene numbers" setting: each scene's longform-order and longform-number in its frontmatter. */
async function writeOrder(ctx: OpCtx, p: Project) {
  const numbers = numberScenes(p.scenes)
  for (const [i, s] of p.scenes.entries()) {
    const path = scenePath(p, s.title), text = textOf(path)
    if (text === null) continue
    const fm: Obj = v().entries.get(path)?.fm ?? {}
    if (fm["longform-order"] === i && fm["longform-number"] === numbers[i].join(".")) continue
    let out: string | null = setPropertyText(text, "longform-order", i)
    out = out && setPropertyText(out, "longform-number", numbers[i].join("."))
    if (out && out !== text) await ctx.api("PUT", "file", { path, text: out, base: text })
  }
}

const sceneIndex = (p: Project, scene: string) => {
  const i = p.scenes.findIndex((s) => s.title === scene || s.title === stem(scene))
  if (i < 0) throw new OpError(`${p.title} has no scene "${scene}": its scenes are ${p.scenes.map((s) => s.title).join(", ") || "none yet"}`, 404)
  return i
}
const checkName = (name: string) => { const why = nameProblem(name); if (why) throw new OpError(`${why} (${name})`); return name.trim() }

/** A new note's text: the project's or the settings' scene template (Templates' way: {{title}}, {{date}}), else empty. */
async function templated(template: string | null, title: string, path: string) {
  if (!template) return ""
  const dir = await plugin.ask("templates:folder", "Templates")
  const t = [template, `${template}.md`, `${dir}/${template}`, `${dir}/${template}.md`].map((x) => joinPath(x)).find((x) => /\.md$/i.test(x) && v().entries.has(x))
  if (!t) throw new OpError(`There's no scene template ${template}: fix the project's sceneTemplate or the Scene template setting`)
  const body = textOf(t) ?? ""
  const filled = plugin.peer("templates")?.exports.fill?.(body, title) ?? body.replace(/\{\{\s*title\s*\}\}/gi, title)
  const r = await plugin.ask("template:expand", { text: filled, path }, { text: filled, template: t, path, mode: "new" })
  return r?.text ?? filled
}

const PROJECT = { type: "string" as const, format: "path", required: true, description: "the project's index note (Novels/Lighthouse/Index.md): writing-projects.list lists them" }
const SCENE = { type: "string" as const, required: true, description: "the scene's name (its note's name without .md)" }
type View = ReturnType<typeof view>
const listText = (p: View) => [
  `# ${p.title}${p.draftTitle ? ` (${p.draftTitle})` : ""} · ${p.words.toLocaleString("en")} words · ${p.path}`,
  ...p.scenes.map((s) => `${"  ".repeat(s.indent)}- ${s.number} ${s.title}${s.exists ? ` (${s.words.toLocaleString("en")})` : " (missing)"}`),
  ...(p.unknown.length ? [`Not in the project yet: ${p.unknown.join(", ")}`] : []),
].join("\n")

plugin.op({
  id: "writing-projects.list", cli: "writing list", mcp: true, kind: "read",
  summary: "The vault's writing projects (Longform's format): each one's scenes in order, nested, with word counts.",
  params: { project: { ...PROJECT, required: false, description: "only this project (its index note)" } },
  args: ["project"],
  run: (p) => (p.project ? [view(project(p.project))] : projects().map(view)),
  text: (r: View[]) => (r.length ? r.map(listText).join("\n\n") : "_No writing projects: writing-projects.create makes one._"),
})

plugin.op({
  id: "writing-projects.create", cli: "writing new", mcp: true, kind: "write",
  summary: "A new writing project: a folder with an index note listing scenes (scenes), or one note (single).",
  help: `Makes a project as Longform does. scenes: <folder>/<title>/Index.md, whose scenes are the notes beside it.
single: <folder>/<title>.md, the whole piece in one note.

  vau writing new "The Lighthouse" --folder Writing
  vau writing new "On walking" --format single`,
  params: {
    title: { type: "string", required: true, description: "the project's title" },
    folder: { type: "string", description: "the folder it goes in (default the vault's top)" },
    format: { type: "string", enum: ["scenes", "single"], description: "scenes (default): many notes in order; single: one note" },
  },
  args: ["title"],
  run: async (o, ctx) => {
    const title = checkName(String(o.title)), folder = joinPath(String(o.folder ?? "")), format: Format = o.format === "single" ? "single" : "scenes"
    const path = format === "scenes" ? joinPath(folder, title, "Index.md") : joinPath(folder, `${title}.md`)
    if (v().entries.has(path) || (format === "scenes" && namesIn(joinPath(folder, title)).length)) throw new OpError(`${format === "scenes" ? joinPath(folder, title) : path} is there already: pick another title`, 409)
    const p: Project = { path, format, title, titleInFrontmatter: format === "scenes", draftTitle: null, workflow: null, sceneFolder: "/", scenes: [],
      ignoredFiles: [], sceneTemplate: null, extra: {} }
    await ctx.api("POST", "file", { path, text: withEntry("", entryOf(p)) })
    return { path, title, format }
  },
  text: (r) => `Made ${r.path}`,
  did: (o) => ({ action: "create", text: `New writing project ${o.title}` }),
})

plugin.op({
  id: "writing-projects.convert", cli: "writing convert", mcp: true, kind: "write",
  summary: "A folder of notes as a writing project: an index note listing them as scenes, in name order.",
  params: { folder: { type: "string", format: "path", required: true, description: "the folder (Writing/Lighthouse)" } },
  args: ["folder"],
  run: async (o, ctx) => {
    const folder = joinPath(String(o.folder))
    if (projects().some((p) => dirOf(p.path) === folder)) throw new OpError(`${folder} has a writing project already`, 409)
    const name = folder.split("/").pop() || "Project", notes = namesIn(folder).sort(naturalCompare)
    const index = !notes.includes("Index") ? "Index" : `${name} (Index)`
    const path = joinPath(folder, `${index}.md`)
    const p: Project = { path, format: "scenes", title: name, titleInFrontmatter: true, draftTitle: null, workflow: null, sceneFolder: "/",
      scenes: notes.filter((n) => n !== index).map((title) => ({ title, indent: 0 })), ignoredFiles: [], sceneTemplate: null, extra: {} }
    await ctx.api("POST", "file", { path, text: withEntry("", entryOf(p)) })
    plugin.keep("sessions", p.scenes.reduce((s, x) => baseline(s, scenePath(p, x.title), words(scenePath(p, x.title))), sessions()), { shared: true })
    return { path, scenes: p.scenes.length }
  },
  text: (r) => `Made ${r.path} with ${r.scenes} scenes`,
})

plugin.op({
  id: "writing-projects.scenes", cli: "writing scenes", mcp: true, kind: "write",
  summary: "Sets a project's scene list: every scene's place and indent (what dragging in the panel does).",
  params: {
    project: PROJECT,
    scenes: { type: "array", format: "json", required: true, description: "the scenes in order: [{\"title\": \"Opening\", \"indent\": 0}, …]" },
  },
  args: ["project"],
  run: async (o, ctx) => {
    const raw = typeof o.scenes === "string" ? JSON.parse(o.scenes) : o.scenes
    if (!Array.isArray(raw)) throw new OpError("scenes is a list of {title, indent}")
    const list: Scene[] = raw.map((s: Obj) => ({ title: String(s?.title ?? "").trim(), indent: Math.max(0, Math.floor(Number(s?.indent) || 0)) })).filter((s) => s.title)
    // (each level at most one deeper than the scene above, as the panel makes them)
    for (let i = 0; i < list.length; i++) list[i].indent = Math.min(list[i].indent, i ? list[i - 1].indent + 1 : 0)
    const p = await save(ctx, String(o.project), (p) => (p.format === "scenes" ? { ...p, scenes: list } : null))
    return view(p)
  },
  text: listText,
  did: (o) => ({ action: "edit", text: "Reordered scenes", paths: [String(o.project)] }),
})

plugin.op({
  id: "writing-projects.scene.new", cli: "writing scene", mcp: true, kind: "write",
  summary: "A new scene: its note (from the scene template) in the project's scene folder, placed in the list.",
  params: {
    project: PROJECT, title: { ...SCENE, description: "the new scene's name" },
    after: { type: "string", description: "the scene it goes after (at its indent; default the end)" },
    before: { type: "string", description: "or the scene it goes before" },
  },
  args: ["project", "title"],
  run: async (o, ctx) => {
    const title = checkName(String(o.title)), p0 = project(String(o.project))
    if (p0.format !== "scenes") throw new OpError(`${p0.title} is a single note: it has no scenes`)
    if (p0.scenes.some((s) => s.title === title)) throw new OpError(`${p0.title} has a scene ${title} already`, 409)
    const path = scenePath(p0, title)
    if (!v().entries.has(path)) await ctx.api("POST", "file", { path, text: await templated(p0.sceneTemplate ?? config().sceneTemplate, title, path) })
    await save(ctx, p0.path, (p) => {
      const rel = o.after ? sceneIndex(p, String(o.after)) : o.before ? sceneIndex(p, String(o.before)) : -1
      return { ...p, scenes: insertScene(p.scenes, title, o.after ? "after" : o.before ? "before" : "end", rel) }
    })
    return { path, title, project: p0.path }
  },
  text: (r) => `Made ${r.path}`,
  did: (o) => ({ action: "create", text: `New scene ${o.title}`, paths: [String(o.project)] }),
})

/** A scene note renamed (here or anywhere in the app): the projects listing it follow, once. */
async function followRename(from: string, to: string, put: (path: string, text: string, base: string) => Promise<unknown>) {
  if (!/\.md$/i.test(from) || !/\.md$/i.test(to)) return
  for (const p of projects()) {
    if (p.format !== "scenes") continue
    const folder = sceneFolderOf(p)
    if (dirOf(from) !== folder) continue
    const scenes = dirOf(to) === folder ? renameScene(p.scenes, stem(from), stem(to)) : null
    if (!scenes) continue
    const text = textOf(p.path)
    if (text !== null) { const out = withEntry(text, entryOf({ ...p, scenes })); if (out !== text) await put(p.path, out, text) }
  }
}
// A scene note renamed by an op (an agent, vau move) or in the app (the panel's onMove asks writing-projects.follow).
plugin.around("file.move", async ({ params, ctx }, next) => {
  const r = await next(params) as { path?: string }
  if (r?.path) await followRename(String(params.from).replace(/^\/+/, ""), r.path, (path, text, base) => ctx.api("PUT", "file", { path, text, base })).catch(() => {})
  return r
})
plugin.onMove((from, to) => { if (to) plugin.keep("sessions", moved(sessions(), from, to), { shared: true }) })

plugin.op({
  id: "writing-projects.follow", kind: "write",
  summary: "A note was renamed: the scene lists that named it follow (the app asks this after a rename in the file tree).",
  params: { from: { type: "string", required: true, description: "its old path" }, to: { type: "string", required: true, description: "its new path" } },
  args: ["from", "to"],
  run: async (o, ctx) => {
    await followRename(String(o.from), String(o.to), (path, text, base) => ctx.api("PUT", "file", { path, text, base }))
    return { from: o.from, to: o.to }
  },
  text: (r) => `Followed ${r.from} to ${r.to}`,
})

plugin.op({
  id: "writing-projects.scene.rename", cli: "writing rename", mcp: true, kind: "write",
  summary: "Renames a scene: its note (links to it follow) and its place in the list.",
  params: { project: PROJECT, scene: SCENE, to: { type: "string", required: true, description: "its new name" } },
  args: ["project", "scene", "to"],
  run: async (o, ctx) => {
    const p = project(String(o.project)), i = sceneIndex(p, String(o.scene)), to = checkName(String(o.to)), from = p.scenes[i].title
    if (from === to) return { project: p.path, from, to }
    if (p.scenes.some((s) => s.title === to) || v().entries.has(scenePath(p, to))) throw new OpError(`${to} is there already: pick another name`, 409)
    if (v().entries.has(scenePath(p, from))) await ctx.op("file.move", { from: scenePath(p, from), to: scenePath(p, to) })
    await followRename(scenePath(p, from), scenePath(p, to), (path, text, base) => ctx.api("PUT", "file", { path, text, base }))
    if (!v().entries.has(scenePath(p, from))) await save(ctx, p.path, (q) => { const s = renameScene(q.scenes, from, to); return s && { ...q, scenes: s } })
    return { project: p.path, from, to }
  },
  text: (r) => `Renamed ${r.from} to ${r.to}`,
})

plugin.op({
  id: "writing-projects.scene.move", cli: "writing move", mcp: true, kind: "write",
  summary: "Moves a scene (and the scenes nested under it) before or after another, or indents it.",
  params: {
    project: PROJECT, scene: SCENE,
    after: { type: "string", description: "the scene it goes after (past the scenes nested under that one)" },
    before: { type: "string", description: "the scene it goes before" },
    indent: { type: "integer", description: "its new indent (0: top level); one deeper than the scene above at most" },
    by: { type: "integer", description: "indent it in (1) or out (-1) instead of moving it" },
  },
  args: ["project", "scene"],
  run: async (o, ctx) => {
    const p = await save(ctx, String(o.project), (p) => {
      const i = sceneIndex(p, String(o.scene))
      if (o.by && !o.after && !o.before && o.indent === undefined) return { ...p, scenes: indentScene(p.scenes, i, Math.sign(o.by)) }
      const count = subtreeEnd(p.scenes, i) - i
      let to = i
      if (o.after) { const a = sceneIndex(p, String(o.after)); to = subtreeEnd(p.scenes, a) } else if (o.before) to = sceneIndex(p, String(o.before))
      if (to > i && to < i + count) throw new OpError("A scene can't go inside itself")
      return { ...p, scenes: moveScenes(p.scenes, i, to, o.indent ?? (o.after ? p.scenes[sceneIndex(p, String(o.after))].indent : o.before ? p.scenes[to].indent : undefined), count) }
    })
    return view(p)
  },
  text: listText,
})

plugin.op({
  id: "writing-projects.include", cli: "writing include", mcp: true, kind: "write",
  summary: "Adds notes in a project's scene folder to its scenes (at the end), or ignores them (Longform's ignoredFiles).",
  params: {
    project: PROJECT,
    names: { type: "array", items: { type: "string" }, required: true, description: "the notes' names (without .md); with ignore, patterns with * work too" },
    ignore: { type: "boolean", description: "ignore them instead: they stay in the folder, out of the project" },
  },
  args: ["project"],
  run: async (o, ctx) => {
    const names = (o.names as unknown[]).map(String).map((n) => n.replace(/\.md$/i, "")).filter(Boolean)
    const p = await save(ctx, String(o.project), (p) => {
      if (o.ignore) return { ...p, ignoredFiles: [...p.ignoredFiles, ...names.filter((n) => !p.ignoredFiles.includes(n))] }
      const known = new Set(p.scenes.map((s) => s.title))
      return { ...p, scenes: [...p.scenes, ...names.filter((n) => !known.has(n)).map((title) => ({ title, indent: 0 }))] }
    })
    if (!o.ignore) plugin.keep("sessions", names.reduce((s, n) => baseline(s, scenePath(p, n), words(scenePath(p, n))), sessions()), { shared: true })
    return view(p)
  },
  text: listText,
})

plugin.op({
  id: "writing-projects.scene.remove", cli: "writing remove", mcp: true, kind: "destructive",
  summary: "Takes a scene out of the list; with trash, its note goes to the trash too.",
  params: { project: PROJECT, scene: SCENE, trash: { type: "boolean", description: "move its note to the trash (else it stays, offered again as a new note)" } },
  args: ["project", "scene"],
  run: async (o, ctx) => {
    const p0 = project(String(o.project)), i = sceneIndex(p0, String(o.scene)), title = p0.scenes[i].title
    const p = await save(ctx, p0.path, (p) => ({ ...p, scenes: p.scenes.filter((_, k) => k !== sceneIndex(p, title)) }))
    if (o.trash && v().entries.has(scenePath(p0, title))) await ctx.api("DELETE", `file?path=${encodeURIComponent(scenePath(p0, title))}`)
    return view(p)
  },
  text: listText,
})

plugin.op({
  id: "writing-projects.draft.new", cli: "writing draft", mcp: true, kind: "write",
  summary: "A new draft of a project: a copy beside it with the same title and its own draft name, scenes copied or not.",
  params: {
    project: PROJECT, draft: { type: "string", required: true, description: "the new draft's name (Draft 2)" },
    copy: { type: "boolean", description: "copy the scenes' notes into it (default true)" },
  },
  args: ["project", "draft"],
  run: async (o, ctx) => {
    const p = project(String(o.project)), draft = checkName(String(o.draft)), copy = o.copy !== false
    const multi = p.format === "scenes", parent = multi ? dirOf(dirOf(p.path)) : dirOf(p.path)
    const path = multi ? joinPath(parent, draft, "Index.md") : joinPath(parent, `${draft}.md`)
    if (v().entries.has(path) || (multi && namesIn(joinPath(parent, draft)).length)) throw new OpError(`${multi ? joinPath(parent, draft) : path} is there already: pick another name`, 409)
    const next: Project = { ...p, path, titleInFrontmatter: true, draftTitle: draft, scenes: multi && copy ? p.scenes : [] }
    const body = multi ? "" : (textOf(p.path) ?? "").replace(/^---\n[\s\S]*?\n---\n?/, "")
    await ctx.api("POST", "file", { path, text: withEntry(body, entryOf(next)) })
    if (multi && copy) for (const s of p.scenes) {
      const t = textOf(scenePath(p, s.title))
      if (t === null) continue
      plugin.keep("sessions", baseline(sessions(), scenePath(next, s.title), countWords(t)), { shared: true })
      await ctx.api("POST", "file", { path: scenePath(next, s.title), text: t })
    }
    if (!p.draftTitle || !p.titleInFrontmatter) await save(ctx, p.path, (q) => ({ ...q, titleInFrontmatter: true, draftTitle: q.draftTitle ?? "Draft 1" }))
    return { path, draft }
  },
  text: (r) => `Made ${r.path}`,
})

plugin.op({
  id: "writing-projects.workflow.save", cli: "writing workflow", mcp: true, kind: "write",
  summary: "Saves a compile workflow (its steps and their options), renames it (from) or deletes it (no workflow).",
  params: {
    name: { type: "string", required: true, description: "the workflow's name" },
    workflow: { type: "object", format: "json", description: "{description, steps: [{id, optionValues}]}; left out: delete it" },
    from: { type: "string", description: "its old name, to rename it (projects using it follow)" },
  },
  args: ["name"],
  run: async (o, ctx) => {
    const all = { ...workflows() }, name = String(o.name).trim()
    if (!name) throw new OpError("A workflow needs a name")
    const raw = typeof o.workflow === "string" ? JSON.parse(o.workflow) : o.workflow
    const from = o.from ? String(o.from) : null
    if (raw === undefined || raw === null) delete all[name]
    else {
      if (from && from !== name && all[name]) throw new OpError(`There's a workflow ${name} already`, 409)
      const steps = Array.isArray(raw.steps) ? raw.steps.map((s: Obj) => ({ id: String(s.id), optionValues: s.optionValues && typeof s.optionValues === "object" ? s.optionValues : {} })) : []
      if (from && from !== name) delete all[from]
      all[name] = { name, description: String(raw.description ?? ""), steps }
    }
    await plugin.saveSettings({ workflows: all }, "workflows")
    if (from && from !== name && raw) for (const p of projects().filter((p) => p.workflow === from)) await save(ctx, p.path, (q) => ({ ...q, workflow: name }))
    return { name, workflows: Object.keys(all) }
  },
  text: (r) => `Saved; workflows: ${r.workflows.join(", ")}`,
  did: (o) => ({ action: "settings", text: `Saved compile workflow ${o.name}` }),
})

plugin.op({
  id: "writing-projects.compile", cli: "writing compile", mcp: true, kind: "write",
  summary: "Compiles a project with a workflow (its last one by default): scenes joined into a manuscript note.",
  help: `Runs the workflow's steps over the project's scenes in order (Longform's compile): strip frontmatter, remove
comments or links, prepend titles, join, then save the manuscript (Save as note's path, manuscript.md by default).

  vau writing compile "Writing/The Lighthouse/Index.md"
  vau writing compile "Writing/The Lighthouse/Index.md" --workflow "Default Workflow"`,
  params: { project: PROJECT, workflow: { type: "string", description: "the workflow's name (default the project's last, else the first)" } },
  args: ["project"],
  run: async (o, ctx) => {
    const p = project(String(o.project)), all = workflows()
    const name = (o.workflow && String(o.workflow)) || (p.workflow && all[p.workflow] ? p.workflow : Object.keys(all)[0])
    const w = all[name]
    if (!w) throw new OpError(`No workflow ${name}: the workflows are ${Object.keys(all).join(", ") || "none"}`, 404)
    const inputs = await inputsOf(p, textOf, (t) => scenePath(p, t))
    const written: { path: string; open: boolean }[] = []
    let manuscript: string
    try {
      manuscript = await runWorkflow(p, w, inputs, {
        projectPath: dirOf(p.path),
        write: async (path, text, open) => { await ctx.api("PUT", "file", { path, text }); written.push({ path, open }) },
      })
    } catch (e) { throw new OpError(e instanceof Error ? e.message : String(e)) }
    if (p.workflow !== name) await save(ctx, p.path, (q) => ({ ...q, workflow: name }))
    return { project: p.path, workflow: name, written, words: countWords(manuscript), missing: (inputs as { missing?: string[] }).missing ?? [] }
  },
  text: (r) => (r.written.length ? `Compiled ${r.project} with ${r.workflow}: ${r.written.map((w: { path: string }) => w.path).join(", ")} (${r.words} words)`
    : `Compiled ${r.project} with ${r.workflow}, ${r.words} words; nothing saved (the workflow has no Save as note step)`)
    + (r.missing.length ? `. Missing scenes skipped: ${r.missing.join(", ")}` : ""),
  did: (o) => ({ action: "run", text: "Compiled a writing project", paths: [String(o.project)] }),
})

plugin.op({
  id: "writing-projects.session.new", cli: "writing session", kind: "write",
  summary: "Starts a new writing session: words written count from now.",
  run: () => {
    const c = config(), s = [newSession(counts(), new Date()), ...sessions()].slice(0, c.keep)
    plugin.keep("sessions", s, { shared: true })
    return { start: s[0].start }
  },
  text: () => "A new writing session started",
})
