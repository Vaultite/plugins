// Compile: workflows of steps, with the ids and options Longform's compile documents (github.com/kevboh/longform), so a
// workflow from its settings runs here. Scene steps, then one join, then manuscript steps.
import { joinPath, numberScenes, type Project } from "./model.ts"

export type Kind = "Scene" | "Join" | "Manuscript"
export type OptionType = "Text" | "Boolean" | "MultilineText"
export type StepOption = { id: string; name: string; description: string; type: OptionType; default: string | boolean }
export type SceneInput = { path: string; name: string; contents: string; indentationLevel?: number; numbering?: number[] }
export type ManuscriptInput = { contents: string }
export type Workflow = { name: string; description: string; steps: { id: string; optionValues: Record<string, unknown> }[] }
export type StepContext = {
  kind: Kind; optionValues: Record<string, unknown>; projectPath: string; project: Project
  /** Saves a note (write-to-note): a vault path, its text, whether to open it. */
  write: (path: string, text: string, open: boolean) => Promise<void> | void
}
type Run = (input: SceneInput[] | ManuscriptInput, ctx: StepContext) => SceneInput[] | ManuscriptInput | Promise<ManuscriptInput>
export type Step = { id: string; name: string; description: string; kinds: Kind[]; options: StepOption[]; run: Run }

/** A step that changes each scene's text, or the manuscript's, the same way. */
const textStep = (id: string, name: string, description: string, options: StepOption[], fn: (s: string, o: Record<string, unknown>) => string): Step => ({
  id, name, description, kinds: ["Scene", "Manuscript"], options,
  run: (input, ctx) => (ctx.kind === "Scene"
    ? (input as SceneInput[]).map((s) => ({ ...s, contents: fn(s.contents, ctx.optionValues) }))
    : { ...(input as ManuscriptInput), contents: fn((input as ManuscriptInput).contents, ctx.optionValues) }),
})
const bool = (id: string, name: string, description: string): StepOption => ({ id, name, description, type: "Boolean", default: true })

/** Text without the frontmatter at its top. */
export const stripFrontmatter = (s: string) => s.replace(/^---\r?\n(?:[^\n]*\r?\n)*?---[ \t]*(?=\r?\n|$)/, "")
export function removeComments(s: string, md = true, html = true) {
  if (md) s = s.replace(/%%[\s\S]*?%%/g, "")
  if (html) s = s.replace(/<!--[\s\S]*?-->/g, "")
  return s
}
export const removeStrikethroughs = (s: string) => s.replace(/~~[^\n]*?~~/g, "")

/** [[Note]] as Note, [[Note|Shown]] as Shown; embeds (![[...]]) and an empty [[]] stay as they are. */
export const replaceWikiLinks = (s: string) =>
  s.replace(/(!?)\[\[([^[\]]*)\]\]/g, (all, bang: string, inner: string) => {
    if (bang || !inner) return all
    const bar = inner.indexOf("|")
    return bar < 0 ? inner : inner.slice(bar + 1).replace(/\|/g, "")
  })

/** [text](address) as text; images (![alt](address)) stay. */
export const replaceExternalLinks = (s: string) =>
  s.replace(/(!?)\[([^[\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?)\)/g, (all, bang: string, text: string) => (bang ? all : text))

/** Task lines (- [ ] and - [x], with *, + or numbers too) and a blank line after each, except inside code fences. */
export function removeTasks(s: string): string {
  const out: string[] = []
  let fence = "", skipBlank = false
  for (const line of s.split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) { out.push(line); if (f && f[0] === fence[0] && f.length >= fence.length && !line.trim().slice(f.length).trim()) fence = ""; continue }
    if (f) { fence = f; out.push(line); skipBlank = false; continue }
    if (/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(line)) { skipBlank = true; continue }
    if (skipBlank && !line.trim()) { skipBlank = false; continue }
    skipBlank = false
    out.push(line)
  }
  return out.join("\n")
}

/** A scene's title line from Prepend title's format: $1 the title, $2 its number (1.2), $3{x} x once per level. */
export function formatTitle(format: string, s: SceneInput): string {
  let title = format
  const m = format.match(/\$3{(?<torepeat>.*)}/)
  if (m) title = title.replace(/\$3{(?<torepeat>.*)}/, (m.groups?.torepeat ?? "").repeat((s.indentationLevel ?? -1) + 1))
  title = title.replace("$1", () => s.name)
  if (s.numbering) title = title.replace("$2", () => s.numbering!.join("."))
  return title
}

/** Where Save as note writes: from the vault's top with a leading /, else from the project's folder (../ goes up). */
export function resolveTarget(projectFolder: string, target: string): string {
  let t = target.trim()
  if (!t) throw new Error("Save as note needs an output path")
  if (!t.split("/").pop()!.includes(".")) t += ".md"
  if (t.startsWith("/")) return joinPath(t)
  if (/(^|\/)\.\.\//.test(t) && t.split("/").filter((x) => x === "..").length > projectFolder.split("/").filter(Boolean).length)
    throw new Error(`Save as note's output path ${target} goes above the vault`)
  if (/^\.\/.*\/\.\//.test(t) || /^\.\/\.\//.test(t)) throw new Error(`Save as note's output path ${target} isn't a path`)
  return joinPath(projectFolder, t)
}

export const STEPS: Step[] = [
  textStep("strip-frontmatter", "Strip frontmatter", "Removes the YAML frontmatter from each scene or the manuscript.", [], stripFrontmatter),
  textStep("remove-comments", "Remove comments", "Removes Markdown (%% %%) and HTML (<!-- -->) comments.",
    [bool("remove-markdown-comments", "Remove Markdown comments", "Remove %% comments %%"), bool("remove-html-comments", "Remove HTML comments", "Remove <!-- comments -->")],
    (s, o) => removeComments(s, o["remove-markdown-comments"] !== false, o["remove-html-comments"] !== false)),
  textStep("remove-links", "Remove links", "Keeps the words of [[wikilinks]] and [external](links), without the links.",
    [bool("remove-wikilinks", "Remove wikilinks", "Remove brackets from [[wikilinks]]"), bool("remove-external-links", "Remove external links", "Keep only the text of [links](https://…)")],
    (s, o) => {
      if (o["remove-wikilinks"] !== false) s = replaceWikiLinks(s)
      if (o["remove-external-links"] !== false) s = replaceExternalLinks(s)
      return s
    }),
  textStep("remove-strikethroughs", "Remove strikethroughs", "Removes ~~struck-through~~ text.", [], removeStrikethroughs),
  textStep("remove-tasks", "Remove checkboxes", "Removes task lines (- [ ] and - [x]).", [], removeTasks),
  {
    id: "prepend-title", name: "Prepend title", description: "Puts each scene's title above its text.", kinds: ["Scene"],
    options: [
      { id: "format", name: "Title format", type: "Text", default: "$1",
        description: "$1 is the scene's title, $2 its number (1, 1.1…), and $3{#} repeats # once per level: $3{#} $1 makes headings." },
      { id: "separator", name: "Separator", type: "Text", default: "\n\n", description: "Text between the title and the scene (\\n is a new line)." },
    ],
    run: (input, ctx) => (input as SceneInput[]).map((s) => ({
      ...s, contents: `${formatTitle(String(ctx.optionValues.format ?? "$1"), s)}${String(ctx.optionValues.separator ?? "\n\n")}${s.contents}`,
    })),
  },
  {
    id: "concatenate-text", name: "Concatenate text", description: "Joins the scenes, in order, into one manuscript.", kinds: ["Join"],
    options: [{ id: "separator", name: "Separator", type: "Text", default: "\n\n", description: "Text between scenes (\\n is a new line)." }],
    run: (input, ctx) => {
      if (!Array.isArray(input)) throw new Error("Concatenate text joins scenes: put it before the manuscript steps")
      return { contents: input.map((s) => s.contents).join(String(ctx.optionValues.separator ?? "\n\n")) }
    },
  },
  {
    id: "add-frontmatter", name: "Add frontmatter", description: "Puts YAML frontmatter on top of the manuscript.", kinds: ["Manuscript"],
    options: [{ id: "frontmatter", name: "Frontmatter", type: "MultilineText", default: "", description: "The YAML lines, without the --- around them." }],
    run: (input, ctx) => ({ contents: ["---", String(ctx.optionValues.frontmatter ?? ""), "---", (input as ManuscriptInput).contents].join("\n") }),
  },
  {
    id: "write-to-note", name: "Save as note", description: "Saves the manuscript as a note.", kinds: ["Manuscript"],
    options: [
      { id: "target", name: "Output path", type: "Text", default: "manuscript.md",
        description: "From the project's folder, or the vault's top when it starts with /. $1 is the project's title." },
      { id: "open-after", name: "Open after compiling", type: "Boolean", default: true, description: "Open the manuscript when it's saved." },
    ],
    run: async (input, ctx) => {
      const target = String(ctx.optionValues.target ?? "manuscript.md").replace("$1", () => ctx.project.title)
      await ctx.write(resolveTarget(ctx.projectPath, target), (input as ManuscriptInput).contents, ctx.optionValues["open-after"] !== false)
      return input as ManuscriptInput
    },
  },
]
export const stepById = (id: string) => STEPS.find((s) => s.id === id)

export const DEFAULT_WORKFLOWS: Record<string, Workflow> = {
  "Default Workflow": {
    name: "Default Workflow",
    description: "Strips frontmatter and links, puts each scene's title over it as a heading, joins the scenes and saves manuscript.md.",
    steps: [
      { id: "strip-frontmatter", optionValues: {} },
      { id: "remove-links", optionValues: { "remove-wikilinks": true, "remove-external-links": true } },
      { id: "prepend-title", optionValues: { format: "$3{#} $1", separator: "\n\n" } },
      { id: "concatenate-text", optionValues: { separator: "\\n\\n---\\n\\n" } },
      { id: "write-to-note", optionValues: { target: "manuscript.md", "open-after": true } },
    ],
  },
}

/** A step's options with its defaults filled in, and "\n" typed in a text option read as a new line (as Longform). */
export function optionsOf(step: Step, values: Record<string, unknown> = {}) {
  return Object.fromEntries(step.options.map((o) => {
    const v = values[o.id] ?? o.default
    return [o.id, typeof v === "string" ? v.split("\\n").join("\n") : v]
  }))
}

/** Each step's kind in a workflow (a step of several kinds runs as the one its place allows), or what's wrong with it
 *  and at which step. */
export function checkWorkflow(w: Workflow, multi: boolean): { kinds: Kind[]; error: string | null; at: number } {
  const kinds: Kind[] = []
  let joined = false
  for (let i = 0; i < w.steps.length; i++) {
    const step = stepById(w.steps[i].id)
    if (!step) return { kinds, at: i, error: `Step ${w.steps[i].id} isn't one this app runs (a user script?): remove or replace it` }
    const has = (k: Kind) => step.kinds.includes(k)
    let k: Kind | null
    if (!multi) k = has("Scene") ? "Scene" : has("Manuscript") ? "Manuscript" : null
    else if (!joined) k = has("Join") ? "Join" : has("Scene") ? "Scene" : null
    else k = has("Manuscript") ? "Manuscript" : null
    if (!k) {
      const error = !multi ? "A single-note project has no scenes to join: remove the Join step"
        : !joined ? (i === 0 ? "The first step must be a Scene or Join step: compiling starts with every scene"
          : "A Manuscript step must come after a Join step: it works on one text, not the scenes")
        : "A Scene or Join step can't come after the Join step: by then there's one text"
      return { kinds, at: i, error }
    }
    if (k === "Join") joined = true
    kinds.push(k)
  }
  return { kinds, at: 0, error: null }
}

/** A project's scenes (or its one note) as compiling starts: their text read by `read` (null: not there, skipped). */
export async function inputsOf(p: Project, read: (path: string) => Promise<string | null> | string | null, scenePath: (title: string) => string) {
  if (p.format === "single") return [{ path: p.path, name: p.title, contents: (await read(p.path)) ?? "" }]
  const numbers = numberScenes(p.scenes), out: SceneInput[] = [], missing: string[] = []
  for (const [i, s] of p.scenes.entries()) {
    const path = scenePath(s.title), contents = await read(path)
    if (contents === null) missing.push(s.title)
    else out.push({ path, name: s.title, contents, indentationLevel: s.indent, numbering: numbers[i] })
  }
  return Object.assign(out, { missing })
}

/** Runs a workflow over a project's inputs: the manuscript's text as the last step left it (for a single-note project,
 *  its one note's), and what each step did, for the status. */
export async function runWorkflow(p: Project, w: Workflow, inputs: SceneInput[], ctx: Omit<StepContext, "kind" | "optionValues" | "project">) {
  const { kinds, error, at } = checkWorkflow(w, p.format === "scenes")
  if (error) throw new Error(`${w.name}, step ${at + 1}: ${error}`)
  let current: SceneInput[] | ManuscriptInput = inputs
  for (const [i, s] of w.steps.entries()) {
    const step = stepById(s.id)!, c: StepContext = { ...ctx, project: p, kind: kinds[i], optionValues: optionsOf(step, s.optionValues) }
    try {
      if (p.format === "single" && kinds[i] === "Manuscript") {
        const arr = current as SceneInput[]
        arr[0] = { ...arr[0], ...(await step.run({ contents: arr[0].contents }, c) as ManuscriptInput) }
      } else current = await step.run(current, c)
    } catch (e) {
      throw new Error(`${step.name} (step ${i + 1}): ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return Array.isArray(current) ? current.map((x) => x.contents).join("\n\n") : current.contents
}
