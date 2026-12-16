// Obsidian's Dataview as its plugins reach it (app.plugins, its api and index, DataviewAPI, dataview:* events), served by
// the app's Dataview: its pages kept here (pages() answers at once, as Obsidian's), its queries run there.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { get, post } from "@vaultite"
import luxon from "../lib/luxon.js"
import type { App } from "./app.ts"
import { Component, type EventRef } from "./core.ts"
import { renderMarkdown } from "./render.ts"
import type { Manifest } from "./state.ts"

const { DateTime, Duration } = luxon
/** The Dataview its API is: plugins compare against it (api.version.compare). */
const VERSION = "0.5.68"
export const MANIFEST: Manifest = { id: "dataview", name: "Dataview", version: VERSION, minAppVersion: "0.13.11", author: "Vaultite",
  description: "Vaultite's Dataview, standing in for Obsidian's: its queries and pages for other plugins." }

// --- values, as Obsidian's Dataview has them (links, luxon's dates and durations, data arrays)

/** Dataview's link. A block's subpath is without its ^. */
export class Link {
  path: string; display?: string; subpath?: string; embed: boolean; type: "file" | "header" | "block"
  constructor(o: { path: string; display?: string; subpath?: string; embed?: boolean; type?: "file" | "header" | "block" }) {
    this.path = o.path; this.display = o.display; this.subpath = o.subpath; this.embed = !!o.embed; this.type = o.type ?? "file"
  }
  static file(path: string, embed = false, display?: string) { return new Link({ path, embed, display, type: "file" }) }
  static header(path: string, header: string, embed = false, display?: string) { return new Link({ path, embed, display, subpath: header, type: "header" }) }
  static block(path: string, block: string, embed = false, display?: string) { return new Link({ path, embed, display, subpath: block, type: "block" }) }
  static infer(linkpath: string, embed = false, display?: string) {
    const i = linkpath.indexOf("#")
    if (i < 0) return Link.file(linkpath, embed, display)
    const sub = linkpath.slice(i + 1)
    return sub.startsWith("^") ? Link.block(linkpath.slice(0, i), sub.slice(1), embed, display) : Link.header(linkpath.slice(0, i), sub, embed, display)
  }
  static fromObject(o: any) { return new Link(o) }
  equals(o: Link) { return !!o && this.path === o.path && this.type === o.type && this.subpath === o.subpath }
  toString() { return this.markdown() }
  toObject() { return { path: this.path, type: this.type, subpath: this.subpath, display: this.display, embed: this.embed } }
  withPath(path: string) { return new Link({ ...this, path }) }
  withDisplay(display?: string) { return new Link({ ...this, display }) }
  withHeader(header: string) { return Link.header(this.path, header, this.embed, this.display) }
  toFile() { return Link.file(this.path, this.embed, this.display) }
  toEmbed() { return new Link({ ...this, embed: true }) }
  fromEmbed() { return new Link({ ...this, embed: false }) }
  obsidianLink() {
    const p = this.path.replaceAll("|", "\\|"), s = this.subpath?.replaceAll("|", "\\|")
    return this.type === "header" ? `${p}#${s}` : this.type === "block" ? `${p}#^${s}` : p
  }
  fileName() { return this.path.replace(/^.*\//, "").replace(/\.md$/, "") }
  markdown() {
    const shown = this.display ?? `${this.fileName()}${this.type !== "file" ? ` > ${this.subpath}` : ""}`
    return `${this.embed ? "!" : ""}[[${this.obsidianLink()}|${shown}]]`
  }
}

const isDataArray = (v: any): boolean => v instanceof DataArray
const isPlain = (v: any) => !!v && typeof v === "object" && (v.constructor === Object || !v.constructor)
const typeOf = (v: any): string => v === null || v === undefined ? "null" : typeof v === "number" ? "number" : typeof v === "string" ? "string"
  : typeof v === "boolean" ? "boolean" : typeof v === "function" ? "function" : DateTime.isDateTime(v) ? "date" : Duration.isDuration(v) ? "duration"
  : v instanceof Link ? "link" : Array.isArray(v) || isDataArray(v) ? "array" : typeof HTMLElement !== "undefined" && v instanceof HTMLElement ? "html"
  : v.$widget ? "widget" : "object"
const ORDER = ["null", "boolean", "number", "string", "date", "duration", "link", "array", "object", "function", "html", "widget"]

function compareValue(a: any, b: any): number {
  if (a === undefined) a = null
  if (b === undefined) b = null
  const ta = typeOf(a), tb = typeOf(b)
  if (ta !== tb) return ORDER.indexOf(ta) - ORDER.indexOf(tb)
  switch (ta) {
    case "null": return 0
    case "string": return a.localeCompare(b)
    case "number": case "boolean": return a < b ? -1 : a > b ? 1 : 0
    case "date": return a.toMillis() - b.toMillis()
    case "duration": return a.toMillis() - b.toMillis()
    case "link": return a.path.toLowerCase().localeCompare(b.path.toLowerCase()) || (a.subpath ?? "").localeCompare(b.subpath ?? "")
    case "array": {
      const x = [...a], y = [...b]
      for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = compareValue(x[i], y[i]); if (c) return c }
      return x.length - y.length
    }
    case "object": {
      const ka = Object.keys(a).sort(), kb = Object.keys(b).sort(), c = compareValue(ka, kb)
      if (c) return c
      for (const k of ka) { const d = compareValue(a[k], b[k]); if (d) return d }
      return 0
    }
  }
  return 0
}

function deepCopy(v: any): any {
  if (Array.isArray(v)) return v.map(deepCopy)
  if (isDataArray(v)) return wrap(v.values.map(deepCopy))
  if (v instanceof Link) return new Link(v)
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepCopy(x)]))
  return v
}

function toText(v: any, depth = 0): string {
  switch (typeOf(v)) {
    case "null": return SETTINGS.renderNullAs
    case "string": return v
    case "number": case "boolean": return String(v)
    case "date": return v.toFormat(v.second || v.minute || v.hour ? SETTINGS.defaultDateTimeFormat : SETTINGS.defaultDateFormat)
    case "duration": return v.shiftTo("years", "months", "weeks", "days", "hours", "minutes", "seconds").normalize().toHuman()
    case "link": return v.markdown()
    case "array": return [...v].map((x) => toText(x, depth + 1)).join(", ")
    case "function": return "<function>"
    case "html": return v.outerHTML
    case "widget": return v.$widget === "dataview:list-pair" ? `${toText(v.key)}: ${toText(v.value)}` : String(v.markdown?.() ?? "<widget>")
    default: return depth > 3 ? "{…}" : `{ ${Object.entries(v).map(([k, x]) => `${k}: ${toText(x, depth + 1)}`).join(", ")} }`
  }
}

const truthy = (v: any): boolean => {
  const t = typeOf(v)
  return t === "number" ? v !== 0 : t === "string" ? v.length > 0 : t === "boolean" ? v : t === "null" ? false
    : t === "array" ? [...v].length > 0 : t === "object" ? Object.keys(v).length > 0 : t === "date" || t === "duration" ? v.toMillis() !== 0 : true
}

/** Dataview's Values: what each value is, as text, compared, copied. */
const Values = {
  typeOf, compareValue, deepCopy, isTruthy: truthy, toString: (v: any) => toText(v),
  isArray: (v: any) => Array.isArray(v) || isDataArray(v), isDate: (v: any) => DateTime.isDateTime(v), isDuration: (v: any) => Duration.isDuration(v),
  isLink: (v: any) => v instanceof Link, isString: (v: any) => typeof v === "string", isNumber: (v: any) => typeof v === "number",
  isBoolean: (v: any) => typeof v === "boolean", isNull: (v: any) => v === null || v === undefined, isFunction: (v: any) => typeof v === "function",
  isHtml: (v: any) => typeOf(v) === "html", isWidget: (v: any) => typeOf(v) === "widget", isObject: (v: any) => typeOf(v) === "object",
  wrapValue: (v: any) => ({ type: typeOf(v), value: v }),
}

type Fn<T, U> = (v: T, i: number, all: T[]) => U
const OWN = new Set(["where", "filter", "map", "flatMap", "mutate", "slice", "concat", "indexOf", "limit", "find", "findIndex", "includes", "join",
  "sort", "sortInPlace", "groupBy", "groupIn", "distinct", "every", "some", "none", "first", "last", "to", "into", "expand", "forEach", "length",
  "values", "array", "defaultComparator", "toString", "settings", "sum", "avg", "min", "max", "lwrap"])

/** Dataview's DataArray: an array whose unknown keys reach into each value (pages.file.name: every page's name). */
export class DataArray<T = any> {
  values: T[]
  settings = SETTINGS
  defaultComparator = compareValue
  constructor(values: T[]) { this.values = values }
  get length() { return this.values.length }
  lwrap<U>(xs: U[]) { return wrap(xs) }
  where(f: Fn<T, boolean>) { return wrap(this.values.filter(f)) }
  filter(f: Fn<T, boolean>) { return this.where(f) }
  map<U>(f: Fn<T, U>) { return wrap(this.values.map(f)) }
  flatMap<U>(f: Fn<T, U[]>) { return wrap(this.values.flatMap((v, i, a) => [...(f(v, i, a) ?? [])])) }
  mutate(f: Fn<T, void>) { this.values.forEach(f); return this }
  limit(n: number) { return wrap(this.values.slice(0, n)) }
  slice(a?: number, b?: number) { return wrap(this.values.slice(a, b)) }
  concat(o: DataArray<T> | T[]) { return wrap(this.values.concat(isDataArray(o) ? (o as DataArray<T>).values : o as T[])) }
  indexOf(x: T, from = 0) { return this.findIndex((v) => compareValue(v, x) === 0, from) }
  find(f: Fn<T, boolean>) { return this.values.find(f) }
  findIndex(f: Fn<T, boolean>, from = 0) { for (let i = from; i < this.values.length; i++) if (f(this.values[i], i, this.values)) return i; return -1 }
  includes(x: T) { return this.indexOf(x) >= 0 }
  join(sep = ", ") { return this.values.map((v) => toText(v)).join(sep) }
  sort<U>(key?: Fn<T, U>, dir?: "asc" | "desc", cmp: (a: U, b: U) => number = compareValue) {
    const k = key ?? ((v: T) => v as unknown as U), sign = dir === "desc" ? -1 : 1
    return wrap(this.values.map((v, i, a) => ({ v, k: k(v, i, a) })).sort((a, b) => sign * cmp(a.k, b.k)).map((x) => x.v))
  }
  sortInPlace<U>(key?: (v: T) => U, dir?: "asc" | "desc", cmp: (a: U, b: U) => number = compareValue) {
    const k = key ?? ((v: T) => v as unknown as U), sign = dir === "desc" ? -1 : 1
    this.values.sort((a, b) => sign * cmp(k(a), k(b)))
    return this
  }
  groupBy<U>(key: Fn<T, U>, cmp: (a: U, b: U) => number = compareValue) {
    const out: { key: U; rows: DataArray<T> }[] = []
    for (const { v, k } of this.values.map((v, i, a) => ({ v, k: key(v, i, a) })).sort((a, b) => cmp(a.k, b.k))) {
      const last = out[out.length - 1]
      if (last && cmp(last.key, k) === 0) last.rows.values.push(v)
      else out.push({ key: k, rows: wrap([v]) })
    }
    return wrap(out)
  }
  groupIn(key: (v: any) => any, cmp?: (a: any, b: any) => number): DataArray<any> {
    const grouped = this.values.length > 0 && this.values.every((v: any) => v && typeof v === "object" && "key" in v && "rows" in v)
    return grouped ? this.map((g: any) => ({ key: g.key, rows: wrap(isDataArray(g.rows) ? g.rows.values : g.rows).groupIn(key, cmp) })) : this.groupBy(key, cmp)
  }
  distinct<U>(key?: Fn<T, U>, cmp: (a: U, b: U) => number = compareValue) {
    const k = key ?? ((v: T) => v as unknown as U), seen: U[] = []
    return wrap(this.values.filter((v, i, a) => { const x = k(v, i, a); if (seen.some((s) => cmp(s, x) === 0)) return false; seen.push(x); return true }))
  }
  every(f: Fn<T, boolean>) { return this.values.every(f) }
  some(f: Fn<T, boolean>) { return this.values.some(f) }
  none(f: Fn<T, boolean>) { return !this.values.some(f) }
  first() { return this.values[0] }
  last() { return this.values[this.values.length - 1] }
  to(key: string) {
    const out: any[] = []
    for (const v of this.values as any[]) {
      const x = v?.[key]
      if (x === undefined || x === null) continue
      if (Array.isArray(x) || isDataArray(x)) out.push(...x)
      else out.push(x)
    }
    return wrap(out)
  }
  into(key: string) { return wrap((this.values as any[]).map((v) => v?.[key]).filter((x) => x !== undefined && x !== null)) }
  expand(key: string) {
    const out: any[] = [], queue: any[] = [...this.values]
    while (queue.length) {
      const next = queue.pop(), x = next?.[key]
      if (x === undefined || x === null) continue
      if (Array.isArray(x) || isDataArray(x)) queue.push(...x)
      else queue.push(x)
      out.push(next)
    }
    return wrap(out)
  }
  forEach(f: Fn<T, void>) { this.values.forEach(f) }
  sum() { return (this.values as any[]).reduce((a, b) => a + b, 0) }
  avg() { return this.sum() / this.values.length }
  min() { return Math.min(...(this.values as any[])) }
  max() { return Math.max(...(this.values as any[])) }
  array() { return [...this.values] }
  toString() { return this.join() }
  [Symbol.iterator]() { return this.values[Symbol.iterator]() }
}
const ARRAY: ProxyHandler<DataArray> = {
  get(t, k, r) {
    if (typeof k === "symbol" || OWN.has(k)) return Reflect.get(t, k, r)
    if (k === "constructor") return Array
    if (/^\d+$/.test(k)) return t.values[Number(k)]
    return t.to(k)
  },
}
export const wrap = <T>(xs: T[]): DataArray<T> => new Proxy(new DataArray(xs), ARRAY)

// --- the index: the app's Dataview pages, kept here

/** A value as the app's Dataview sends it (dataview's values.ts, Full and Wire). */
function value(x: any): any {
  if (x === null || typeof x !== "object") return x
  if (Array.isArray(x)) return x.map(value)
  switch (x.$) {
    case "link": {
      const sub: string | undefined = x.sub
      return new Link({ path: x.path, display: x.display, embed: x.embed, subpath: sub?.startsWith("^") ? sub.slice(1) : sub, type: !sub ? "file" : sub.startsWith("^") ? "block" : "header" })
    }
    case "date": return typeof x.t === "number" ? DateTime.fromMillis(x.t) : DateTime.fromISO(x.iso)
    case "day": return DateTime.fromISO(x.iso)
    case "dur": return x.parts ? Duration.fromObject(x.parts) : parseDuration(x.text) ?? x.text
    case "obj": return Object.fromEntries(Object.entries(x.v).map(([k, v]) => [k, value(v)]))
    case "item": return index.items.get(`${x.path}\n${x.line}`) ?? { text: x.text, status: x.status, task: x.status !== null, path: x.path, link: Link.file(x.path), children: [] }
    case "fn": return null
  }
  return x
}

type Exported = { fields: Record<string, unknown>; file: Record<string, unknown>; items: (Record<string, unknown> & { line: number; rel: number; children: number[] })[] }
/** A page as Obsidian's Dataview serializes it: its fields, `file` (its arrays as data arrays), its list items. */
function pageOf(x: Exported) {
  const items = x.items.map(({ rel: _rel, children: _c, ...it }) => {
    const o: any = Object.fromEntries(Object.entries(it).map(([k, v]) => [k, value(v)]))
    o.path = o.link?.path ?? x.file.path
    o.header = o.section
    o.real = o.task
    return o
  })
  const byLine = new Map(items.map((o) => [o.line, o]))
  items.forEach((o, i) => { o.children = x.items[i].children.map((l) => byLine.get(l)).filter(Boolean); o.subtasks = o.children })
  const file: any = Object.fromEntries(Object.entries(x.file).map(([k, v]) => [k, value(v)]))
  file.lists = items
  file.tasks = items.filter((o) => o.task)
  const page: any = { ...Object.fromEntries(Object.entries(x.fields).map(([k, v]) => [k, value(v)])), file }
  return { page, items: x.items.map((it, i) => [it.rel, items[i]] as const) }
}

const index = {
  initialized: false,
  revision: 0,
  /** Pages by path, as Obsidian's Dataview gives them (file.inlinks filled in from the others' outlinks). */
  pages: new Map<string, any>(),
  /** List items by `<path>\n<line in its body>`: a query's tasks are these. */
  items: new Map<string, any>(),
  touch() { this.revision++ },
}

function put(x: Exported) {
  const { page, items } = pageOf(x), path = page.file.path
  for (const k of [...index.items.keys()]) if (k.startsWith(`${path}\n`)) index.items.delete(k)
  for (const [rel, it] of items) index.items.set(`${path}\n${rel}`, it)
  index.pages.set(path, page)
}
function drop(path: string) {
  index.pages.delete(path)
  for (const k of [...index.items.keys()]) if (k.startsWith(`${path}\n`)) index.items.delete(k)
}
/** Each page's inlinks, and its file's arrays as data arrays (as Obsidian's Dataview's page() gives them). */
function linkUp() {
  const into = new Map<string, Link[]>()
  for (const p of index.pages.values()) {
    for (const l of [...p.file.outlinks ?? []] as Link[]) {
      if (l.path === p.file.path || !index.pages.has(l.path)) continue
      const xs = into.get(l.path) ?? []
      if (!xs.some((x) => x.path === p.file.path)) xs.push(Link.file(p.file.path))
      into.set(l.path, xs)
    }
  }
  for (const p of index.pages.values()) {
    p.file.inlinks = into.get(p.file.path) ?? []
    for (const [k, v] of Object.entries(p.file)) if (Array.isArray(v)) p.file[k] = wrap(v)
  }
}

let theApp: App | null = null
let loading: Promise<void> | null = null
const pending = new Set<string>()
const told: [string, any, string?][] = []
let everything = false, timer = 0

/** The whole index, once, as a plugin first reaches the API (Obsidian's Dataview has it as the app opens). */
const start = () => loading ??= (async () => {
  const app = theApp!
  try {
    const { pages } = await get<{ pages: Exported[] }>("dataview/pages")
    for (const x of pages) put(x)
    linkUp()
    index.initialized = true
    index.revision++
    app.metadataCache.trigger("dataview:index-ready")
  } catch (e) {
    console.warn("Dataview (Vaultite's, standing in for Obsidian's) couldn't read its pages: update Vaultite's Dataview", e)
    loading = null
  }
})()

/** Notes changed since: read again (all of them when names came or went: links may point elsewhere now). */
async function catchUp() {
  timer = 0
  await loading
  const app = theApp!, all = everything || pending.size > 50, paths = [...pending], said = told.splice(0)
  everything = false
  pending.clear()
  try {
    const { pages } = await get<{ pages: Exported[] }>(`dataview/pages${all ? "" : `?paths=${encodeURIComponent(paths.join("\n"))}`}`)
    if (all) { index.pages.clear(); index.items.clear() }
    const got = new Set(pages.map((x) => String(x.file.path)))
    for (const p of paths) if (!got.has(p)) drop(p)
    for (const x of pages) put(x)
    linkUp()
    index.revision++
    for (const [type, file, old] of said) app.metadataCache.trigger("dataview:metadata-change", type, file, old)
  } catch (e) { console.warn("Dataview: notes changed, but couldn't be read again", e) }
}
function later(type: string, file: any, old?: string, all = false) {
  if (!loading || file?.extension !== "md") return
  if (!told.some(([t, f]) => t === type && f === file)) told.push([type, file, old])
  if (all) everything = true
  else pending.add(file.path)
  if (!timer) timer = window.setTimeout(() => void catchUp(), 200)
}

// --- sources (FROM's): #tags, "folders" or "notes", [[links]] to a note, outgoing([[links]]), and, or, -

type Src = { k: "tag"; tag: string } | { k: "path"; path: string } | { k: "link"; target: string; out: boolean } | { k: "not"; s: Src } | { k: "and" | "or"; a: Src; b: Src } | { k: "all" }
function parseSource(text: string): Src {
  const toks = text.match(/"(?:[^"\\]|\\.)*"|!?\[\[[^\]]*\]\]|#[^\s()"]+|\(|\)|-|!|[^\s()"!-]+/g) ?? []
  let i = 0
  const fail = (why: string): never => { throw new Error(`Dataview: couldn't read the source '${text}': ${why}`) }
  const atom = (): Src => {
    const t = toks[i++]
    if (t === undefined) return fail("it ends too soon")
    if (t === "(") { const s = or(); if (toks[i++] !== ")") fail("a bracket isn't closed"); return s }
    if (t === "-" || t === "!") return { k: "not", s: atom() }
    if (t.startsWith("#")) return { k: "tag", tag: t.toLowerCase() }
    if (t.startsWith('"')) return { k: "path", path: t.slice(1, -1).replace(/\\(.)/g, "$1") }
    if (t.startsWith("[[")) return { k: "link", target: t.slice(2, -2), out: false }
    if (t.toLowerCase() === "outgoing" && toks[i] === "(") {
      i++
      const l = toks[i++]
      if (!l?.startsWith("[[") || toks[i++] !== ")") fail("outgoing() takes a [[link]]")
      return { k: "link", target: l!.slice(2, -2), out: true }
    }
    return fail(`'${t}' isn't a #tag, a "folder" or a [[link]]`)
  }
  const and = (): Src => { let s = atom(); while (toks[i]?.toLowerCase() === "and") { i++; s = { k: "and", a: s, b: atom() } } return s }
  const or = (): Src => { let s = and(); while (toks[i]?.toLowerCase() === "or") { i++; s = { k: "or", a: s, b: and() } } return s }
  if (!toks.length) return { k: "all" }
  const s = or()
  if (i < toks.length) fail(`'${toks[i]}' is left over`)
  return s
}

function matching(s: Src, origin: string): Set<string> {
  const all = () => new Set(index.pages.keys())
  switch (s.k) {
    case "all": return all()
    case "tag": return new Set([...index.pages.values()].filter((p) => [...p.file.tags].some((t: string) => t.toLowerCase() === s.tag)).map((p) => p.file.path))
    case "path": {
      const p = s.path.replace(/^\/+|\/+$/g, "")
      if (!p) return all()
      const file = index.pages.has(p) ? p : index.pages.has(`${p}.md`) ? `${p}.md` : null
      return file ? new Set([file]) : new Set([...index.pages.keys()].filter((k) => k.startsWith(`${p}/`)))
    }
    case "link": {
      const name = s.target.split("|")[0].split("#")[0].trim()
      const target = name ? theApp!.metadataCache.getFirstLinkpathDest(name, origin)?.path : origin
      const page = target ? index.pages.get(target) : null
      if (!page) return new Set()
      return new Set([...(s.out ? page.file.outlinks : page.file.inlinks)].map((l: Link) => l.path).filter((x) => index.pages.has(x)))
    }
    case "not": { const no = matching(s.s, origin); return new Set([...index.pages.keys()].filter((k) => !no.has(k))) }
    case "and": { const b = matching(s.b, origin); return new Set([...matching(s.a, origin)].filter((k) => b.has(k))) }
    case "or": return new Set([...matching(s.a, origin), ...matching(s.b, origin)])
  }
}

// --- parsing values as Dataview reads a field

const DUR = /(\d+(?:\.\d+)?)\s*(years?|yrs?|y|months?|mo|weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi
const UNIT: [RegExp, string][] = [[/^y/, "years"], [/^mo/, "months"], [/^w/, "weeks"], [/^d/, "days"], [/^h/, "hours"], [/^m/, "minutes"], [/^s/, "seconds"]]
function parseDuration(text: string) {
  const t = String(text ?? "").trim(), parts: Record<string, number> = {}
  let used = ""
  for (const m of t.matchAll(DUR)) { const u = UNIT.find(([r]) => r.test(m[2].toLowerCase()))![1]; parts[u] = (parts[u] ?? 0) + Number(m[1]); used += m[0] }
  return used && t.replace(DUR, "").replace(/[\s,]|and/gi, "") === "" ? Duration.fromObject(parts) : null
}
function parseDate(text: string) {
  const t = text.trim().toLowerCase(), now = DateTime.now()
  const named: Record<string, () => any> = { now: () => now, today: () => now.startOf("day"), tomorrow: () => now.startOf("day").plus({ days: 1 }),
    yesterday: () => now.startOf("day").minus({ days: 1 }), sow: () => now.startOf("week"), eow: () => now.endOf("week"), som: () => now.startOf("month"),
    eom: () => now.endOf("month"), soy: () => now.startOf("year"), eoy: () => now.endOf("year") }
  if (named[t]) return named[t]()
  if (!/^\d{4}-\d{2}/.test(t)) return null
  const d = DateTime.fromISO(text.trim().replace(" ", "T"))
  return d.isValid ? d : null
}
/** A field's text as Dataview reads it: a number, true or false, a [[link]], a date, a duration, else the text. */
function parseField(text: string): any {
  const t = String(text).trim()
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === "true"
  const l = /^(!?)\[\[([^\]|]*)(?:\|([^\]]*))?\]\]$/.exec(t)
  if (l) { const dest = theApp?.metadataCache.getFirstLinkpathDest(l[2].split("#")[0], ""); return Link.infer(dest ? dest.path + (l[2].includes("#") ? l[2].slice(l[2].indexOf("#")) : "") : l[2], !!l[1], l[3]) }
  return parseDate(t) ?? parseDuration(t) ?? t
}
const literal = (v: any): any => typeof v === "string" ? parseField(v) : Array.isArray(v) ? v.map(literal) : isPlain(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, literal(x)])) : v

// --- results as Markdown (Dataview's markdownTable, markdownList, markdownTaskList)

const cell = (v: any) => toText(v).replace(/\|/g, "\\|").replace(/\n/g, " ")
function markdownTable(headers: string[], values: any[][]) {
  return [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...[...values ?? []].map((r) => `| ${[...r].map(cell).join(" | ")} |`)].join("\n") + "\n"
}
function markdownList(values: any[] | DataArray, depth = 0): string {
  return [...values ?? []].map((v) => Array.isArray(v) || isDataArray(v) ? markdownList(v, depth + 1) : `${"    ".repeat(depth)}- ${toText(v)}\n`).join("")
}
function markdownTaskList(values: any[] | DataArray, depth = 0): string {
  return [...values ?? []].map((t: any) => {
    if (t && "key" in t && "rows" in t) return `${"#".repeat(Math.min(depth + 2, 6))} ${toText(t.key)}\n\n${markdownTaskList(t.rows, depth + 1)}\n`
    const line = `${"    ".repeat(depth)}- ${t.task ? `[${t.status ?? " "}] ` : ""}${t.text ?? toText(t)}\n`
    return line + markdownTaskList(t.children ?? [], depth + 1)
  }).join("")
}

// --- queries, run by the app's Dataview

type Answer = { error?: string; result?: any }
function result(r: any) {
  if (r.type === "table") {
    const group = r.headers[0] === "Group"
    return { type: "table", headers: r.headers, values: r.rows.map((x: any) => x.cells.map(value)), idMeaning: group ? { type: "group", name: "Group" } : { type: "path" } }
  }
  if (r.type === "list") {
    return { type: "list", primaryMeaning: { type: "path" },
      values: r.items.map((x: any) => x.id !== undefined && x.has ? { $widget: "dataview:list-pair", key: value(x.id), value: value(x.value) } : value(x.has ? x.value : x.id)) }
  }
  if (r.type === "task") {
    const task = (t: any) => index.items.get(`${t.path}\n${t.line}`) ?? value({ $: "item", ...t })
    return { type: "task", values: r.grouped ? r.groups.map((g: any) => ({ key: value(g.key), rows: g.tasks.map(task) })) : r.groups.flatMap((g: any) => g.tasks.map(task)) }
  }
  return { type: "calendar", values: r.items.map((x: any) => ({ date: DateTime.fromISO(x.date), link: value(x.link) })) }
}
type Outcome = { successful: true; value: any } | { successful: false; error: string }
const ok = (value: any): Outcome => ({ successful: true, value })
const failed = (error: string): Outcome => ({ successful: false, error })
const sure = (r: Outcome) => { if (!r.successful) throw new Error(r.error); return r.value }
const asText = (q: any) => { if (typeof q !== "string") throw new Error("Dataview here runs queries written as text"); return q }

const SETTINGS = {
  renderNullAs: "\\-", taskCompletionTracking: false, taskCompletionUseEmojiShorthand: false, taskCompletionText: "completion", taskCompletionDateFormat: "yyyy-MM-dd",
  recursiveSubTaskCompletion: false, warnOnEmptyResult: true, refreshEnabled: true, refreshInterval: 2500, defaultDateFormat: "MMMM dd, yyyy",
  defaultDateTimeFormat: "h:mm a - MMMM dd, yyyy", maxRecursiveRenderDepth: 4, tableIdColumnName: "File", tableGroupColumnName: "Group", showResultCount: true,
  allowHtml: true, inlineQueryPrefix: "=", inlineJsQueryPrefix: "$=", inlineQueriesInCodeblocks: true, enableInlineDataview: true, enableDataviewJs: false,
  enableInlineDataviewJs: false, prettyRenderInlineFields: true, prettyRenderInlineFieldsInLivePreview: true, dataviewJsKeyword: "dataviewjs",
}
const NO_EVAL = "Dataview's expressions run in Vaultite's Dataview, on its server: ask with query() instead"
const compare = (op: string, a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number)), c = x.map((n, i) => n - (y[i] ?? 0)).find((d) => d !== 0) ?? 0
  return op === "=" ? c === 0 : op === "!=" ? c !== 0 : op === ">" ? c > 0 : op === ">=" ? c >= 0 : op === "<" ? c < 0 : op === "<=" ? c <= 0 : false
}

/** Obsidian's DataviewApi, over the pages kept here and the app's Dataview's queries. */
export class DataviewApi {
  app: App
  index = index
  settings = SETTINGS
  value = Values
  widget = { listPair: (key: any, value: any) => ({ $widget: "dataview:list-pair", key, value }), externalLink: (url: string, display?: string) => ({ $widget: "dataview:external-link", url, display }) }
  luxon = luxon
  func: Record<string, (...a: any[]) => any> = {}
  version = { current: VERSION, compare: (op: string, other: string) => compare(op, VERSION, other) }
  io = {
    load: async (path: any, origin?: string) => { const f = this.app.vault.getFileByPath(this.io.normalize(path, origin)); return f ? this.app.vault.cachedRead(f) : undefined },
    csv: async (_path: any, _origin?: string): Promise<never> => { throw new Error("Dataview here doesn't read CSV files: io.csv isn't available") },
    normalize: (path: any, origin?: string) => { const p = path instanceof Link ? path.path : String(path); return this.app.metadataCache.getFirstLinkpathDest(p, origin ?? "")?.path ?? p },
  }
  constructor(app: App) { this.app = app }

  pagePaths(query?: string, origin?: string): DataArray<string> {
    let src: Src
    try { src = query?.trim() ? parseSource(query) : { k: "all" } } catch (e) { throw new Error(`Failed to parse query in 'pagePaths': ${(e as Error).message}`) }
    return wrap([...matching(src, origin ?? "")])
  }
  page(path: string | Link, origin?: string) {
    if (typeof path !== "string" && !(path instanceof Link)) throw new Error(`dv.page only handles string and link paths; was provided type '${typeof path}'`)
    const raw = path instanceof Link ? path.path : path
    const f = this.app.metadataCache.getFirstLinkpathDest(raw, origin ?? "") ?? this.app.vault.getFileByPath(raw)
    return f ? index.pages.get(f.path) : undefined
  }
  pages(query?: string, origin?: string) { return this.pagePaths(query, origin).flatMap((p) => { const x = index.pages.get(p); return x ? [x] : [] }) }
  array(raw: unknown) { return isDataArray(raw) ? raw as DataArray : wrap(Array.isArray(raw) ? raw : [raw]) }
  isArray(raw: unknown) { return Array.isArray(raw) || isDataArray(raw) }
  isDataArray(raw: unknown) { return isDataArray(raw) }
  fileLink(path: string, embed = false, display?: string) { return Link.file(path, embed, display) }
  sectionLink(path: string, section: string, embed = false, display?: string) { return Link.header(path, section, embed, display) }
  blockLink(path: string, block: string, embed = false, display?: string) { return Link.block(path, block, embed, display) }
  date(x: any) { return DateTime.isDateTime(x) ? x : x instanceof Link ? this.page(x)?.file.day ?? null : typeof x === "string" ? parseDate(x) : null }
  duration(x: any) { return Duration.isDuration(x) ? x : typeof x === "string" ? parseDuration(x) : null }
  parse(text: string) { return parseField(text) }
  literal(v: any) { return literal(v) }
  clone(v: any) { return deepCopy(v) }
  compare(a: any, b: any) { return compareValue(a, b) }
  equal(a: any, b: any) { return compareValue(a, b) === 0 }

  async query(source: any, origin?: string, _settings?: unknown) {
    try {
      const q = asText(source)
      const r = await get<Answer>(`dataview/query?q=${encodeURIComponent(q)}${origin ? `&path=${encodeURIComponent(origin)}` : ""}`)
      return r.error ? failed(r.error) : ok(result(r.result))
    } catch (e) { return failed((e as Error).message) }
  }
  async tryQuery(source: string, origin?: string, settings?: unknown) { return sure(await this.query(source, origin, settings)) }
  async queryMarkdown(source: any, origin?: string, _settings?: unknown) {
    try {
      const r = await post<{ text?: string }>("ops/dataview.query", { query: asText(source), ...(origin ? { path: origin } : {}) })
      return ok(String(r.text ?? ""))
    } catch (e) { return failed(String((e as Error).message).replace(/^Dataview: /, "")) }
  }
  async tryQueryMarkdown(source: string, origin?: string, settings?: unknown) { return sure(await this.queryMarkdown(source, origin, settings)) }
  evaluate(_expression: string, _context?: unknown, _origin?: string) { return failed(NO_EVAL) }
  tryEvaluate(expression: string, context?: unknown, origin?: string) { return sure(this.evaluate(expression, context, origin)) }
  evaluateInline(_expression: string, _origin: string) { return failed(NO_EVAL) }

  async execute(source: string, el: HTMLElement, comp: Component, path: string) {
    const r = await this.queryMarkdown(source, path)
    await renderMarkdown(r.successful ? r.value : `Dataview: ${r.error}`, el, path, comp)
  }
  async executeJs(_code: string, el: HTMLElement, comp: Component, path: string) { await renderMarkdown("_(DataviewJS isn't run here: the code stays as it is in the note.)_", el, path, comp) }
  async list(values: any, el: HTMLElement, comp: Component, path: string) { await renderMarkdown(markdownList(values ?? []), el, path, comp) }
  async table(headers: string[], values: any, el: HTMLElement, comp: Component, path: string) { await renderMarkdown(markdownTable(headers, values ?? []), el, path, comp) }
  async taskList(tasks: any, groupByFile = true, el: HTMLElement, comp: Component, path: string) {
    const ts = [...tasks ?? []]
    const grouped = groupByFile && !ts.some((t: any) => t && "rows" in t) ? wrap(ts).groupBy((t: any) => Link.file(t.path)).array() : ts
    await renderMarkdown(markdownTaskList(grouped), el, path, comp)
  }
  async renderValue(v: any, el: HTMLElement, comp: Component, path: string, _inline = false) { await renderMarkdown(toText(v), el, path, comp) }
  markdownTable(headers: string[], values: any) { return markdownTable(headers, values ?? []) }
  markdownList(values: any) { return markdownList(values ?? []) }
  markdownTaskList(values: any) { return markdownTaskList(values ?? []) }
}

/** What Obsidian's plugins find at app.plugins.plugins.dataview: the plugin, its api and index (whose first touch reads
 *  the pages), its settings. */
export class DataviewPlugin extends Component {
  app: App
  manifest = MANIFEST
  settings = SETTINGS
  private _api: DataviewApi
  private refs: EventRef[] = []
  constructor(app: App) {
    super()
    this.app = app; this._api = new DataviewApi(app)
  }
  /** Loaded once it's in app.plugins, as Obsidian loads a plugin: api-ready, as Dataview says it, to those listening
   *  (Kanban draws its boards again). */
  onload() {
    const app = this.app, v = app.vault, m = app.metadataCache
    theApp = app
    this.refs = [m.on("changed", (f: any) => later("update", f)), v.on("create", (f: any) => later("update", f, undefined, true)),
      v.on("delete", (f: any) => later("delete", f, undefined, true)), v.on("rename", (f: any, old: string) => later("rename", f, old, true))]
    Object.defineProperty(window, "DataviewAPI", { configurable: true, get: () => this.api })
    // (only when one listens: the api's first touch reads every page)
    if (m._ev["dataview:api-ready"]?.length) m.trigger("dataview:api-ready", this.api)
  }
  get api() { void start(); return this._api }
  get index() { void start(); return index }
  onunload() {
    for (const r of this.refs) r.e.offref(r)
    if (Object.getOwnPropertyDescriptor(window, "DataviewAPI")?.configurable) delete (window as any).DataviewAPI
    if (timer) clearTimeout(timer)
    timer = 0; loading = null; theApp = null
    index.pages.clear(); index.items.clear(); index.initialized = false
  }
}
