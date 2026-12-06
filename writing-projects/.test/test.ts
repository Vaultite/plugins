// Writing projects: Longform's format read and written back line for line, the scene list's changes, every compile
// step and the workflow rules, word counts and sessions; then the ops on a throwaway server holding a made-up vault in
// Longform's format (fixtures/vault).   node test.ts writing-projects
import fs from "node:fs"
import path from "node:path"
import { check, done, serve } from "../../testkit.ts"

// (after testkit: its resolve hook finds the app's packages)
const { parse } = await import("yaml")
const m = await import("../model.ts")
const c = await import("../compile.ts")
const { countWords } = await import("../words.ts")
const ss = await import("../sessions.ts")
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const FIX = path.join(import.meta.dirname, "fixtures", "vault")
const fixture = (p: string) => fs.readFileSync(path.join(FIX, p), "utf8")
const fmOf = (text: string) => parse(/^---\n([\s\S]*?)\n---/.exec(text)![1])
const NOVEL = "Writing/The Lighthouse Keeper/The Lighthouse Keeper (Index).md", DRAFT2 = "Writing/The Lighthouse Keeper Draft 2/Index.md"
const S = (...xs: [string, number][]) => xs.map(([title, indent]) => ({ title, indent }))
const titles = (xs: { title: string; indent: number }[]) => xs.map((s) => `${"-".repeat(s.indent)}${s.title}`).join(" ")

// ---------- reading Longform's index notes
const novel = m.parseProject(NOVEL, fmOf(fixture(NOVEL)).longform)!
check("an index: title from the entry, scenes nested, a number read as its name", novel.title === "The Lighthouse Keeper; a novel" && novel.titleInFrontmatter
  && titles(novel.scenes) === "Arrival -The lamp room -Night watch 5 Storm" && novel.workflow === "Default Workflow", novel)
check("an index: ignored patterns, scene folder, no template", eq(novel.ignoredFiles, ["*-notes", "manuscript"]) && novel.sceneFolder === "/" && novel.sceneTemplate === null)
const draft2 = m.parseProject(DRAFT2, fmOf(fixture(DRAFT2)).longform)!
check("a draft: its draft name, scenes in a subfolder, any depth of nesting", draft2.draftTitle === "Draft 2" && m.sceneFolderOf(draft2) === "Writing/The Lighthouse Keeper Draft 2/scenes"
  && titles(draft2.scenes) === "--Prologue Harbour Gone", draft2)
const essay = m.parseProject("Writing/On Walking.md", fmOf(fixture("Writing/On Walking.md")).longform)!
check("a single note: its title is its name; keys this app doesn't know are kept", essay.format === "single" && essay.title === "On Walking" && !essay.titleInFrontmatter
  && eq(essay.extra, { draftNumber: 1 }) && eq(m.entryOf(essay), { format: "single", draftNumber: 1, workflow: "Essay" }), essay)
check("not a project: no entry, or a format Longform doesn't have", m.parseProject("a.md", undefined) === null && m.parseProject("a.md", { format: "chapters" }) === null && m.parseProject("a.md", "scenes") === null)
check("a scene list's oddities: empty names, nulls and objects left out, numbers and booleans as text",
  titles(m.arraysToScenes(["a", null, "", [1, true, { x: 1 }], [[]]])) === "a -1 -true")

// ---------- nesting both ways (Longform's docs' own examples)
const docs = [
  [["first scene", "second scene", "third scene", "fourth"], "first scene second scene third scene fourth"],
  [["first scene", ["second scene", "third scene"], "fourth"], "first scene -second scene -third scene fourth"],
  [[[["first scene"], "second scene"], "third scene", [[[[[["fourth"]]]]]]], "--first scene -second scene third scene ------fourth"],
] as const
for (const [arr, flat] of docs) {
  const scenes = m.arraysToScenes(arr)
  check(`nesting read: ${flat}`, titles(scenes) === flat, titles(scenes))
  check(`nesting written back the same: ${flat}`, eq(m.scenesToArrays(scenes), arr), m.scenesToArrays(scenes))
}
check("nesting: back out then in again opens a new list", eq(m.scenesToArrays(S(["a", 1], ["b", 0], ["c", 1])), [["a"], "b", ["c"]]))
check("nesting: a shallower scene joins the list open at its level", eq(m.scenesToArrays(S(["a", 0], ["b", 2], ["c", 1])), ["a", [["b"], "c"]]))

// ---------- writing back: Obsidian's YAML style, only the longform lines touched
for (const p of [NOVEL, DRAFT2, "Writing/A Short Story.md", "Writing/On Walking.md"]) {
  const text = fixture(p), proj = m.parseProject(p, fmOf(text).longform)!
  check(`written back unchanged, byte for byte: ${p}`, m.withEntry(text, m.entryOf(proj)) === text, m.withEntry(text, m.entryOf(proj)))
}
{
  const text = fixture(NOVEL), moved = m.withEntry(text, m.entryOf({ ...novel, scenes: m.moveScenes(novel.scenes, 4, 0, 0) }))
  check("a reorder changes only the scene lines", moved.replace(/  scenes:\n[\s\S]*?(?=  ignoredFiles)/, "") === text.replace(/  scenes:\n[\s\S]*?(?=  ignoredFiles)/, "")
    && moved.includes("  scenes:\n    - Storm\n    - Arrival\n    - - The lamp room\n      - Night watch\n    - \"5\"\n"), moved)
  check("the rest of the frontmatter and the body stay", moved.includes("status: drafting\ntags:\n  - novel\n---\n\nWorking notes about") && moved.endsWith("This text stays as it is.\n"))
}
check("quoted when YAML would read it as something else", eq(["5", "true", "no", "2026-01-02", "a: b", "#x", "it's", "Café", "- x", "1e3", "~"].map(m.yamlScalar),
  ['"5"', '"true"', '"no"', '"2026-01-02"', '"a: b"', '"#x"', "it's", "Café", '"- x"', '"1e3"', '"~"']), ["5", "true", "no", "2026-01-02", "a: b", "#x", "it's", "Café", "- x", "1e3", "~"].map(m.yamlScalar))
check("a note without frontmatter gets one, its text below", m.withEntry("Hello.\n", { format: "single" }) === "---\nlongform:\n  format: single\n---\n\nHello.\n")
check("a new note: just the frontmatter", m.withEntry("", { format: "scenes", title: "T", sceneFolder: "/", scenes: [], ignoredFiles: [] })
  === "---\nlongform:\n  format: scenes\n  title: T\n  sceneFolder: /\n  scenes: []\n  ignoredFiles: []\n---\n")
check("frontmatter without a longform entry: added on top, the rest kept", m.withEntry("---\ntags: [a]\n---\nBody", { format: "single" }) === "---\nlongform:\n  format: single\ntags: [a]\n---\nBody")
check("an entry written flow-style by hand is replaced whole", m.withEntry("---\nlongform: {format: single}\nx: 1\n---\n", { format: "scenes", scenes: ["a"] })
  === "---\nlongform:\n  format: scenes\n  scenes:\n    - a\nx: 1\n---\n")
check("a list written unindented under its key is replaced whole", m.withEntry("---\nlongform:\n  format: scenes\n  scenes:\n  - a\n  - b\nnext: 1\n---\n", { format: "scenes", scenes: ["b", "a"] })
  === "---\nlongform:\n  format: scenes\n  scenes:\n    - b\n    - a\nnext: 1\n---\n")
check("Windows line ends: the frontmatter is still found", m.withEntry("---\r\nlongform:\r\n  format: single\r\ntitle: x\r\n---\r\nBody", { format: "scenes" }).startsWith("---\nlongform:\n  format: scenes\ntitle: x\n---\r\nBody"))

// ---------- the scene list's changes
const L = S(["A", 0], ["B", 1], ["C", 1], ["D", 0], ["E", 0])
check("numbers: 1, 1.1, 1.2, 2, 3", eq(m.numberScenes(L).map((n) => n.join(".")), ["1", "1.1", "1.2", "2", "3"]))
check("numbers: a skipped level counts as 1", eq(m.numberScenes(S(["a", 0], ["b", 2], ["c", 2], ["d", 1], ["e", 0])).map((n) => n.join(".")), ["1", "1.1.1", "1.1.2", "1.2", "2"]))
check("subtree: a scene and those nested under it", m.subtreeEnd(L, 0) === 3 && m.subtreeEnd(L, 1) === 2 && m.subtreeEnd(L, 4) === 5)
check("indent: one deeper than the scene above at most", titles(m.indentScene(L, 3, 1)) === "A -B -C -D E" && titles(m.indentScene(m.indentScene(L, 3, 1), 3, 1)) === "A -B -C --D E")
check("indent: the first scene stays at the top level; never below 0", titles(m.indentScene(L, 0, 1)) === titles(L) && titles(m.indentScene(L, 0, -1)) === titles(L))
check("unindent", titles(m.indentScene(L, 2, -1)) === "A -B C D E")
check("move one scene down past another (slot after it)", titles(m.moveScenes(L, 0, 5, 0)) === "-B -C D E A")
check("move with its nested scenes", titles(m.moveScenes(L, 0, 5, 0, 3)) === "D E A -B -C")
check("move up, into a parent (indent kept within one of the scene above)", titles(m.moveScenes(L, 4, 1, 1)) === "A -E -B -C D")
check("move: an indent too deep for its new place is capped", titles(m.moveScenes(L, 4, 0, 3)) === "E A -B -C D")
check("move: nested scenes keep their depth under the one moved", titles(m.moveScenes(S(["A", 0], ["B", 1], ["C", 2], ["D", 0]), 1, 4, 0, 2)) === "A D B -C")
check("step down past the next scene and its nested ones", titles(m.stepScene(L, 0, 1)) === "D A -B -C E")
check("step up, alone", titles(m.stepScene(L, 2, -1, false)) === "A -C -B D E")
check("step: nowhere to go leaves it", titles(m.stepScene(L, 4, 1)) === titles(L) && titles(m.stepScene(L, 0, -1)) === titles(L))
check("insert after a scene, at its depth; before; at the end", titles(m.insertScene(L, "N", "after", 1)) === "A -B -N -C D E"
  && titles(m.insertScene(L, "N", "before", 0)) === "N A -B -C D E" && titles(m.insertScene(L, "N")) === "A -B -C D E N")
check("rename in the list; refused when the new name is there", titles(m.renameScene(L, "B", "Bee")!) === "A -Bee -C D E" && m.renameScene(L, "B", "C") === null && m.renameScene(L, "Z", "Y") === null)
check("neighbours: next, previous, at the same depth", m.neighbour(L, 1, 1) === 2 && m.neighbour(L, 0, -1) === -1 && m.neighbour(L, 0, 1, true) === 3 && m.neighbour(L, 2, 1, true) === -1)
check("ignored patterns: * any run, ? one character, the rest literal", m.ignoredTest("*-notes").test("Arrival-notes") && !m.ignoredTest("*-notes").test("notes")
  && m.ignoredTest("ch?").test("ch1") && !m.ignoredTest("ch?").test("ch10") && m.ignoredTest("a.b (c)").test("a.b (c)") && !m.ignoredTest("a.b").test("axb"))
check("new notes in the folder: not scenes, not ignored, not the index", eq(m.unknownFiles(novel, ["Arrival", "Arrival-notes", "Letters", "manuscript", "The Lighthouse Keeper (Index)", "10 Ten", "9 Nine"]),
  ["9 Nine", "10 Ten", "Letters"]))
check("paths: a scene folder relative to the index, ./ and ../ resolved", m.scenePath(draft2, "Harbour") === "Writing/The Lighthouse Keeper Draft 2/scenes/Harbour.md"
  && m.joinPath("a/b", "../c", "./d.md") === "a/c/d.md" && m.joinPath("", "/") === "" && m.joinPath("x", "scenes/") === "x/scenes")
check("names: \\ / : and other apps' forbidden characters refused", m.nameProblem("Chapter 1") === null && !!m.nameProblem("a/b") && !!m.nameProblem("a:b") && !!m.nameProblem(" ") && !!m.nameProblem(".hidden"))

// ---------- compile steps
const scene = (name: string, contents: string, indent = 0, numbering = [1]) => ({ path: `${name}.md`, name, contents, indentationLevel: indent, numbering })
const run = async (id: string, input: unknown, kind: "Scene" | "Join" | "Manuscript", values: Record<string, unknown> = {}) =>
  c.stepById(id)!.run(input as never, { kind, optionValues: c.optionsOf(c.stepById(id)!, values), projectPath: "W", project: novel, write: () => {} })
check("strip frontmatter (scene and manuscript)", eq(await run("strip-frontmatter", [scene("a", "---\nx: 1\n---\nText")], "Scene"), [scene("a", "\nText")])
  && eq(await run("strip-frontmatter", { contents: "---\n---\nT" }, "Manuscript"), { contents: "\nT" }) && c.stripFrontmatter("No header\n---\nx\n---") === "No header\n---\nx\n---")
check("remove comments: both kinds, each by its option", c.removeComments("a %%b\nc%% d <!-- e --> f") === "a  d  f"
  && eq(await run("remove-comments", { contents: "a %%b%% <!--c-->" }, "Manuscript", { "remove-html-comments": false }), { contents: "a  <!--c-->" }))
check("remove links: wikilinks, aliases, embeds kept", c.replaceWikiLinks("[[A]] [[B|bee]] [[C#h|see]] ![[img.png]] [[]] [[x|y|z]]") === "A bee see ![[img.png]] [[]] yz")
check("remove links: external links keep their text, images stay", c.replaceExternalLinks("[a](https://x.y) ![i](p.png) [b](<u> \"t\") [c](https://w/x_(y))") === "a ![i](p.png) [b](<u> \"t\") c"
  || c.replaceExternalLinks("[a](https://x.y) ![i](p.png) [c](https://w/x_(y))") === "a ![i](p.png) c", c.replaceExternalLinks("[a](https://x.y) ![i](p.png) [c](https://w/x_(y))"))
check("remove links: each kind by its option", eq(await run("remove-links", [scene("a", "[[A]] [b](u)")], "Scene", { "remove-wikilinks": false }), [scene("a", "[[A]] b")]))
check("remove strikethroughs", c.removeStrikethroughs("a ~~b~~ c ~~d~~") === "a  c ")
check("remove checkboxes: task lines and the blank after, fences kept", c.removeTasks("a\n- [ ] t\n\nb\n* [x] u\n```\n- [ ] code\n```\nc") === "a\nb\n```\n- [ ] code\n```\nc")
check("prepend title: $1", eq(await run("prepend-title", [scene("Arrival", "Text")], "Scene"), [scene("Arrival", "Arrival\n\nText")]))
check("prepend title: $2 numbers, $3{#} a # per level", c.formatTitle("$3{#} $2 $1", scene("B", "", 1, [1, 2])) === "## 1.2 B" && c.formatTitle("$3{#} $1", scene("A", "", 0)) === "# A")
check("prepend title: a separator typed with \\n", eq(await run("prepend-title", [scene("A", "T")], "Scene", { format: "**$1**", separator: "\\n---\\n" }), [scene("A", "**A**\n---\nT")]))
check("prepend title: $ in a title stays as it is", c.formatTitle("$1", scene("Cost $1", "")) === "Cost $1")
check("concatenate: the separator between scenes", eq(await run("concatenate-text", [scene("a", "1"), scene("b", "2")], "Join", { separator: "\\n\\n***\\n\\n" }), { contents: "1\n\n***\n\n2" }))
check("add frontmatter", eq(await run("add-frontmatter", { contents: "Body" }, "Manuscript", { frontmatter: "title: T" }), { contents: "---\ntitle: T\n---\nBody" }))
{
  const wrote: unknown[] = []
  await c.stepById("write-to-note")!.run({ contents: "M" }, { kind: "Manuscript", optionValues: c.optionsOf(c.stepById("write-to-note")!, { target: "out/$1" }), projectPath: "W/Novel", project: novel, write: (p, t, o) => { wrote.push([p, t, o]) } })
  check("save as note: $1 the title, .md added, from the project's folder; open by default", eq(wrote, [["W/Novel/out/The Lighthouse Keeper; a novel.md", "M", true]]), wrote)
}
check("save as note: / from the vault's top, ../ up, ./ here", c.resolveTarget("W/Novel", "/Exports/x.md") === "Exports/x.md" && c.resolveTarget("W/Novel", "../x") === "W/x.md"
  && c.resolveTarget("W/Novel", "./a/x.txt") === "W/Novel/a/x.txt")
let threw = ""
try { c.resolveTarget("W", "../../../x") } catch (e) { threw = String(e) }
check("save as note: above the vault refused", threw.includes("above the vault"), threw)
try { c.resolveTarget("W", "  ") ; threw = "" } catch (e) { threw = String(e) }
check("save as note: an empty path refused", threw.includes("needs an output path"))

// ---------- workflows
const W = (...ids: string[]) => ({ name: "w", description: "", steps: ids.map((id) => ({ id, optionValues: {} })) })
const kinds = (w: ReturnType<typeof W>, multi = true) => { const r = c.checkWorkflow(w, multi); return r.error ? `error at ${r.at}` : r.kinds.join(",") }
check("workflow: scene steps, a join, manuscript steps (a step of two kinds runs as its place allows)", kinds(W("strip-frontmatter", "prepend-title", "concatenate-text", "remove-links", "write-to-note")) === "Scene,Scene,Join,Manuscript,Manuscript")
check("workflow: a manuscript step first is wrong", kinds(W("write-to-note")) === "error at 0")
check("workflow: a manuscript step before the join is wrong", kinds(W("strip-frontmatter", "add-frontmatter", "concatenate-text")) === "error at 1")
check("workflow: a scene step after the join is wrong", kinds(W("concatenate-text", "prepend-title")) === "error at 1")
check("workflow: a single note can't join", kinds(W("strip-frontmatter", "concatenate-text"), false) === "error at 1" && kinds(W("strip-frontmatter", "write-to-note"), false) === "Scene,Manuscript")
check("workflow: an unknown step (a user script) is named", c.checkWorkflow(W("my-script"), true).error?.includes("my-script") === true)
{
  const inputs = await c.inputsOf(novel, (p) => ({ "Writing/The Lighthouse Keeper/Arrival.md": "---\nx: 1\n---\nAlice came to [[the lighthouse]].", "Writing/The Lighthouse Keeper/The lamp room.md": "Brass.",
    "Writing/The Lighthouse Keeper/Night watch.md": "Watch.", "Writing/The Lighthouse Keeper/5.md": "Five." } as Record<string, string>)[p] ?? null, (t) => m.scenePath(novel, t))
  check("inputs: the scenes in order with depth and number; a missing one skipped and named", eq(inputs.map((i) => [i.name, i.indentationLevel, i.numbering!.join(".")]),
    [["Arrival", 0, "1"], ["The lamp room", 1, "1.1"], ["Night watch", 1, "1.2"], ["5", 0, "2"]]) && eq((inputs as unknown as { missing: string[] }).missing, ["Storm"]))
  const saved: [string, string][] = []
  const out = await c.runWorkflow(novel, c.DEFAULT_WORKFLOWS["Default Workflow"], inputs, { projectPath: "Writing/The Lighthouse Keeper", write: (p, t) => { saved.push([p, t]) } })
  const want = "# Arrival\n\n\nAlice came to the lighthouse.\n\n---\n\n## The lamp room\n\nBrass.\n\n---\n\n## Night watch\n\nWatch.\n\n---\n\n# 5\n\nFive."
  check("the default workflow: headings by depth, links gone, scenes joined by ---, saved as manuscript.md", out === want && eq(saved, [["Writing/The Lighthouse Keeper/manuscript.md", want]]), out)
  let err = ""
  try { await c.runWorkflow(novel, W("write-to-note"), inputs, { projectPath: "", write: () => {} }) } catch (e) { err = String(e) }
  check("a broken workflow isn't run, and says which step", err.includes("step 1"), err)
}
{
  const single = { ...essay }, saved: string[] = []
  const out = await c.runWorkflow(single, { name: "e", description: "", steps: [{ id: "strip-frontmatter", optionValues: {} }, { id: "remove-links", optionValues: {} }, { id: "add-frontmatter", optionValues: { frontmatter: "a: 1" } }, { id: "write-to-note", optionValues: { target: "/$1 (final)" } }] },
    [{ path: "Writing/On Walking.md", name: "On Walking", contents: "---\nx: 1\n---\nOne [[foot]]." }], { projectPath: "Writing", write: (p, t) => { saved.push(p, t) } })
  check("a single note: scene steps, then manuscript steps on its one text", out === "---\na: 1\n---\n\nOne foot." && eq(saved, ["On Walking (final).md", out]), [out, saved])
}

// ---------- words and sessions
check("words: prose only (frontmatter, comments, marks out)", countWords("---\na: b c d\n---\n# Title\n\nOne **two** three. %%not these%% <!-- nor -->") === 4)
check("words: contractions, decimals, hyphens, links' text", countWords("Don't stop: it's 3.14, well-known, [[Note|two words]] and [a link](http://x)") === 10)
check("words: other scripts; Chinese and Japanese by character", countWords("Ça va très bien") === 4 && countWords("日本語 text") === 4 && countWords("Привет мир") === 2)
check("words: task boxes aren't words", countWords("- [ ] one task\n- [x] two") === 3)
const O = { newEachDay: true, countDeletions: false, keep: 30 }
const d1 = new Date(2026, 11, 5, 9), d1b = new Date(2026, 11, 5, 18), d2 = new Date(2026, 11, 6, 9)
let sx = ss.tick([], { a: 100, b: 50 }, d1, O)
check("session: begins at what the notes have", sx.length === 1 && sx[0].total === 0 && sx[0].day === "2026-12-05")
sx = ss.tick(sx, { a: 130, b: 40, c: 20 }, d1b, O)
check("session: words added count; a new note counts whole; deleting doesn't take away", sx[0].total === 50 && eq(sx[0].written, { a: 30, c: 20 }), sx[0])
sx = ss.tick(sx, { a: 110, b: 40, c: 20 }, d1b, O)
check("session: the most a note reached is kept", sx[0].total === 50)
check("session: with deletions counted, they take away", ss.tick(sx, { a: 110, b: 40, c: 20 }, d1b, { ...O, countDeletions: true })[0].total === 30)
check("session: a new day starts a new one; the old one kept", ss.tick(sx, { a: 120 }, d2, O).length === 2 && ss.tick(sx, { a: 120 }, d2, O)[0].total === 0)
check("session: or not, when sessions don't end each day", ss.tick(sx, { a: 140, c: 20 }, d2, { ...O, newEachDay: false })[0].total === 60)
check("session: only so many kept", ss.tick([...Array(5)].map(() => sx[0]), { a: 1 }, d2, { ...O, keep: 3 }).length === 3)
const mv = ss.moved(sx, "a", "z")
check("session: a renamed note keeps its count", mv[0].written.z === 30 && !("a" in mv[0].written) && ss.tick(mv, { z: 130, c: 20 }, d1b, O)[0].total === 50)
check("session: a note added with words already isn't counted as written", ss.tick(ss.baseline(sx, "old", 900), { a: 110, c: 20, old: 905 }, d1b, O)[0].written.old === 5)
check("session: progress by scope", ss.progress(sx[0], "all") === 50 && ss.progress(sx[0], "project", ["a"]) === 30 && ss.progress(sx[0], "note", ["c"]) === 20)

// ---------- on a server: the made-up Longform vault
const s = await serve(["writing-projects"])
const op = async (id: string, params: Record<string, unknown>) => {
  const [st, r] = await s.api("POST", `ops/${id}`, params)
  return st === 200 ? r : Promise.reject(new Error(`${id}: ${st} ${JSON.stringify(r)}`))
}
try {
  const copy = (dir: string) => { for (const f of fs.readdirSync(path.join(FIX, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, f.name)
    if (f.isDirectory()) copy(rel); else s.write(rel, fixture(rel))
  } }
  copy("")
  const state = async () => { for (let i = 0; i < 40; i++) { const [st, r] = await s.api("GET", "writing-projects"); if (st === 200 && r.projects.length >= 4) return r; await new Promise((r) => setTimeout(r, 250)) } return (await s.api("GET", "writing-projects"))[1] }
  let r = await state()
  const byPath = (p: string) => r.projects.find((x: { path: string }) => x.path === p)
  check("server: every Longform project found, drafts beside each other", eq(r.projects.map((p: { title: string; draftTitle: string | null }) => `${p.title}${p.draftTitle ? ` / ${p.draftTitle}` : ""}`),
    ["A Short Story", "On Walking", "The Lighthouse Keeper; a novel", "The Lighthouse Keeper; a novel / Draft 2"]), r.projects?.map((p: { title: string }) => p.title))
  let nov = byPath(NOVEL)
  check("server: scenes with numbers and word counts; the project's total", eq(nov.scenes.map((x: { number: string; title: string; words: number }) => `${x.number} ${x.title} ${x.words}`),
    ["1 Arrival 29", "1.1 The lamp room 8", "1.2 Night watch 20", "2 5 6", "3 Storm 13"]) && nov.words === 76, nov.scenes)
  check("server: a note in the folder that isn't a scene or ignored is offered", eq(nov.unknown, ["Letters"]), nov.unknown)
  check("server: a scene whose note is gone is shown as missing", byPath(DRAFT2).scenes.find((x: { title: string }) => x.title === "Gone")?.exists === false)
  check("server: Longform's workflows are this app's until it saves its own", eq(Object.keys(r.workflows), ["Default Workflow", "Essay"]))
  check("server: a session runs", typeof r.session?.total === "number" && !!r.session.start, r.session)

  // reorder, as a drag does
  const before = s.read(NOVEL)
  await op("writing-projects.scenes", { project: NOVEL, scenes: [{ title: "Storm", indent: 0 }, { title: "Arrival", indent: 0 }, { title: "The lamp room", indent: 1 }, { title: "Night watch", indent: 3 }, { title: "5", indent: 0 }] })
  const after = s.read(NOVEL)
  check("reorder: written in Longform's shape (an indent too deep capped)", after.includes("  scenes:\n    - Storm\n    - Arrival\n    - - The lamp room\n      - - Night watch\n    - \"5\"\n  ignoredFiles:"), after)
  check("reorder: nothing else in the index changed", after.replace(/  scenes:[\s\S]*?(?=  ignoredFiles)/, "") === before.replace(/  scenes:[\s\S]*?(?=  ignoredFiles)/, ""))

  // a new scene, from Longform's scene template, after Arrival
  const made = await op("writing-projects.scene.new", { project: NOVEL, title: "The keeper's log", after: "Arrival" })
  check("new scene: its note from the template", made.path === "Writing/The Lighthouse Keeper/The keeper's log.md" && s.read(made.path).includes("# The keeper's log") && s.read(made.path).includes("status: draft"), s.read(made.path))
  check("new scene: after Arrival, at its depth", m.arraysToScenes(fmOf(s.read(NOVEL)).longform.scenes).map((x) => x.title).join("|") === "Storm|Arrival|The keeper's log|The lamp room|Night watch|5", fmOf(s.read(NOVEL)).longform.scenes)
  let bad = ""
  try { await op("writing-projects.scene.new", { project: NOVEL, title: "a/b" }) } catch (e) { bad = String(e) }
  check("new scene: a name with / refused", bad.includes("can't have"), bad)

  // rename: the note moves, links follow, the list follows
  s.write("Writing/Links.md", "See [[Storm]].\n")
  await new Promise((r) => setTimeout(r, 600))
  await op("writing-projects.scene.rename", { project: NOVEL, scene: "Storm", to: "The storm" })
  check("rename: the note moved", fs.existsSync(path.join(s.vault, "Writing/The Lighthouse Keeper/The storm.md")) && !fs.existsSync(path.join(s.vault, "Writing/The Lighthouse Keeper/Storm.md")))
  check("rename: the list says the new name, once", m.arraysToScenes(fmOf(s.read(NOVEL)).longform.scenes).map((x) => x.title).join("|") === "The storm|Arrival|The keeper's log|The lamp room|Night watch|5")
  check("rename: links to it follow", s.read("Writing/Links.md").includes("[[The storm]]"), s.read("Writing/Links.md"))

  // a rename made elsewhere in the app (the file tree): the list follows too
  await op("file.move", { from: "Writing/The Lighthouse Keeper/5.md", to: "Writing/The Lighthouse Keeper/Five days.md" })
  let followed = false
  for (let i = 0; i < 20 && !followed; i++) { await new Promise((r) => setTimeout(r, 200)); followed = s.read(NOVEL).includes("- Five days") }
  check("a scene renamed in the file tree: the index follows", followed && !s.read(NOVEL).includes('"5"'), s.read(NOVEL))

  // new notes in the folder: add one, ignore another
  s.write("Writing/The Lighthouse Keeper/Map-notes.md", "x\n")
  await op("writing-projects.include", { project: NOVEL, names: ["Letters"] })
  s.write("Writing/The Lighthouse Keeper/Scratch.md", "y\n")
  await op("writing-projects.include", { project: NOVEL, names: ["Scratch"], ignore: true })
  r = await state(); nov = byPath(NOVEL)
  check("include: added at the end; ignored ones stay out; patterns still hold", nov.scenes.at(-1).title === "Letters" && eq(nov.unknown, []) && eq(nov.ignoredFiles, ["*-notes", "manuscript", "Scratch"]), [nov.scenes.at(-1), nov.unknown, nov.ignoredFiles])

  // move and indent, as agents do it
  await op("writing-projects.scene.move", { project: NOVEL, scene: "Letters", after: "Arrival" })
  await op("writing-projects.scene.move", { project: NOVEL, scene: "Letters", by: 1 })
  r = await state(); nov = byPath(NOVEL)
  check("move after a scene (past its nested ones), then indent", titles(nov.scenes) === "The storm Arrival -Letters The keeper's log -The lamp room --Night watch Five days", titles(nov.scenes))
  await op("writing-projects.scene.move", { project: NOVEL, scene: "The keeper's log", before: "The storm" })
  r = await state()
  check("move before a scene, with its nested ones", titles(byPath(NOVEL).scenes) === "The keeper's log -The lamp room --Night watch The storm Arrival -Letters Five days", titles(byPath(NOVEL).scenes))
  await op("writing-projects.scene.move", { project: NOVEL, scene: "The keeper's log", after: "Arrival" })
  r = await state()
  check("and back after Arrival's nested ones", titles(byPath(NOVEL).scenes) === "The storm Arrival -Letters The keeper's log -The lamp room --Night watch Five days", titles(byPath(NOVEL).scenes))

  // compile with the project's workflow (Longform's Default Workflow, from its settings)
  const comp = await op("writing-projects.compile", { project: NOVEL })
  const ms = s.read("Writing/The Lighthouse Keeper/manuscript.md")
  check("compile: manuscript.md written beside the index", comp.written[0].path === "Writing/The Lighthouse Keeper/manuscript.md" && ms.startsWith("# The storm\n\nThe storm came from the north"), ms.slice(0, 200))
  check("compile: frontmatter and links gone, headings by depth, --- between scenes", !ms.includes("status: done") && ms.includes("came to the lighthouse on the last boat")
    && ms.includes("\n\n---\n\n## Letters\n\nLetters from") && ms.includes("\n\n---\n\n# The keeper's log\n\n") && ms.includes("\n### Night watch\n") && !ms.includes("[[") && !ms.includes("](https"), ms)
  check("compile: the default workflow keeps comments (it has no Remove comments step)", ms.includes("%%check the date%%"))
  check("compile: the manuscript isn't offered as a new scene (ignored)", !(await state()).projects.find((p: { path: string }) => p.path === NOVEL).unknown.includes("manuscript"))
  const es = await op("writing-projects.compile", { project: "Writing/On Walking.md" })
  check("compile: a single note with Longform's Essay workflow, saved from the vault's top", es.written[0].path === "Exports/On Walking.md" && c.stripFrontmatter(s.read("Exports/On Walking.md")).trim() === "On walking: one foot, then the other.", s.read("Exports/On Walking.md"))
  const sh = await op("writing-projects.compile", { project: "Writing/A Short Story.md", workflow: "Essay" })
  check("compile: another workflow is remembered as the project's", sh.workflow === "Essay" && fmOf(s.read("Writing/A Short Story.md")).longform.workflow === "Essay")
  const d2 = await op("writing-projects.compile", { project: DRAFT2 })
  check("compile: a missing scene is skipped and named", eq(d2.missing, ["Gone"]) && s.read("Writing/The Lighthouse Keeper Draft 2/manuscript.md").includes("### Prologue"), d2)

  // workflows: saved as this app's own, renamed (projects follow)
  const wf = r.workflows["Default Workflow"]
  await op("writing-projects.workflow.save", { name: "Book", from: "Default Workflow", workflow: { ...wf, steps: [...wf.steps.slice(0, 3), { id: "concatenate-text", optionValues: { separator: "\\n\\n* * *\\n\\n" } }, wf.steps[4]] } })
  r = await state()
  check("workflow: renamed, and the projects using it follow", eq(Object.keys(r.workflows).sort(), ["Book", "Essay"]) && fmOf(s.read(NOVEL)).longform.workflow === "Book", Object.keys(r.workflows))
  await op("writing-projects.compile", { project: NOVEL })
  check("workflow: its new separator used", s.read("Writing/The Lighthouse Keeper/manuscript.md").includes("\n\n* * *\n\n"))

  // new projects: from the folder menu, and a folder of notes made one
  const np = await op("writing-projects.create", { title: "Harbour Lights", folder: "Writing" })
  check("new project: a folder and its index, in Longform's shape", np.path === "Writing/Harbour Lights/Index.md"
    && s.read(np.path).startsWith("---\nlongform:\n  format: scenes\n  title: Harbour Lights\n  sceneFolder: /\n  scenes: []\n  ignoredFiles: []\n"), s.read(np.path))
  const one = await op("writing-projects.create", { title: "A Poem", folder: "Writing", format: "single" })
  check("new project: a single note", one.path === "Writing/A Poem.md" && s.read(one.path).startsWith("---\nlongform:\n  format: single\n"), s.read(one.path))
  let dup = ""
  try { await op("writing-projects.create", { title: "Harbour Lights", folder: "Writing" }) } catch (e) { dup = String(e) }
  check("new project: a title taken refused", dup.includes("409"), dup)
  s.write("Essays/Chapter 10.md", "ten\n"); s.write("Essays/Chapter 2.md", "two\n"); s.write("Essays/Chapter 1.md", "one\n")
  await new Promise((r) => setTimeout(r, 600))
  const cv = await op("writing-projects.convert", { folder: "Essays" })
  check("a folder made a project: its notes as scenes, in number order", cv.path === "Essays/Index.md" && eq(m.arraysToScenes(fmOf(s.read(cv.path)).longform.scenes).map((x) => x.title), ["Chapter 1", "Chapter 2", "Chapter 10"]), s.read(cv.path))

  // drafts
  const nd = await op("writing-projects.draft.new", { project: DRAFT2, draft: "Draft 3" })
  check("new draft: beside it, the same title, scenes copied", nd.path === "Writing/Draft 3/Index.md" && fmOf(s.read(nd.path)).longform.title === "The Lighthouse Keeper; a novel"
    && fmOf(s.read(nd.path)).longform.draftTitle === "Draft 3" && s.read("Writing/Draft 3/scenes/Harbour.md").endsWith("Boats, rope, gulls.\n"), s.read(nd.path))

  // removing a scene: from the list (offered again), or to the trash
  await op("writing-projects.scene.remove", { project: NOVEL, scene: "Letters" })
  r = await state(); nov = byPath(NOVEL)
  check("remove: out of the list, its note offered again", !nov.scenes.some((x: { title: string }) => x.title === "Letters") && nov.unknown.includes("Letters"))
  await op("writing-projects.scene.remove", { project: NOVEL, scene: "The keeper's log", trash: true })
  check("remove with trash: the note's gone", !fs.existsSync(path.join(s.vault, "Writing/The Lighthouse Keeper/The keeper's log.md")))

  // a session counts what's written
  const A = "Writing/The Lighthouse Keeper/Arrival.md", w0 = (await state()).session.written[A] ?? 0
  s.write(A, `${s.read(A)}\nTwelve more words are here now, written in this very session today.\n`)
  let w1 = w0
  for (let i = 0; i < 20 && w1 === w0; i++) { await new Promise((r) => setTimeout(r, 250)); w1 = (await state()).session.written[A] ?? 0 }
  check("session: words written in a scene count (twelve)", w1 - w0 === 12, [w0, w1])
  const before2 = (await state()).session.written["Writing/Draft 3/scenes/Harbour.md"]
  check("session: copying a draft's scenes isn't writing", !before2, before2)

  // the agents' list
  const [, text] = await s.api("POST", "ops/writing-projects.list?format=text", { project: NOVEL })
  check("list: a project's scenes for agents", JSON.stringify(text).includes("Arrival"), text)
} finally { s.stop() }
done()
