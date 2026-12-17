// Obsidian's API doing what it says, in the lab's page (the probe plugin hands over the module): files, events,
// metadata, links, the file manager, the adapter, ES5 subclasses, the editor's positions, post-processors over a note
// being read. WRITES "Api test/": lab only.
//   node behaviour.mjs <base url>
import { apiAt, palette, qa, until, wait } from "../../../qa.mjs"

const { args: [B0], browser, check, done } = await qa(import.meta.url)
const B = B0.endsWith("/") ? B0 : `${B0}/`
const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage()
const errs = []
page.on("pageerror", (e) => errs.push(String(e.stack ?? e).slice(0, 300)))
await page.goto(B)
await until(() => page.evaluate(() => !!window.__probe && window.app?.workspace?.layoutReady), 90000, 500)
const run = (fn, arg) => page.evaluate(`(async () => { const { obsidian: o, app } = window.__probe; const arg = ${JSON.stringify(arg ?? null)}; try { return await (${fn})(o, app, arg) } catch (e) { return { thrown: String(e && e.stack || e) } } })()`)

await run(async (o, app) => { for (const f of [...app.vault.getFiles()].filter((f) => f.path.startsWith("Api test/"))) await app.vault.delete(f) })

const r1 = await run(async (o, app) => {
  const ev = []
  const refs = [app.vault.on("create", (f) => ev.push(`create ${f.path}`)), app.metadataCache.on("changed", (f, data) => ev.push(`changed ${f.path} ${data.length}`)),
    app.metadataCache.on("resolved", () => ev.push("resolved"))]
  if (!app.vault.getFolderByPath("Api test")) await app.vault.createFolder("Api test")
  const b = await app.vault.create("Api test/B.md", "# B\n\nSome text ^blk\n\n## Sub\n\nmore\n")
  const a = await app.vault.create("Api test/A.md", "---\ntags: [x, y]\naliases: [Alpha]\n---\n# A\n\nSee [[B]] and [[B#Sub]] and [[Nowhere]] #inline\n\n- [ ] task one\n  - [x] child ^c1\n")
  await new Promise((r) => setTimeout(r, 300))
  refs.forEach((x) => x.e.offref(x))
  const c = app.metadataCache.getFileCache(a)
  return { ev, same: app.vault.getFileByPath("Api test/A.md") === a, links: c?.links?.map((l) => l.link), tags: o.getAllTags(c), fm: c?.frontmatter,
    resolved: app.metadataCache.resolvedLinks["Api test/A.md"], unresolved: app.metadataCache.unresolvedLinks["Api test/A.md"],
    tasks: c?.listItems?.map((l) => [l.task, l.parent]), blocks: Object.keys(c?.blocks ?? {}), sub: o.resolveSubpath(app.metadataCache.getFileCache(b), "#Sub")?.current?.heading,
    blk: o.resolveSubpath(app.metadataCache.getFileCache(b), "#^blk")?.type, dest: app.metadataCache.getFirstLinkpathDest("B", "Api test/A.md")?.path,
    linktext: app.metadataCache.fileToLinktext(b, "Api test/A.md"), mdlink: app.fileManager.generateMarkdownLink(b, "Api test/A.md", "#Sub", "bee"),
    backlinks: app.metadataCache.getBacklinksForFile(b).keys() }
})
check("create: same object, events", r1.same && r1.ev.some((e) => e.startsWith("create Api test/A.md")) && r1.ev.some((e) => e.startsWith("changed Api test/A.md")), r1)
check("metadata: links, tags, frontmatter", JSON.stringify(r1.links) === JSON.stringify(["B", "B#Sub", "Nowhere"]) && r1.tags?.join() === "#x,#y,#inline" && r1.fm?.aliases?.[0] === "Alpha", r1)
check("links resolved and unresolved", r1.resolved?.["Api test/B.md"] === 2 && r1.unresolved?.Nowhere === 1, r1)
// (a child's parent is its item's line; a top item's is minus its list's first line, minus one: the file's lines,
// the frontmatter the server adds included)
check("list items and blocks", r1.tasks?.[0]?.[0] === " " && r1.tasks[1]?.[0] === "x" && r1.tasks[1][1] > 0 && r1.tasks[0][1] === -(r1.tasks[1][1] + 1) && r1.blocks.includes("c1"), r1)
check("subpaths", r1.sub === "Sub" && r1.blk === "block", r1)
check("link resolution and text", r1.dest === "Api test/B.md" && r1.linktext === "B" && r1.mdlink === "[[B#Sub|bee]]" && r1.backlinks.includes("Api test/A.md"), r1)

// Obsidian's order: vault create/modify first, then the note's metadata and one "changed", then "resolved"; a plugin
// handling both create and changed builds once (Map View's markers did twice).
const r1b = await run(async (o, app) => {
  const ev = [], P = "Api test/Once.md", mine = (f) => f.path === P, fm = (f) => app.metadataCache.getFileCache(f)?.frontmatter?.n ?? null
  const refs = [app.vault.on("create", (f) => mine(f) && ev.push(["create", app.metadataCache.getFileCache(f)])), app.vault.on("modify", (f) => mine(f) && ev.push(["modify", fm(f)])),
    app.metadataCache.on("changed", (f, data, c) => mine(f) && ev.push(["changed", c?.frontmatter?.n ?? null, fm(f)])), app.metadataCache.on("resolved", () => ev.push(["resolved"]))]
  const f = await app.vault.create(P, "---\nn: 1\n---\nfirst\n")
  await new Promise((r) => setTimeout(r, 1500))
  const made = ev.splice(0)
  await app.vault.modify(f, "---\nn: 2\n---\nsecond\n")
  await new Promise((r) => setTimeout(r, 1500))
  refs.forEach((x) => x.e.offref(x))
  return { made: JSON.stringify(made.slice(0, 3)), more: made.slice(3).filter(([e]) => e !== "resolved").length, changed: JSON.stringify(ev.filter(([e]) => e !== "resolved")) }
})
check("a new note: one create (metadata not in yet), one changed with it, then resolved",
  r1b.made === JSON.stringify([["create", null], ["changed", 1, 1], ["resolved"]]) && r1b.more === 0, r1b)
check("a changed note: modify sees the old metadata, one changed the new", r1b.changed === JSON.stringify([["modify", 1], ["changed", 2, 2]]), r1b)

const r2 = await run(async (o, app) => {
  const a = app.vault.getFileByPath("Api test/A.md")
  let renamed = null
  const ref = app.vault.on("rename", (f, old) => { renamed = [f === a, old, f.path] })
  await app.fileManager.renameFile(a, "Api test/A2.md")
  app.vault.offref(ref)
  await app.fileManager.processFrontMatter(a, (fm) => { fm.status = "done"; delete fm.aliases })
  const text = await app.vault.read(a)
  await app.vault.process(a, (t) => t + "\nappended\n")
  return { renamed, path: a.path, basename: a.basename, inMap: app.vault.getAbstractFileByPath("Api test/A2.md") === a, old: app.vault.getAbstractFileByPath("Api test/A.md"), text, after: (await app.vault.read(a)).endsWith("appended\n") }
})
check("rename keeps the object, says the old path", JSON.stringify(r2.renamed) === JSON.stringify([true, "Api test/A.md", "Api test/A2.md"]) && r2.inMap && r2.old === null && r2.basename === "A2", r2)
check("processFrontMatter keeps the body", /status: done/.test(r2.text) && !/aliases/.test(r2.text) && r2.text.includes("See [[B]]") && r2.after, r2)

const r3 = await run(async (o, app) => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255])
  const f = await app.vault.createBinary("Api test/bin.dat", bytes.buffer)
  const back = new Uint8Array(await app.vault.readBinary(f))
  await app.vault.adapter.write(".api-test/state.json", JSON.stringify({ a: 1 }))
  const read = await app.vault.adapter.read(".api-test/state.json")
  const ex = await app.vault.adapter.exists(".api-test/state.json")
  const list = await app.vault.adapter.list(".api-test")
  await app.vault.adapter.rmdir(".api-test", true)
  const gone = !(await app.vault.adapter.exists(".api-test"))
  const att = await app.fileManager.getAvailablePathForAttachment("pic.png", "Api test/A2.md")
  return { bin: [...back].join(), read, ex, list, gone, att, cfg: app.vault.getConfig("attachmentFolderPath"), b64: o.arrayBufferToBase64(bytes.buffer) }
})
check("binary round trip", r3.bin === "0,1,2,250,255" && r3.b64 === "AAEC+v8=", r3)
check("adapter on hidden files", r3.read === '{"a":1}' && r3.ex && r3.list?.files?.includes(".api-test/state.json") && r3.gone, r3)
check("attachment path follows app.json", r3.cfg === "Attachments" && r3.att === "Attachments/pic.png", r3)

// cachedRead: reads asked together (and the notes read ahead with them) each get their own file's text, and a note
// changed elsewhere, while a read of it is on its way, reads as it is now once its modify event is out.
const rc = await run(async (o, app) => {
  const fs = [] // (the server gives a new note frontmatter)
  for (let i = 0; i < 30; i++) fs.push(await app.vault.create(`Api test/C${i}.md`, `cached ${i}\n`))
  app.vault.text.clear()
  const first = await app.vault.cachedRead(fs[5]), all = await Promise.all([...fs, ...fs].map((f) => app.vault.cachedRead(f)))
  app.vault.text.delete(fs[1].path)
  const modified = new Promise((r) => { const ref = app.vault.on("modify", (f) => { if (f === fs[1]) { app.vault.offref(ref); r(true) } }) })
  const old = app.vault.cachedRead(fs[1])
  await fetch(`${location.origin}/api/file`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: fs[1].path, text: "changed 1\n" }) })
  const heard = await Promise.race([modified, new Promise((r) => setTimeout(() => r(false), 10000))])
  await old
  const after = await app.vault.cachedRead(fs[1])
  await app.vault.modify(fs[2], "changed 2\n")
  return { first, own: all.every((t, i) => t.endsWith(`\ncached ${i % 30}\n`)), heard, after, mine: await app.vault.cachedRead(fs[2]) }
})
check("cachedRead: concurrent reads each return their own file's text", rc.first?.endsWith("\ncached 5\n") && rc.own, rc)
check("cachedRead: current text after a modify", rc.heard && /^changed 1\n?$/.test(rc.after) && rc.mine === "changed 2\n", rc)

const r4 = await run(async (o, app) => {
  function Old(a, m) { o.Plugin.call(this, a, m); this.mine = 1 }
  Old.prototype = Object.create(o.Plugin.prototype); Old.prototype.constructor = Old
  const p = new Old(app, { id: "x", name: "X" })
  const ES5 = function (a) { var _this = o.Modal.call(this, a) || this; _this.extra = 2; return _this }
  Object.setPrototypeOf(ES5, o.Modal); ES5.prototype = Object.create(o.Modal.prototype, { constructor: { value: ES5 } })
  const m = new ES5(app)
  const c = new o.Component(); const child = new o.Component(); let unloaded = 0
  child.onunload = () => { unloaded++ }; c.addChild(child); c.load(); c.registerInterval(window.setInterval(() => {}, 1000)); c.unload()
  const deb = []; const d = o.debounce((x) => deb.push(x), 20, true); d(1); d(2); await new Promise((r) => setTimeout(r, 60))
  return { plugin: p instanceof o.Plugin && p.app === app && p.manifest.id === "x" && p.mine === 1, modal: m instanceof o.Modal && !!m.modalEl && m.extra === 2, unloaded, deb,
    req: await o.requestUrl({ url: location.origin + "/api/plugins" }).json.then((j) => Array.isArray(j)).catch((e) => String(e)) }
})
check("ES5 subclasses of Plugin and Modal", r4.plugin && r4.modal, r4)
check("Component unloads children", r4.unloaded === 1 && r4.deb.join() === "2", r4)
check("requestUrl's promise has .json", r4.req === true, r4)
const r4b = await run(async (o) => {
  const stray = []
  const on = (e) => stray.push(String(e.reason).slice(0, 120))
  window.addEventListener("unhandledrejection", on)
  // (a page that isn't JSON: its text, no parse unless asked; a 404 that isn't JSON fails with its status)
  const text = await o.requestUrl({ url: location.origin + "/" }).text
  const failed = await o.requestUrl({ url: location.origin + "/no/such/file.png" }).then(() => null, (e) => ({ status: e.status, msg: e.message, text: typeof e.text }))
  const kept = await o.requestUrl({ url: location.origin + "/no/such/file.png", throw: false })
  const asked = (() => { try { return kept.json } catch (e) { return e.name } })()
  await new Promise((r) => setTimeout(r, 300))
  window.removeEventListener("unhandledrejection", on)
  return { html: /^<!doctype/i.test(text), failed, kept: kept.status, asked, stray }
})
check("requestUrl: non-JSON answers parse only when asked, errors keep their status", r4b.html && r4b.failed?.status === 404 && /status 404/.test(r4b.failed.msg)
  && r4b.failed.text === "string" && r4b.kept === 404 && r4b.asked === "SyntaxError" && !r4b.stray.length, r4b)
const r4c = await run(async () => {
  const r = await fetch(`${location.origin}/api/plugin-compat/config/read?optional=1&path=${encodeURIComponent(".obsidian/no-such.json")}`)
  return { status: r.status, body: await r.json() }
})
await run(async () => { window.__probe.plugin.registerEditorExtension([]) })
const probeReport = await until(async () => Object.values(await (await fetch(`${B}api/plugin-compat/report`)).json())
  .flatMap((c) => c?.results ?? []).find((x) => x.id === "probe" && x.editorExtensions), 20000, 1000).catch(() => null)
check("the load report says a plugin added editor extensions", !!probeReport, probeReport)
check("absent settings files read as none, not a 404", r4c.status === 200 && r4c.body.base64 === null, r4c)

// Obsidian's CLI: a plugin's command, run from vau in the open window with its flags as text (writing as it goes).
await run(async (o, app, _a) => {
  window.__probe.plugin.registerCliHandler("probe:echo", "Says its flags back", { name: { value: "<name>", description: "who", required: true }, loud: { description: "shout" } },
    async (p) => `hi ${p.name}${p.loud === "true" ? "!" : ""} (${(await app.vault.create(`Api test/Cli ${Date.now()}.md`, p.name)).path})`)
})
const api = apiAt(B), cli = (body) => api("POST", "ops/plugin-compat.cli", body).catch((e) => ({ error: String(e) }))
const listed = await cli({}), echoed = await cli({ command: "probe:echo", flags: { name: "Alice", loud: true } }), short = await cli({ command: "probe:echo" })
const res = (r) => r?.result ?? r
check("cli: a plugin's command is listed, runs with its flags, and says what it needs", res(listed)?.some?.((c) => c.command === "probe:echo" && c.flags.name.required)
  && /^hi Alice! \(Api test\/Cli \d+\.md\)$/.test(res(echoed)?.output ?? "") && /needs --name/.test(JSON.stringify(short)), { listed, echoed, short })

// The editor: a note with frontmatter, positions in the whole file's lines.
await page.evaluate(() => { location.hash = `#file/${encodeURIComponent("Api test/B.md")}` })
await wait(1500)
await page.evaluate(() => { location.hash = `#file/${encodeURIComponent("Api test/A2.md")}` })
await until(() => page.evaluate(() => window.app.workspace.activeEditor?.file?.path === "Api test/A2.md"), 15000, 300).catch(() => {})
const r5 = await run(async (o, app) => {
  const ed = app.workspace.activeEditor?.editor
  if (!ed) return { none: true }
  const v = ed.getValue(), n = v.split("\n").findIndex((l) => l.startsWith("# A"))
  const line = ed.getLine(n)
  ed.replaceRange("Title ", { line: n, ch: 2 })
  const after = ed.getLine(n), off = ed.posToOffset({ line: n, ch: 0 }), back = ed.offsetToPos(off)
  return { starts: v.startsWith("---\n"), line, after, back, n, cm: ed.cm.state.doc.toString().includes("# Title A") }
})
const r6 = await run(async (o, app) => {
  const ed = app.workspace.activeEditor?.editor
  if (!ed) return { none: true }
  const n = ed.getValue().split("\n").findIndex((l) => l.startsWith("See"))
  ed.setSelection({ line: n, ch: 0 }, { line: n, ch: 3 })
  const sel = ed.getSelection(), list = ed.listSelections()
  ed.transaction({ changes: [{ from: { line: n, ch: 0 }, to: { line: n, ch: 3 }, text: "Read" }], selection: { from: { line: n, ch: 4 } } })
  const word = ed.wordAt({ line: n, ch: 1 }), cur = ed.getCursor()
  ed.setCursor(n, 0); ed.exec("goEnd")
  const end = ed.getCursor().ch === ed.getLine(n).length
  const info = ed.cm.state.field(o.editorInfoField, false)
  const view = ed.cm.state.field(o.editorEditorField, false)
  const mv = app.workspace.getActiveViewOfType(o.MarkdownView), viewField = ed.cm.state.field(o.editorViewField, false)
  return { sel, list: list[0]?.head?.ch, line: ed.getLine(n).slice(0, 4), word: word && ed.getRange(word.from, word.to), cur, end, info: info?.file?.path, view: view?.state === ed.cm.state,
    isView: info instanceof o.MarkdownView && viewField instanceof o.MarkdownView, title: viewField?.getDisplayText?.(), leaf: info?.leaf === mv?.leaf && !!mv, type: info?.getViewType?.() }
})
check("editor selections, transactions, words, commands", r6.sel === "See" && r6.list === 3 && r6.line === "Read" && r6.word === "Read" && r6.cur?.ch === 4 && r6.end, r6)
check("editor fields: info and view", r6.info === "Api test/A2.md" && r6.view === true, r6)
check("a note's editor field is its MarkdownView (instanceof, title, leaf)", r6.isView && r6.title === "A2" && r6.leaf && r6.type === "markdown", r6)
const r7 = await run(async (o, app) => ({
  daily: app.internalPlugins.getPluginById("daily-notes")?.instance?.options, on: !!app.internalPlugins.getEnabledPluginById("daily-notes"),
  templates: app.internalPlugins.getEnabledPluginById("templates")?.options?.folder, newParent: app.fileManager.getNewFileParent("Api test/A2.md").path,
  cmd: app.commands.findCommand("editor:toggle-bold")?.name ?? null, manifests: Object.keys(app.plugins.manifests).length,
  installed: (await (await fetch(`${location.origin}/api/plugin-compat/plugins`)).json()).length, scope: app.scope.register(["Mod"], "F9", () => false) && true,
}))
check("core plugins' options from .obsidian/", r7.daily?.folder === "Daily" && r7.daily?.template === "Templates/Daily" && r7.on && r7.templates === "Templates", r7)
check("new notes go where app.json says", r7.newParent === "Notes", r7)
check("Obsidian's core commands by id, every installed manifest", !!r7.cmd && r7.manifests >= r7.installed, r7)
check("editor lines are the file's", r5.starts && r5.line === "# A" && r5.after === "# Title A" && r5.back?.line === r5.n && r5.cm, r5)

// Obsidian's private parts popular plugins use: leaves of one split, the title bar's sidebar toggles, vault.exists,
// onCleanCache, isVimEnabled, the protocol handlers' map (plugins wrap its get).
const rp = await run(async (o, app) => {
  const ws = app.workspace, mine = new o.WorkspaceSplit(ws, "vertical"), a = new o.WorkspaceLeaf(app), b = new o.WorkspaceLeaf(app)
  mine.insertChild(0, a); mine.insertChild(1, b)
  const walked = [], stopped = ws.iterateLeaves(mine, (l) => { walked.push(l === a ? "a" : "b"); return true })
  let roots = 0; ws.iterateLeaves(ws.rootSplit, () => { roots++ })
  const ids = [mine.id, ws.rootSplit.id, ws.leftSplit.id].every((x) => typeof x === "string" && x) && ws.rootSplit.resizeHandleEl instanceof HTMLElement
  const copy = ws.rightSidebarToggleButtonEl.cloneNode(true), was = ws.rightSplit.collapsed
  ws.rightSidebarToggleButtonEl.click(); const toggled = ws.rightSplit.collapsed !== was; ws.rightSplit.toggle()
  let clean = false; app.metadataCache.onCleanCache(() => { clean = true })
  const handler = () => {}; window.__probe.plugin.registerObsidianProtocolHandler("probe-uri", handler)
  const fn = ws.protocolHandlers.get("probe-uri") === handler
  return { walked, stopped, ids, roots: roots === ws.rootSplit.children.length, copy: copy.classList.contains("mod-right"), toggled, clean,
    exists: [await app.vault.exists("Api test/B.md"), await app.vault.exists("Api test/none.md"), await app.vault.exists(".obsidian/app.json")],
    vim: app.isVimEnabled() === !!app.vault.getConfig("vimMode"), fn }
})
check("workspace.iterateLeaves walks one split's leaves, stops on true; splits have ids, resize handles", rp.walked?.join() === "a" && rp.stopped === true && rp.roots && rp.ids, rp)
check("the sidebar toggle buttons clone and toggle their split", rp.copy && rp.toggled, rp)
check("vault.exists, metadataCache.onCleanCache, app.isVimEnabled", rp.exists?.join() === "true,false,true" && rp.clean && rp.vim, rp)
check("protocolHandlers maps each action to its handler, as Obsidian's", rp.fn === true, rp)

const r8 = await run(async (o, app) => {
  const seen = [], ref = app.workspace.on("file-open", (f) => seen.push(f?.path ?? null))
  // (a note left before it's drawn: plugins hear of the one shown after it, last)
  location.hash = `#file/${encodeURIComponent("Api test/B.md")}`
  await new Promise((r) => setTimeout(r, 30))
  location.hash = `#file/${encodeURIComponent("Api test/A2.md")}`
  await new Promise((r) => setTimeout(r, 3000))
  app.workspace.offref(ref)
  return { seen }
})
check("file-open: the note shown last is the last one announced", r8.seen.at(-1) === "Api test/A2.md", r8)

// Reading: each block of the note goes to post-processors as Obsidian's section (its lines, the frontmatter's
// pre.frontmatter), only one that changed shows as drawn, and its children unload when the note is edited.
await run(async (o, app) => {
  await app.vault.create("Api test/R.md", "---\ntags: [r]\n---\n# Reading\n\nFirst paragraph.\n\nmark me, please\n\n- one\n- two\n")
  const seen = window.__readingSeen = []
  class Child extends o.MarkdownRenderChild { onunload() { seen.push("unloaded") } }
  window.__readingFn = (el, ctx) => {
    if (ctx.sourcePath !== "Api test/R.md") return
    const info = ctx.getSectionInfo(el)
    seen.push([el.className.split(" ").find((c) => /^el-|^mod-frontmatter$/.test(c)), info?.lineStart, info?.lineEnd, ctx.frontmatter?.tags?.[0] ?? null, !!el.querySelector("pre.frontmatter")])
    if (el.textContent.includes("mark me")) { el.querySelector("p").createSpan({ cls: "probe-mark", text: "!" }); ctx.addChild(new Child(el)) }
  }
  o.MarkdownPreviewRenderer.registerPostProcessor(window.__readingFn)
})
await page.evaluate(() => { location.hash = `#file/${encodeURIComponent("Api test/R.md")}` })
await wait(2500)
await palette(page, "Switch to reading view")
const shown = () => page.evaluate(() => ({ seen: window.__readingSeen, marked: !!document.querySelector(".cm-content .cm-block-read .probe-mark"),
  drawn: document.querySelectorAll(".cm-content .cm-block-read").length, lines: [...document.querySelectorAll(".cm-content > .cm-line")].map((l) => l.textContent).filter(Boolean) }))
const r9 = await until(async () => { const r = await shown(); return r.marked && r }, 10000) || await shown()
// (the lines as the file has them: the server adds to its frontmatter)
const rl = (await run(async (o, app) => app.vault.read(app.vault.getFileByPath("Api test/R.md")))).split("\n"), at = (t) => rl.indexOf(t)
const sec = (cls) => JSON.stringify(r9.seen?.find((x) => Array.isArray(x) && x[0] === cls))
check("reading: post-processors get each section with its lines", sec("mod-frontmatter") === JSON.stringify(["mod-frontmatter", 0, at("# Reading") - 1, "r", true])
  && sec("el-h1") === JSON.stringify(["el-h1", at("# Reading"), at("# Reading"), "r", false]) && sec("el-ul") === JSON.stringify(["el-ul", at("- one"), at("- two"), "r", false]), { r9, rl })
check("reading: only the block a post-processor changed is drawn by it", r9.marked && r9.drawn === 1 && r9.lines.includes("First paragraph."), r9)
await palette(page, "Switch to live preview")
const r10 = await until(async () => { const r = await shown(); return r.seen.includes("unloaded") && !r.drawn && r }, 5000) || await shown()
check("editing: the note's source, the block's children unloaded", r10.seen?.includes("unloaded") && !r10.drawn && r10.lines.some((l) => l.includes("mark me")), r10)
await run(async (o) => { o.MarkdownPreviewRenderer.unregisterPostProcessor(window.__readingFn) })

// Reading: a callout and a table, which the editor draws itself, get their sections too.
await run(async (o, app) => {
  await app.vault.create("Api test/C.md", "# Drawn\n\n> [!note] Opal\n> Kept in the safe.\n\n| Gem | Carat |\n| --- | --- |\n| Ruby | 2 |\n")
  const seen = window.__drawnSeen = []
  window.__drawnFn = (el, ctx) => {
    const what = el.querySelector(".callout") ? "callout" : el.querySelector("table") ? "table" : null
    const info = what && ctx.getSectionInfo(el)
    if (info) seen.push([what, info.lineStart, info.lineEnd, info.text.includes("\n# Drawn\n")])
  }
  o.MarkdownPreviewRenderer.registerPostProcessor(window.__drawnFn)
})
await page.evaluate(() => { location.hash = `#file/${encodeURIComponent("Api test/C.md")}` })
const r11 = await until(() => page.evaluate(() => { const s = window.__drawnSeen; return s.some((x) => x[0] === "callout") && s.some((x) => x[0] === "table") && s }), 10000)
  || await page.evaluate(() => window.__drawnSeen)
const cl = (await run(async (o, app) => app.vault.read(app.vault.getFileByPath("Api test/C.md")))).split("\n"), cat = (t) => cl.findIndex((l) => l.startsWith(t))
const drawnSec = (what) => JSON.stringify(r11.find((x) => x[0] === what))
check("reading: a callout and a table the editor draws get their sections", drawnSec("callout") === JSON.stringify(["callout", cat("> [!note]"), cat("> Kept"), true])
  && drawnSec("table") === JSON.stringify(["table", cat("| Gem"), cat("| Ruby"), true]), { r11, cl })
await run(async (o) => { o.MarkdownPreviewRenderer.unregisterPostProcessor(window.__drawnFn) })

// Reading: the view's previewMode.renderer.sections, Obsidian's sections with their lines, those plugins drew (Execute
// Code finds its code block's lines from them).
await run(async (o) => { window.__secFn = (el) => el.addClass("sec-mark"); o.MarkdownPreviewRenderer.registerPostProcessor(window.__secFn) })
await palette(page, "Switch to reading view")
const r11b = await until(() => run(async (o, app) => {
  const v = app.workspace.getActiveViewOfType(o.MarkdownView), s = v?.previewMode?.renderer?.sections ?? []
  return s.length >= 2 && { file: v.file.path, lines: s.map((x) => [x.lineStart, x.lineEnd]), inPage: s.every((x) => x.el.isConnected) }
}), 10000) || await run(async (o, app) => ({ sections: app.workspace.getActiveViewOfType(o.MarkdownView)?.previewMode?.renderer?.sections?.length }))
await palette(page, "Switch to live preview")
await run(async (o) => { o.MarkdownPreviewRenderer.unregisterPostProcessor(window.__secFn) })
check("reading: previewMode.renderer.sections, in order with their lines", r11b.file === "Api test/C.md" && r11b.inPage
  && r11b.lines.every((l, i) => l[0] <= l[1] && (i === 0 || l[0] > r11b.lines[i - 1][1])) && r11b.lines.some((l) => l[0] === cat("# Drawn")), r11b)

// A post-processor's context has containerEl, what the Markdown is drawn into (Pixel Banner reads its classes).
const r12 = await run(async (o, app) => {
  const into = document.createElement("div"), seen = []
  const fn = (el, ctx) => { seen.push(ctx.containerEl === into) }
  o.MarkdownPreviewRenderer.registerPostProcessor(fn)
  await o.MarkdownRenderer.render(app, "Some **text**", into, "Api test/C.md", new o.Component())
  o.MarkdownPreviewRenderer.unregisterPostProcessor(fn)
  return seen
})
check("post-processors get containerEl: the element drawn into", r12.length > 0 && r12.every(Boolean), r12)

// Node's http client: a response's headers are there on its response event (the request library follows a redirect
// from them: Advanced Slides' download), its body after.
const r14 = await run(async () => {
  const http = window.require("http")
  const srv = http.createServer((req, res) => {
    if (req.url === "/a") { res.writeHead(302, { location: "/b" }); res.end() } else { res.writeHead(200, { "content-type": "text/plain" }); res.end("arrived") }
  })
  await new Promise((r) => srv.listen(0, "127.0.0.1", r))
  const port = srv.address().port
  const get = (p) => new Promise((done) => http.get(`http://127.0.0.1:${port}${p}`, (res) => {
    const seen = { status: res.statusCode, location: res.headers.location ?? null }, chunks = []
    res.on("data", (c) => chunks.push(c))
    res.on("end", () => done({ ...seen, body: chunks.map(String).join("") }))
  }))
  const a = await get("/a"), b = a.location ? await get(a.location) : null
  srv.close()
  return { a, b }
})
check("http client: headers on the response event, a redirect followed to its body", r14.a?.status === 302 && r14.a.location === "/b" && r14.b?.body === "arrived", r14)

// The window's component (Obsidian's container.component): per-window parts plugins add to it load (Quick Explorer's
// and Hover Editor's services, from pjeby's ophidian).
const r16 = await run(async (o, app) => {
  const c = app.workspace.rootSplit.getContainer().component, child = new o.Component()
  let loaded = false
  child.onload = () => { loaded = true }
  c.addChild(child)
  c.removeChild(child)
  return { has: !!c, loaded }
})
check("the window's container has a loaded component plugins add to", r16.has && r16.loaded, r16)

// A plugin's modal holds the focus as the app's sheets do, without a ring around the whole sheet.
const r15 = await run(async (o, app) => {
  const m = new o.Modal(app)
  m.contentEl.setText("Lighthouse")
  m.open()
  await new Promise((r) => setTimeout(r, 300))
  const focused = m.modalEl.contains(document.activeElement), ring = getComputedStyle(document.activeElement).outlineStyle
  m.close()
  return { focused, ring }
})
check("a modal takes focus without a focus ring around it", r15.focused && r15.ring === "none", r15)

// A banner a plugin puts absolute in the note's anchors (Pixel Banner's) flows: the text starts under it.
const r13 = await run(async () => {
  const box = document.querySelector(".plugin-compat-anchors")
  if (!box) return { box: false }
  const b = box.createDiv({ cls: "pixel-banner-image", attr: { style: "position: absolute; top: 0; left: 0; right: 0; height: 120px; z-index: -1" } })
  document.querySelector(".file-view").style.setProperty("--pixel-banner-content-start", "125px")
  await new Promise((r) => setTimeout(r, 100))
  const text = document.querySelector(".cm-content").getBoundingClientRect().top, under = b.getBoundingClientRect().bottom, shown = getComputedStyle(box).display
  b.remove()
  return { box: true, shown, below: text >= under }
})
check("a plugin's banner in the note's anchors pushes the text below it", r13.box && r13.shown !== "none" && r13.below, r13)

// Sidebars hold their leaves in a tab group, as Obsidian's sidedocks do (Make.md walks them); a leaf there still has
// its sidebar as its root.
const r17 = await run(async (o, app) => {
  const ws = app.workspace, groups = ws.leftSplit.children, leaves = groups[0]?.children ?? []
  return { groups: groups.length, leaves: leaves.length, root: leaves.every((l) => l.getRoot() === ws.leftSplit && l.parent === groups[0]) }
})
check("a sidebar's leaves are in its tab group, their root the sidebar", r17.groups === 1 && r17.leaves > 0 && r17.root, r17)

// A plugin's Bases view (TaskNotes' board) draws a base's view of its type: its factory gets the element, entries with
// their files and values, the view's options and the base's YAML on its controller; a changed note draws it again.
const r18a = await run(async (o, app) => {
  const { plugin } = window.__probe
  window.__probeBases = []
  const ok = plugin.registerBasesView("probeBoard", { name: "Probe board", icon: "lucide-kanban", factory: (controller, el) => new (class extends o.BasesView {
    onDataUpdated() {
      window.__probeBases.push({ n: this.data.data.length, status: this.data.data.map((e) => String(e.getValue("note.status"))).sort().join(), name: this.config.name,
        groups: this.data.groupedData.map((g) => String(g.key ?? "")).sort().join(), groupBy: controller.query?.views?.[0]?.groupBy?.property, path: this.data.data[0]?.file?.path })
      el.textContent = `probe ${this.data.data.length}`
    }
  })(controller) })
  await app.vault.create("Api test/Bases/One.md", "---\nstatus: open\n---\n")
  await app.vault.create("Api test/Bases/Two.md", "---\nstatus: done\n---\n")
  await app.vault.create("Api test/Probe.base", 'filters:\n  and:\n    - file.inFolder("Api test/Bases")\nviews:\n  - type: probeBoard\n    name: Board\n    groupBy:\n      property: status\n')
  return { ok }
})
await page.goto(`${B}#file/${encodeURIComponent("Api test/Probe.base")}`)
await until(() => page.evaluate(() => window.app?.workspace?.layoutReady && !!window.__probe), 60000, 500)
const r18 = await run(async (o, app) => {
  if (!window.__probeBases) {
    // (the page came again: the probe's view registered anew, as a plugin does each time it loads)
    window.__probeBases = []
    window.__probe.plugin.registerBasesView("probeBoard", { name: "Probe board", factory: (controller, el) => new (class extends o.BasesView {
      onDataUpdated() {
        window.__probeBases.push({ n: this.data.data.length, status: this.data.data.map((e) => String(e.getValue("note.status"))).sort().join(), name: this.config.name,
          groups: this.data.groupedData.map((g) => String(g.key ?? "")).sort().join(), groupBy: controller.query?.views?.[0]?.groupBy?.property, path: this.data.data[0]?.file?.path })
        el.textContent = `probe ${this.data.data.length}`
      }
    })(controller) })
  }
  const wait = async (fn) => { for (let i = 0; i < 75 && !fn(); i++) await new Promise((r) => setTimeout(r, 200)) }
  await wait(() => window.__probeBases.length)
  const first = window.__probeBases.at(-1)
  await app.fileManager.processFrontMatter(app.vault.getFileByPath("Api test/Bases/One.md"), (fm) => { fm.status = "done" })
  await wait(() => window.__probeBases.at(-1)?.status === "done,done")
  return { first, later: window.__probeBases.at(-1), drawn: document.querySelector('[data-base-plugin-layout="probeBoard"]')?.textContent }
})
check("a plugin's Bases view draws a base's view: entries, values, groups, its options", r18a.ok === true && r18.first?.n === 2 && r18.first.status === "done,open"
  && r18.first.groups === "done,open" && r18.first.groupBy === "status" && r18.first.name === "Board" && r18.drawn === "probe 2", { r18a, r18 })
check("a changed note draws a plugin's Bases view again", r18.later?.status === "done,done", r18)

// A leaf in a split a plugin made (Hover Editor's popover): the note in the app's editor there, edited and saved, walked
// with its split, gone when detached; no tab opens for it.
const tabs = () => page.evaluate(() => document.querySelectorAll("[role=tab]").length)
const tabsBefore = await tabs()
const r20 = await run(async (o, app) => {
  const f = await app.vault.create("Api test/F.md", "# Float\n\nSome text\n")
  const split = new o.WorkspaceSplit(app.workspace, "vertical")
  const box = document.body.createDiv({ attr: { style: "position: fixed; left: 0; top: 0; width: 400px; height: 300px; z-index: 90" } })
  box.append(split.containerEl)
  const leaf = app.workspace.createLeafInParent(split, 0)
  await leaf.openFile(f)
  const inSplit = split.containerEl.contains(leaf.containerEl) && !!leaf.containerEl.querySelector(".cm-editor")
  const isMd = leaf.view instanceof o.MarkdownView && leaf.view.file === f
  const ed = leaf.view.editor, last = ed.lastLine()
  ed.replaceRange("\nTyped in the float.", { line: last, ch: ed.getLine(last).length })
  await new Promise((r) => setTimeout(r, 2000))
  const saved = (await app.vault.adapter.read(f.path)).includes("Typed in the float.")
  const walked = []
  app.workspace.iterateLeaves(split, (l) => { walked.push(l === leaf) })
  leaf.detach()
  await new Promise((r) => setTimeout(r, 300))
  const gone = !split.containerEl.querySelector(".cm-editor") && !app.workspace.getLeafById(leaf.id)
  box.remove()
  return { inSplit, isMd, saved, walked, gone }
})
check("a leaf in a plugin's split: the note's editor there, saved, walked, detached", r20.inSplit && r20.isMd && r20.saved && r20.walked?.join() === "true" && r20.gone, r20)
check("a leaf in a plugin's split opens no tab", (await tabs()) === tabsBefore, { tabsBefore, after: await tabs() })

// A floating leaf put into the workspace's own panes (Hover Editor's "dock"): its note in a new tab, nothing left floating.
const tabsBeforeDock = await tabs()
const r20c = await run(async (o, app) => {
  const f = await app.vault.create("Api test/Dock.md", "# Dock\n")
  const split = new o.WorkspaceSplit(app.workspace, "vertical")
  const box = document.body.createDiv()
  box.append(split.containerEl)
  const leaf = app.workspace.createLeafInParent(split, 0)
  await leaf.openFile(f)
  leaf.parentSplit.removeChild(leaf)
  app.workspace.rootSplit.insertChild(-1, leaf)
  await new Promise((r) => setTimeout(r, 1500))
  let floating = 0
  app.workspace.iterateAllLeaves((l) => { if (l.floatEl) floating++ })
  box.remove()
  return { floating, front: app.workspace.getActiveFile()?.path }
})
check("a floating leaf docked in the workspace opens its note in a tab", r20c.floating === 0 && r20c.front === "Api test/Dock.md" && (await tabs()) === tabsBeforeDock + 1, { r20c, tabsBeforeDock, after: await tabs() })

// A picture in a leaf of a plugin's split: Obsidian's image view, the picture in it (Hover Editor on an image link).
const r20b = await run(async (o, app) => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))
  const f = await app.vault.createBinary("Api test/dot.png", png.buffer)
  const split = new o.WorkspaceSplit(app.workspace, "vertical")
  const box = document.body.createDiv()
  box.append(split.containerEl)
  const leaf = app.workspace.createLeafInParent(split, 0)
  await leaf.openFile(f)
  const img = leaf.containerEl.querySelector(".view-content img")
  const out = { type: leaf.view.getViewType(), file: leaf.view.file?.path, loaded: img?.naturalWidth, registered: app.viewRegistry.getTypeByExtension("png") }
  leaf.detach()
  box.remove()
  return out
})
check("a picture in a plugin's split shows in Obsidian's image view", r20b.type === "image" && r20b.file === "Api test/dot.png" && r20b.loaded === 1 && r20b.registered === "image", r20b)

// Page preview's onLinkHover taken by a plugin (on its prototype, as Hover Editor does): links hovered go to it, with
// a parent it can keep its popover on, and the app's own preview steps aside until it's given back.
const r21 = await run(async (o, app) => {
  const pp = app.internalPlugins.plugins["page-preview"], proto = Object.getPrototypeOf(pp.instance), orig = proto.onLinkHover, seen = []
  const toggle = async () => { await pp.disable(); await pp.enable(); await new Promise((r) => setTimeout(r, 50)) }
  const was = document.body.dataset.noPreview !== undefined
  // (a block link it gives back to the original, as Hover Editor does: the app's preview shows it)
  proto.onLinkHover = function (parent, targetEl, linktext, ...rest) {
    if (linktext.includes("#^")) return orig.call(this, parent, targetEl, linktext, ...rest)
    seen.push([linktext, !!parent && "hoverPopover" in parent])
  }
  await toggle()
  const off = document.body.dataset.noPreview !== undefined
  const a = document.querySelector(".file-view").createEl("a", { text: "B", attr: { "data-wiki": "B" } })
  a.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))
  const blk = document.querySelector(".file-view").createEl("a", { text: "blk", attr: { "data-wiki": "B#^blk" } }), br = blk.getBoundingClientRect()
  blk.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: br.x + 2, clientY: br.y + 2 }))
  let given = false
  for (let i = 0; i < 30 && !given; i++) { await new Promise((r) => setTimeout(r, 100)); given = !!document.querySelector("[data-preview-level]") }
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  blk.remove()
  proto.onLinkHover = orig
  await toggle()
  a.remove()
  return { off, seen, given, back: (document.body.dataset.noPreview !== undefined) === was }
})
check("a plugin that takes page preview's onLinkHover gets hovered links, the app's preview steps aside but shows what it gives back", r21.off && r21.seen[0]?.[0] === "B" && r21.seen[0][1] && r21.given && r21.back, r21)

// A Menu subclass that works Obsidian's DOM menu (overrides its keys: Quick Explorer's) is drawn as one: arrows select,
// Enter runs, Escape closes; a plain Menu, or a subclass only tied to a component (Calendarium's), is the app's own.
const r23 = await run(async (o, app) => {
  const ran = []
  class Mine extends o.Menu { onEscape(e) { return super.onEscape(e) } }
  class Tied extends o.Menu {}
  const m = new Mine(app)
  m.addItem((i) => i.setTitle("Opal").onClick(() => ran.push("opal")))
  m.addSeparator()
  m.addItem((i) => i.setTitle("Ruby").onClick(() => ran.push("ruby")))
  m.showAtPosition({ x: 100, y: 100 })
  const shown = m.dom.isConnected && m.dom.querySelectorAll(".menu-item").length === 2 && !!m.dom.querySelector(".menu-separator")
  const key = (k) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }))
  key("ArrowDown"); key("ArrowDown")
  const sel = m.dom.querySelector(".menu-item.selected")?.textContent
  key("Enter")
  const closed = !m.dom.isConnected
  const plain = new o.Menu()
  plain.addItem((i) => i.setTitle("Jade"))
  plain.addSeparator()
  plain.showAtPosition({ x: 100, y: 100 })
  const plainDrawn = plain.dom.isConnected, rows = plain.rows().length
  plain.hide()
  const tied = new Tied()
  tied.addItem((i) => i.setTitle("Jade"))
  tied.showAtPosition({ x: 100, y: 100 })
  const tiedDrawn = tied.dom.isConnected
  tied.hide()
  return { shown, sel, ran, closed, plainDrawn, rows, tiedDrawn }
})
check("a Menu subclass working its keys is drawn as Obsidian's DOM menu; a plain one, or one only tied to a component, is the app's", r23.shown && r23.sel === "Ruby" && r23.ran.join() === "ruby" && r23.closed && !r23.plainDrawn && r23.rows === 1 && !r23.tiedDrawn, r23)

// A plugin's view with a frame keeps the frame's page while its tab is left and come back to (moved, not reloaded:
// Annotator's viewer lives in one).
// (the lab's probe from api/probe, as it is now: an older copy has no frame view)
const probeFrame = await page.evaluate(() => !!window.app.viewRegistry.viewByType["probe-frame"])
await run(async (o, app) => {
  window.__labLeaf = app.workspace.getLeaf(true)
  await window.__labLeaf.setViewState({ type: "probe-frame", active: true })
})
const framed = () => page.evaluate(() => { const f = window.__labLeaf.view.contentEl.querySelector("iframe"); return { shown: !!f?.closest(".plugin-compat-leaf"), parked: !!f?.closest(".plugin-compat-parking"), mark: f?.contentWindow?.__mark ?? null } })
const r24a = await until(async () => { const r = await framed(); return r.shown && r }, 8000) || await framed()
await page.evaluate(() => { window.__labLeaf.view.contentEl.querySelector("iframe").contentWindow.__mark = "kept" })
await run(async (o, app) => { await app.workspace.openLinkText("Api test/B.md", "", true) })
const r24b = await until(async () => { const r = await framed(); return r.parked && r }, 8000) || await framed()
await run(async (o, app) => { await app.workspace.revealLeaf(window.__labLeaf) })
const r24 = await until(async () => { const r = await framed(); return r.shown && r }, 8000) || await framed()
await run(async (o, app) => { window.__labLeaf.detach() })
check("a plugin view's frame keeps its page across leaving its tab", probeFrame && r24a.shown && r24b.parked && r24.shown && r24.mark === "kept", probeFrame ? { r24a, r24b, r24 } : "the lab's probe is older than api/probe: copy it in again")

// A plugin's own Markdown editor (Obsidian's, from a note embed's editMode: Thino's memo box) clears, and writes in the
// app's text, not CodeMirror's monospace.
const r25 = await run(async (o, app) => {
  const box = document.body.createDiv({ attr: { style: "position: fixed; left: 0; top: 0; width: 300px" } })
  const embed = app.embedRegistry.embedByExtension.md({ app, containerEl: box }, null, "")
  embed.editable = true
  embed.set("Opal")
  embed.showEditor()
  const ed = embed.editMode, had = ed.get()
  ed.clear()
  const font = getComputedStyle(box.querySelector(".cm-scroller")).fontFamily
  embed.unload?.()
  box.remove()
  return { had, after: ed.get(), font }
})
check("a plugin's inline Markdown editor clears and uses the app's text", r25.had === "Opal" && r25.after === "" && !/monospace/.test(r25.font), r25)

// The app's tree as Obsidian's explorer to plugins' styles: its rows in a .nav-files-container, under the classes a
// plugin puts on the left sidebar (Novel Word Count's "active"), taken off again with them.
const r26 = await run(async (o, app) => {
  const side = app.workspace.leftSplit.containerEl, row = () => document.querySelector("[data-tree-path]")
  side.classList.add("lab-active")
  await new Promise((r) => setTimeout(r, 300))
  const on = { list: !!row()?.closest(".nav-files-container"), active: !!row()?.closest(".lab-active") }
  side.classList.remove("lab-active")
  await new Promise((r) => setTimeout(r, 300))
  return { ...on, off: !row()?.closest(".lab-active") }
})
check("the app's tree takes the classes plugins put on the left sidebar, its list a .nav-files-container", r26.list && r26.active && r26.off, r26)

// Obsidian's loading indicator is a class plugins can make their own from (draw.io's view does, while it loads).
const r27 = await run(async (o, app) => {
  const own = new (Object.getPrototypeOf(app.loadProgress).constructor)()
  return { el: own.el instanceof HTMLElement, chain: own.setMessage("Loading diagram") === own && own.show() === own && own.hide() === own }
})
check("app.loadProgress's class makes working indicators", r27.el && r27.chain, r27)

// A plugin's block's task rows stay inside the block, out of the editor's fold gutter (Tasks' checkboxes).
const r28 = await page.evaluate(() => {
  const box = document.body.createDiv({ cls: "vau-editor" }).createDiv({ cls: "cm-block" }).createDiv({ cls: "plugin-compat-fence" })
  const li = box.createEl("ul").createEl("li")
  li.createEl("input", { attr: { type: "checkbox" } })
  const m = getComputedStyle(li).marginLeft
  box.closest(".vau-editor").remove()
  return m
})
check("a plugin block's task rows aren't pulled into the margin", r28 === "0px", r28)

// The app's root as Obsidian's .app-container, the window's size (plugins measure it); a plugin's own popover styles
// win over the defaults here.
const r22 = await page.evaluate(() => {
  const st = document.head.appendChild(document.createElement("style"))
  st.textContent = "@layer plugins { .popover.lab-pop { padding: 0px; max-height: none; } }"
  const p = document.body.appendChild(Object.assign(document.createElement("div"), { className: "popover hover-popover lab-pop", textContent: "x" }))
  const cs = getComputedStyle(p), out = { app: document.querySelector(".app-container").getBoundingClientRect().height, win: innerHeight, padding: cs.padding, max: cs.maxHeight }
  p.remove(); st.remove()
  return out
})
check("the app container is the window's height; a plugin's popover styles win", r22.app === r22.win && r22.padding === "0px" && r22.max === "none", r22)

// Only the leaf in front is .mod-active: a plugin's view in a split beside the note isn't while the note is (LearnKit
// puts its modals in that leaf: one in a panel hid them, issue 107).
const r29 = await run(async (o, app) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), host = (l) => l.view.containerEl.closest(".plugin-compat-leaf")
  await app.workspace.openLinkText("Api test/B.md", "", false)
  await sleep(1200)
  const beside = app.workspace.getLeaf("split")
  await beside.setViewState({ type: "probe-frame" })
  await sleep(1200)
  const split = { drawn: !!host(beside), active: !!host(beside)?.classList.contains("mod-active"), note: app.workspace.getActiveFile()?.path }
  await app.workspace.revealLeaf(beside)
  await sleep(1200)
  const inFront = !!host(beside)?.classList.contains("mod-active")
  beside.detach()
  return { split, inFront }
})
check("only the leaf in front is .mod-active, not one beside the note, until it's in front", r29.split.drawn && !r29.split.active && r29.inFront, r29)

// A note's leaf a plugin's view takes with no file of its own (LearnKit's widget: getLeaf(false), then setViewState) is
// that view's from then on: back in the note, the note is the active leaf and the MarkdownView in front (issue 107).
const r33 = await run(async (o, app) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ws = app.workspace
  await ws.openLinkText("Api test/B.md", "", false)
  await sleep(1200)
  const taken = ws.getLeaf(false)
  await taken.setViewState({ type: "probe-frame", active: true })
  await sleep(1200)
  await ws.openLinkText("Api test/B.md", "", false)
  await sleep(1200)
  const back = { active: ws.activeLeaf.view.getViewType(), md: ws.getActiveViewOfType(o.MarkdownView)?.file?.path ?? null, taken: taken.view.getViewType() }
  taken.detach()
  return back
})
check("a note's leaf a plugin's view took: back in the note, it's the active leaf and its MarkdownView",
  r33.active === "markdown" && r33.md === "Api test/B.md" && r33.taken === "probe-frame", r33)

// loadData is data.json as on disk now: a plugin that writes it through the adapter reads that back (Operon checks the
// two agree before it saves its settings; they didn't, issue 103).
const r30 = await run(async (o, app) => {
  const p = window.__probe.plugin, file = `${p.manifest.dir}/data.json`
  await p.saveData({ n: 1 })
  const saved = await p.loadData()
  await app.vault.adapter.write(file, JSON.stringify({ n: 2 }))
  const written = await p.loadData()
  await p.saveData(null)
  return { saved: saved?.n, written: written?.n }
})
check("loadData reads data.json as written since, through the adapter too", r30.saved === 1 && r30.written === 2, r30)

// A tab group a plugin makes holds its own leaf in its element (Operon's lightbox: new WorkspaceTabs + createLeafInParent).
const r31 = await run(async (o, app) => {
  const tabs = new o.WorkspaceTabs(app.workspace)
  document.body.append(tabs.containerEl)
  const leaf = app.workspace.createLeafInParent(tabs, -1)
  tabs.recomputeChildrenDimensions()
  await leaf.setViewState({ type: "probe-frame" })
  const held = { parent: leaf.parent === tabs, inside: tabs.containerEl.contains(leaf.containerEl) && leaf.containerEl.contains(leaf.view.containerEl), kids: tabs.children.length }
  leaf.detach()
  await new Promise((r) => setTimeout(r, 300))
  const after = { kids: tabs.children.length, empty: !tabs.containerEl.childElementCount }
  tabs.component.unload()
  tabs.containerEl.remove()
  return { isTabs: tabs instanceof o.WorkspaceParent, held, after }
})
check("a plugin's WorkspaceTabs holds the leaf it makes there, and lets it go", r31.isTabs && r31.held.parent && r31.held.inside && r31.held.kids === 1 && r31.after.kids === 0 && r31.after.empty, r31)

// The modal frame is under plugins' styles: a plugin that places its own panel in a .modal wins (Operon's task editor
// was pushed off the window's right edge, issue 103).
const r32 = await page.evaluate(() => {
  const s = document.createElement("style")
  s.textContent = "@layer plugins { .probe-box > .modal.probe-panel { position: absolute; right: 0; width: 200px } }"
  document.head.append(s)
  const box = document.createElement("div")
  box.className = "probe-box"
  box.style.cssText = "position: fixed; inset: 0; display: flex; justify-content: center"
  box.innerHTML = `<div class="modal probe-panel"></div>`
  document.body.append(box)
  const el = box.firstElementChild, cs = getComputedStyle(el), r = el.getBoundingClientRect()
  const out = { position: cs.position, right: Math.round(r.right), win: document.documentElement.clientWidth }
  box.remove(); s.remove()
  return out
})
check("a plugin's own placing of a .modal beats the compat frame's", r32.position === "absolute" && r32.right === r32.win, r32)

await run(async (o, app) => { for (const f of [...app.vault.getFiles()].filter((f) => f.path.startsWith("Api test/"))) await app.vault.delete(f) })
// (other plugins' own errors, on load, aren't this script's)
const mine = errs.filter((e) => !e.includes("obsidian-plugin:") && !e.includes("Request failed, status"))
check("no page errors from the runtime", mine.length === 0, mine)
await done()
