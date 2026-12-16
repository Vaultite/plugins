// Vaultite's Dataview where Obsidian's plugins look for Obsidian's: on, enabled and loaded in app.plugins, with its api
// (pages by source, tasks, links, queries), index-ready and metadata-change, and gone once it's turned off. A made-up
// plugin waits for the index as Project Planner does. Installs Dataview and this layer; WRITES notes under "Qa dataview".
//   node plugin-compat/.test/qa/dataview.mjs <base url> <vault path>
import fs from "node:fs"
import path from "node:path"
import { apiAt, install, qa, until, vauAt } from "../../../qa.mjs"
const { args: [B0, VAULT], browser, check, watch, done } = await qa(import.meta.url)
const B = B0.endsWith("/") ? B0 : `${B0}/`
const api = apiAt(B), vau = vauAt(B)
for (const id of ["dataview", "plugin-compat"]) install(B, id)

const D = "Qa dataview", file = (rel) => path.join(VAULT, rel)
fs.rmSync(file(D), { recursive: true, force: true })
const write = (rel, text) => { fs.mkdirSync(path.dirname(file(`${D}/${rel}`)), { recursive: true }); fs.writeFileSync(file(`${D}/${rel}`), text) }
write("Projects/Lantern.md", "---\ntags: [project]\nstatus: active\nowner: Alice Park\n---\n\n# Lantern\n\n- [ ] Draft the brief [due:: 2026-12-20]\n    - [x] Ask Alice\n- [/] Book the venue\n\nNotes.\n")
write("Projects/Harbour.md", "---\ntags: [project]\nstatus: done\n---\nPart of [[Lantern]].\n\n- [x] Ship it ✅ 2026-11-02\n")
write("Archive/Old.md", "---\ntags: [project]\n---\n- [ ] Forgotten\n")

// A made-up Obsidian plugin that needs Dataview, as Project Planner asks for it.
const ID = "qa-dataview-reader", dir = file(`.obsidian/plugins/${ID}`)
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ id: ID, name: "Dataview reader", version: "1.0.0", minAppVersion: "1.0.0", description: "Made up.", author: "Alice Park" }))
fs.writeFileSync(path.join(dir, "main.js"), `const { Plugin } = require("obsidian")
module.exports = class extends Plugin {
  onload() {
    const p = this.app.plugins, probe = window.__dvProbe = { installed: "dataview" in p.manifests, enabled: p.enabledPlugins.has("dataview"), ready: false, changes: [] }
    const count = () => { probe.tasks = Array.from(p.plugins.dataview.api.pages('#project and -"${D}/Archive"')).flatMap((x) => x.file.tasks.values).map((t) => t.status + " " + t.text.split(" [")[0]) }
    if (p.plugins.dataview?.index?.initialized) { probe.ready = true; count() }
    else this.registerEvent(this.app.metadataCache.on("dataview:index-ready", () => { probe.ready = true; count() }))
    this.registerEvent(this.app.metadataCache.on("dataview:metadata-change", (type, f) => probe.changes.push(type + " " + f.path)))
    this.registerEvent(this.app.metadataCache.on("dataview:api-ready", (api) => { probe.apiReady = (probe.apiReady ?? 0) + (api === p.plugins.dataview?.api ? 1 : 100) }))
  }
}`)
let list = []
try { list = JSON.parse(fs.readFileSync(file(".obsidian/community-plugins.json"), "utf8")) } catch { /* none yet */ }
fs.writeFileSync(file(".obsidian/community-plugins.json"), JSON.stringify([...new Set([...list, ID])]))
await api("POST", "ops/plugin-compat.allow", { id: ID })
await api("POST", "plugin-compat/enable", { id: ID, on: true })

const page = watch(await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage(), { label: "desktop" })
await page.goto(B)
await until(() => page.evaluate(() => window.app?.workspace?.layoutReady), 30000)
const probe = () => page.evaluate(() => window.__dvProbe)
check("the plugin finds Dataview installed and on", await until(async () => (await probe())?.enabled && (await probe())?.installed, 15000), await probe())
check("it hears index-ready and reads the tasks", await until(async () => (await probe())?.ready, 15000), await probe())
check("pages('#project and -\"<folder>\"'): Lantern's and Harbour's tasks", JSON.stringify((await probe()).tasks?.sort())
  === JSON.stringify(["  Draft the brief", "/ Book the venue", "x Ask Alice", "x Ship it ✅ 2026-11-02"]), (await probe()).tasks)

const got = await page.evaluate(async (d) => {
  const app = window.app, dv = app.plugins.plugins.dataview, api = dv.api, L = `${d}/Projects/Lantern.md`
  const lh = api.page(L), brief = lh.file.tasks.values.find((t) => t.text.startsWith("Draft"))
  const table = await api.query(`TABLE status FROM "${d}/Projects" SORT file.name`)
  const md = await api.queryMarkdown(`LIST FROM #project WHERE status = "done"`)
  return {
    same: app.plugins.getPlugin("dataview") === dv && window.DataviewAPI === api, version: api.version.compare(">=", "0.5.0"),
    folder: api.pagePaths(`"${d}/Projects"`).array().sort(), bad: (() => { try { api.pages("#a and and"); return "no error" } catch (e) { return String(e.message) } })(),
    names: api.pages(`"${d}"`).file.name.array().sort(), inlinks: lh.file.inlinks.array().map((l) => l.path), linking: api.pagePaths(`[[${L}]]`).array(),
    owner: lh.owner, due: brief.due?.toISODate?.(), line: brief.line, parent: brief.children.map((c) => c.text), link: brief.link.path, status: lh.status,
    table: table.successful && table.value.headers.join(","), rows: table.successful && table.value.values.map((r) => r[1]),
    md: md.successful && md.value, luxon: typeof api.luxon.DateTime.now().toISODate(),
    csv: await api.io.csv(L).then(() => "no error", (e) => String(e.message)),
  }
}, D)
check("getPlugin, plugins.dataview and window.DataviewAPI are the same", got.same)
check("its version is Obsidian Dataview's", got.version)
check("a folder source", JSON.stringify(got.folder) === JSON.stringify([`${D}/Projects/Harbour.md`, `${D}/Projects/Lantern.md`]), got.folder)
check("a source it can't read throws", /couldn't read/.test(got.bad), got.bad)
check("pages().file.name reaches into every page", JSON.stringify(got.names) === JSON.stringify(["Harbour", "Lantern", "Old"]), got.names)
check("inlinks and a [[link]] source", got.inlinks[0] === `${D}/Projects/Harbour.md` && got.linking[0] === `${D}/Projects/Harbour.md`, got)
check("fields, a due date as luxon's, children", got.owner === "Alice Park" && got.status === "active" && got.due === "2026-12-20" && got.parent[0] === "Ask Alice", got)
check("a task's line counts from the file's top", got.line === 8, got.line)
check("a task's link is its note", got.link === `${D}/Projects/Lantern.md`, got.link)
check("query(): a table", got.table === "File,status" && JSON.stringify(got.rows) === JSON.stringify(["done", "active"]), got)
check("queryMarkdown(): Harbour", typeof got.md === "string" && got.md.includes("Harbour") && !got.md.includes("Lantern"), got.md)
check("api.luxon is luxon", got.luxon === "string")
check("io.csv, which it can't read, throws", /CSV/.test(got.csv), got.csv)

// A note changed: the pages follow, metadata-change says so.
const rev = await page.evaluate(() => window.app.plugins.plugins.dataview.index.revision)
write("Projects/Harbour.md", "---\ntags: [project]\nstatus: done\n---\nPart of [[Lantern]].\n\n- [x] Ship it ✅ 2026-11-02\n- [ ] Write it up\n")
check("a change: metadata-change for the note", await until(async () => (await probe()).changes.includes(`update ${D}/Projects/Harbour.md`), 10000), (await probe()).changes)
check("a change: its page has the new task, the revision moved", await page.evaluate(({ d, rev }) => {
  const dv = window.app.plugins.plugins.dataview
  return dv.index.revision > rev && dv.api.page(`${d}/Projects/Harbour.md`).file.tasks.length === 2
}, { d: D, rev }))

// Dataview off: Obsidian's plugins find it gone.
vau("plugin", "off", "dataview")
check("off: gone from app.plugins", await until(() => page.evaluate(() => !window.app.plugins.plugins.dataview && !window.app.plugins.enabledPlugins.has("dataview") && !("DataviewAPI" in window)), 15000))
vau("plugin", "on", "dataview")
check("on again: back", await until(() => page.evaluate(() => !!window.app.plugins.plugins.dataview?.api), 15000))
check("on again: api-ready, with its api", await until(async () => (await probe()).apiReady === 1, 15000), (await probe()).apiReady)

fs.rmSync(file(D), { recursive: true, force: true })
await done()
