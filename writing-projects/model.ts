// A writing project as Longform keeps it (github.com/kevboh/longform, docs/INDEX_FILE.md): a note whose frontmatter has a
// `longform` entry. Read as it is and written back in the same shape, so the same vault opens in either.
import { stringify } from "yaml"

export type Scene = { title: string; indent: number }
export type Format = "scenes" | "single"
export type Project = {
  path: string; format: Format; title: string; titleInFrontmatter: boolean; draftTitle: string | null
  workflow: string | null; sceneFolder: string; scenes: Scene[]; ignoredFiles: string[]; sceneTemplate: string | null
  /** Keys of the `longform` entry this plugin doesn't know (kept as they are when it writes). */
  extra: Record<string, unknown>
  /** The entry's keys in the order the note had them, kept when it's written back. */
  order?: string[]
}
const KNOWN = new Set(["format", "title", "draftTitle", "workflow", "sceneFolder", "scenes", "sceneTemplate", "ignoredFiles"])

export const stem = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "")
export const dirOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")))

/** A vault path from parts, as Obsidian's normalizePath and then `.`/`..` resolved ("" is the vault's top). */
export function joinPath(...parts: string[]) {
  const out: string[] = []
  for (const seg of parts.join("/").replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue
    if (seg === "..") out.pop()
    else out.push(seg)
  }
  return out.join("/")
}

const scalar = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : null)

/** Longform's nested lists ([a, [b, c], d]) as scenes with their indent: a nested list is one level in. */
export function arraysToScenes(raw: unknown): Scene[] {
  const out: Scene[] = []
  const walk = (list: unknown[], indent: number) => {
    for (const x of list) {
      if (Array.isArray(x)) walk(x, indent + 1)
      else { const t = scalar(x); if (t !== null && t !== "") out.push({ title: t, indent: Math.max(0, indent) }) }
    }
  }
  if (Array.isArray(raw)) walk(raw, 0)
  return out
}

/** Scenes as nested lists: a scene one level deeper goes in the list at the end of its parent's (made if there's none). */
export function scenesToArrays(scenes: Scene[]): unknown[] {
  const root: unknown[] = []
  for (const s of scenes) {
    let at = root
    for (let d = 0; d < s.indent; d++) {
      const last = at[at.length - 1]
      if (Array.isArray(last)) at = last
      else { const next: unknown[] = []; at.push(next); at = next }
    }
    at.push(s.title)
  }
  return root
}

/** The project a note's `longform` entry describes, or null when it isn't one (no entry, an unknown format). */
export function parseProject(path: string, entry: unknown): Project | null {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null
  const e = entry as Record<string, unknown>
  const format = e.format === "scenes" || e.format === "single" ? e.format : null
  if (!format) return null
  const title = scalar(e.title)
  const extra = Object.fromEntries(Object.entries(e).filter(([k]) => !KNOWN.has(k)))
  const list = (v: unknown) => (Array.isArray(v) ? v.map(scalar).filter((x): x is string => !!x) : [])
  return {
    path, format, title: title || stem(path), titleInFrontmatter: !!title, draftTitle: scalar(e.draftTitle) || null,
    workflow: scalar(e.workflow) || null, sceneFolder: scalar(e.sceneFolder) ?? "/", scenes: format === "scenes" ? arraysToScenes(e.scenes) : [],
    ignoredFiles: list(e.ignoredFiles), sceneTemplate: scalar(e.sceneTemplate) || null, extra, order: Object.keys(e),
  }
}

/** The `longform` entry in the order Longform writes its keys, unknown keys after. */
export function entryOf(p: Project): Record<string, unknown> {
  const e: Record<string, unknown> = { format: p.format }
  if (p.titleInFrontmatter) e.title = p.title
  if (p.draftTitle) e.draftTitle = p.draftTitle
  if (p.workflow) e.workflow = p.workflow
  if (p.format === "scenes") {
    e.sceneFolder = p.sceneFolder
    e.scenes = scenesToArrays(p.scenes)
    if (p.sceneTemplate) e.sceneTemplate = p.sceneTemplate
    e.ignoredFiles = p.ignoredFiles
  }
  const all: Record<string, unknown> = { ...e, ...p.extra }, order = p.order ?? []
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length)
  const keys = Object.keys(all).map((k, i) => [k, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([k]) => k)
  return Object.fromEntries(keys.map((k) => [k, all[k]]))
}

// ---------- YAML, as Obsidian writes frontmatter: two spaces, lists under their key, double quotes when needed

const AMBIGUOUS = /^(?:y|n|yes|no|on|off|true|false|null|~|[-+]?(?:\.?\d[\d_.:eE+-]*|\.inf|\.nan)|\d{4}-\d\d-\d\d.*|0[xob].*)$/i
export function yamlScalar(v: unknown): string {
  if (v === null || v === undefined) return "null"
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  const s = String(v)
  const plain = stringify(s, { lineWidth: 0, singleQuote: false }).replace(/\n$/, "")
  if (plain.includes("\n") || plain.startsWith("|") || plain.startsWith(">")) return JSON.stringify(s)
  if (!/^["']/.test(plain) && AMBIGUOUS.test(s)) return JSON.stringify(s)
  return plain.startsWith("'") ? JSON.stringify(s) : plain
}

function yamlValue(v: unknown, pad: string): string[] {
  if (Array.isArray(v)) {
    if (!v.length) return ["[]"]
    return v.flatMap((x) => {
      if (Array.isArray(x)) {
        if (!x.length) return [`${pad}- []`]
        const [first, ...rest] = yamlValue(x, `${pad}  `)
        return [`${pad}- ${first.trimStart()}`, ...rest]
      }
      if (x && typeof x === "object") {
        const [first, ...rest] = yamlMap(x as Record<string, unknown>, `${pad}  `)
        return [`${pad}- ${first.trimStart()}`, ...rest]
      }
      return [`${pad}- ${yamlScalar(x)}`]
    })
  }
  if (v && typeof v === "object") return Object.keys(v).length ? yamlMap(v as Record<string, unknown>, pad) : ["{}"]
  return [yamlScalar(v)]
}

function yamlMap(m: Record<string, unknown>, pad: string): string[] {
  return Object.entries(m).filter(([, v]) => v !== undefined).flatMap(([k, v]) => {
    const key = `${pad}${yamlScalar(k)}:`
    const lines = yamlValue(v, `${pad}  `)
    const inline = lines.length === 1 && (!(v && typeof v === "object") || lines[0] === "[]" || lines[0] === "{}")
    return inline ? [`${key} ${lines[0].trimStart()}`] : [key, ...lines]
  })
}

/** `longform:` and its entry, as lines of a frontmatter. */
export const longformYaml = (entry: Record<string, unknown>) => yamlMap({ longform: entry }, "").join("\n")

const FM = /^---\r?\n([\s\S]*?\r?\n)?---[ \t]*(\r?\n|$)/

/** A note's text with its `longform` entry replaced by `entry`, every other line as it was; a note without one gets it
 *  at the top of its frontmatter (a note without frontmatter, a new one). */
export function withEntry(text: string, entry: Record<string, unknown>): string {
  const block = longformYaml(entry)
  const m = FM.exec(text)
  if (!m) return `---\n${block}\n---\n${text ? (text.startsWith("\n") ? text : `\n${text}`) : ""}`
  const lines = m[1] ? m[1].replace(/\r?\n$/, "").split(/\r?\n/) : []
  const start = lines.findIndex((l) => /^longform\s*:/.test(l))
  if (start < 0) lines.unshift(...block.split("\n"))
  else {
    let end = start + 1
    while (end < lines.length && (lines[end].trim() === "" || /^[ \t]/.test(lines[end]) || /^-(?:\s|$)/.test(lines[end]))) end++
    // (blank lines just before the next key stay with it)
    while (end > start + 1 && lines[end - 1].trim() === "") end--
    lines.splice(start, end - start, ...block.split("\n"))
  }
  return `---\n${lines.join("\n")}\n---${m[2] || "\n"}${text.slice(m[0].length)}`
}

// ---------- where scenes are, and which of a folder's notes belong

/** The folder a project's scenes are in, from the vault's top. */
export const sceneFolderOf = (p: Project) => joinPath(dirOf(p.path), p.sceneFolder)
export const scenePath = (p: Project, title: string) => joinPath(sceneFolderOf(p), `${title}.md`)

/** One of `ignoredFiles` as a test of a name: * stands for any run of characters, ? for one. */
export function ignoredTest(pattern: string): RegExp {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\/&=!,]/g, "\\$&")
  return new RegExp(`^${pattern.split("*").map((part) => part.split("?").map(esc).join(".")).join(".*")}$`)
}

/** Notes in the scene folder that are neither scenes nor ignored, nor the index itself: Longform offers to add them. */
export function unknownFiles(p: Project, namesInFolder: string[]): string[] {
  if (p.format !== "scenes") return []
  const known = new Set(p.scenes.map((s) => s.title)), tests = p.ignoredFiles.filter(Boolean).map(ignoredTest)
  const self = dirOf(p.path) === sceneFolderOf(p) ? stem(p.path) : null
  return namesInFolder.filter((n) => n !== self && !known.has(n) && !tests.some((t) => t.test(n))).sort(naturalCompare)
}

export const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })

/** Characters a scene's or project's name can't have: Longform's (: \ /), and those other apps refuse in file names. */
export const BAD_NAME = /[\\/:*"<>|?#^[\]]/
export function nameProblem(name: string): string | null {
  const n = name.trim()
  if (!n) return "Give it a name"
  if (BAD_NAME.test(n)) return "A name can't have any of \\ / : * \" < > | ? # ^ [ ]"
  if (n.startsWith(".")) return "A name can't start with a dot"
  return null
}

// ---------- the scene list's changes (each returns a new list)

/** Each scene's number as its place in the outline: 1, 1.1, 1.2, 2 (a level skipped counts as 1). */
export function numberScenes(scenes: Scene[]): number[][] {
  let n: number[] = []
  return scenes.map(({ indent }) => {
    n = n.slice(0, indent + 1)
    while (n.length < indent) n.push(1)
    n[indent] = (n.length > indent ? n[indent] : 0) + 1
    return [...n]
  })
}

/** The index past scene `i` and the scenes nested under it (deeper, right after it). */
export function subtreeEnd(scenes: Scene[], i: number) {
  let j = i + 1
  while (j < scenes.length && scenes[j].indent > scenes[i].indent) j++
  return j
}

/** Scene `i` one level in (`delta` 1) or out (-1): never below 0, nor more than one deeper than the scene above it. */
export function indentScene(scenes: Scene[], i: number, delta: number): Scene[] {
  if (!scenes[i]) return scenes
  const max = i === 0 ? 0 : scenes[i - 1].indent + 1
  const indent = Math.max(0, Math.min(max, scenes[i].indent + delta))
  return scenes.map((s, k) => (k === i ? { ...s, indent } : s))
}

/** Scenes `from`..`count` moved to slot `to` (an index of the list as it is, 0..length: before that scene), the first
 *  at `indent` (the rest keep their depth under it); `indent` capped at one deeper than the scene that ends up above. */
export function moveScenes(scenes: Scene[], from: number, to: number, indent?: number, count = 1): Scene[] {
  if (from < 0 || from >= scenes.length) return scenes
  count = Math.max(1, Math.min(count, scenes.length - from))
  const moving = scenes.slice(from, from + count)
  const rest = [...scenes.slice(0, from), ...scenes.slice(from + count)]
  const at = Math.max(0, Math.min(rest.length, to > from ? to - count : to))
  const above = rest[at - 1]
  const want = Math.max(0, Math.min(indent ?? moving[0].indent, above ? above.indent + 1 : 0))
  const shift = want - moving[0].indent
  const moved = moving.map((s) => ({ ...s, indent: Math.max(0, s.indent + shift) }))
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}

/** Scene `i` (and those nested under it, `withChildren`) one place up (-1) or down (1), past its neighbour's subtree. */
export function stepScene(scenes: Scene[], i: number, dir: -1 | 1, withChildren = true): Scene[] {
  const count = withChildren ? subtreeEnd(scenes, i) - i : 1
  if (dir < 0) {
    if (i === 0) return scenes
    return moveScenes(scenes, i, i - 1, scenes[i].indent, count)
  }
  const after = i + count
  if (after >= scenes.length) return scenes
  return moveScenes(scenes, i, after + 1, scenes[i].indent, count)
}

/** A new scene before or after scene `rel` (at its depth), or at the end. */
export function insertScene(scenes: Scene[], title: string, at: "before" | "after" | "end" = "end", rel = -1): Scene[] {
  if (at === "end" || !scenes[rel]) return [...scenes, { title, indent: 0 }]
  const i = at === "before" ? rel : rel + 1
  return [...scenes.slice(0, i), { title, indent: scenes[rel].indent }, ...scenes.slice(i)]
}

/** A scene renamed in the list (Longform follows renames of scene notes), only if the new name isn't there already. */
export function renameScene(scenes: Scene[], from: string, to: string): Scene[] | null {
  if (!scenes.some((s) => s.title === from) || scenes.some((s) => s.title === to)) return null
  return scenes.map((s) => (s.title === from ? { ...s, title: to } : s))
}

/** The neighbour of scene `i` to open: next or previous, or the nearest at the same depth (Longform's "at indent"). */
export function neighbour(scenes: Scene[], i: number, dir: -1 | 1, sameIndent = false): number {
  for (let j = i + dir; j >= 0 && j < scenes.length; j += dir) if (!sameIndent || scenes[j].indent === scenes[i].indent) return j
  return -1
}
