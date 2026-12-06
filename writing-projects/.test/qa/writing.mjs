// Writing projects in the app: the made-up Longform vault (../fixtures/vault) copied in, then the sidebar panel on a
// desktop (light and dark): its scenes, a drag to reorder and one sideways to nest, keyboard moves and undo, a new
// scene from the field, a new note in the folder added, compile and its manuscript; the folder menu's New writing
// project; a 390px phone (the tab, a drag by its handle). Installs the plugin and WRITES "Writing", "Exports" and the
// sidebars' setup (put back): throwaway server only.
//   node writing-projects/.test/qa/writing.mjs <base url> <vault path> [out dir]
import fs from "node:fs"
import path from "node:path"
import { install, qa, SHOTS, setAsideWorkspaces, until, wait } from "../../../qa.mjs"
const { args: [B, VAULT, OUT = SHOTS], browser, check, watch, done } = await qa(import.meta.url)
fs.mkdirSync(OUT, { recursive: true })
const FIX = path.join(import.meta.dirname, "..", "fixtures", "vault"), abs = (p) => path.join(VAULT, p)
const req = (method, p, body) => fetch(`${B}api/${p}`, { method, headers: { "Content-Type": "application/json", "X-Vaultite-Client": "app/qa" }, body: body && JSON.stringify(body) })
const NOVEL = "Writing/The Lighthouse Keeper/The Lighthouse Keeper (Index).md"
const scenesInIndex = () => {
  const fm = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(abs(NOVEL), "utf8"))[1]
  return fm.slice(fm.indexOf("  scenes:\n") + 10, fm.indexOf("  ignoredFiles")).trimEnd()
}

// ---------- the vault: Longform's projects as they are, its settings beside them
for (const d of ["Writing", "Exports", "Templates/Scene.md", ".obsidian/plugins/longform", ".vaultite/plugins/writing-projects/workflows.json"]) fs.rmSync(abs(d), { recursive: true, force: true })
const copy = (dir) => { for (const f of fs.readdirSync(path.join(FIX, dir), { withFileTypes: true })) {
  const rel = path.join(dir, f.name)
  if (f.isDirectory()) copy(rel)
  else { fs.mkdirSync(path.dirname(abs(rel)), { recursive: true }); fs.copyFileSync(path.join(FIX, rel), abs(rel)) }
} }
copy("")
install(B, "writing-projects")
await until(async () => (await (await req("GET", "writing-projects")).json()).projects?.length >= 4, 20000)
const putBackWs = setAsideWorkspaces(B)
const SIDEBARS = abs(".vaultite/sidebars.json"), sidebarsWas = fs.existsSync(SIDEBARS) ? fs.readFileSync(SIDEBARS, "utf8") : null
fs.writeFileSync(SIDEBARS, JSON.stringify({ left: ["files:files", "writing-projects:writing"], right: [], collapsed: [], heights: {} }))
process.on("exit", () => { if (sidebarsWas === null) fs.rmSync(SIDEBARS, { force: true }); else fs.writeFileSync(SIDEBARS, sidebarsWas); putBackWs() })

async function open(ctxOpts, label, to = "", project = "") {
  const ctx = await browser.newContext(ctxOpts)
  if (project) await ctx.addInitScript((p) => { if (location.protocol.startsWith("http")) localStorage.setItem("writing-projects:selected", p) }, project)
  const page = watch(await ctx.newPage(), { label, console: true })
  await page.goto("about:blank")
  await page.goto(`${B}${to}`)
  await page.waitForSelector("[data-sidebar-body], [data-phone-header]", { timeout: 15000 })
  await wait(1200)
  return { ctx, page }
}
const rowsOf = (page) => page.locator("[data-writing] [data-scene]").evaluateAll((els) => els.map((e) => `${"-".repeat(Number(e.dataset.indent))}${e.dataset.scene}`).join(" "))
const row = (page, title) => page.locator(`[data-writing] [data-scene="${title}"]`)
const DESK = { viewport: { width: 1280, height: 860 } }
const file = (p) => `#file/${encodeURIComponent(p)}`

// ---------- desktop: the sidebar panel on a scene of the novel
{
  const { ctx, page } = await open({ ...DESK, colorScheme: "light" }, "desktop", file("Writing/The Lighthouse Keeper/Arrival.md"))
  await page.locator("[data-writing]").first().waitFor({ timeout: 10000 })
  check("the panel shows the open scene's project", (await page.locator("[data-writing-picker]").textContent()).includes("The Lighthouse Keeper; a novel"))
  check("its scenes in Longform's order, nested", await until(async () => (await rowsOf(page)) === "Arrival -The lamp room -Night watch 5 Storm", 5000), await rowsOf(page))
  check("the open scene is marked", (await row(page, "Arrival").getAttribute("aria-selected")) === "true")
  check("each scene's word count", (await row(page, "Arrival").textContent()).endsWith("29"), await row(page, "Arrival").textContent())
  check("the note in the folder that isn't a scene is offered", await page.locator("[data-unknown-note=Letters]").count() === 1)
  check("the status bar counts the scene and its project", await until(async () => /29 \/ 76 words/.test(await page.locator("[data-writing-count]").first().textContent().catch(() => "")), 4000),
    await page.locator("[data-writing-count]").first().textContent().catch(() => null))
  await page.screenshot({ path: `${OUT}writing-panel-light.png` })

  // Drag Storm up above The lamp room, nudged right: nested under Arrival.
  const from = await row(page, "Storm").boundingBox(), to = await row(page, "The lamp room").boundingBox()
  await page.mouse.move(from.x + 40, from.y + from.height / 2); await page.mouse.down()
  await page.mouse.move(from.x + 46, from.y + from.height / 2 - 8, { steps: 3 })
  await page.mouse.move(from.x + 40 + 18, to.y + 4, { steps: 12 }); await wait(150)
  check("dragging shows where it lands", await page.locator("[data-drop-hint]").count() === 1)
  await page.screenshot({ path: `${OUT}writing-drag.png` })
  await page.mouse.up()
  check("a drag reorders at once, nested by its sideways move", await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -Night watch 5", 3000), await rowsOf(page))
  check("and the index note says so, in Longform's shape", await until(() => scenesInIndex() === "    - Arrival\n    - - Storm\n      - The lamp room\n      - Night watch\n    - \"5\"", 5000), scenesInIndex())

  // Keyboard: Tab nests, ⌥↓ moves down, ⌘Z undoes.
  await row(page, "5").focus()
  await page.keyboard.press("Tab")
  check("Tab indents the focused scene", await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -Night watch -5", 3000), await rowsOf(page))
  await page.keyboard.press("Alt+ArrowUp")
  check("⌥↑ moves it up", await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -5 -Night watch", 3000), await rowsOf(page))
  const MOD = process.platform === "darwin" ? "Meta" : "Control"
  await page.keyboard.press(`${MOD}+z`); await wait(500)
  await page.keyboard.press(`${MOD}+z`)
  check("⌘Z undoes, twice", await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -Night watch 5", 3000), await rowsOf(page))
  await page.keyboard.press(`${MOD}+Shift+z`)
  check("⌘⇧Z redoes", await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -Night watch -5", 3000), await rowsOf(page))
  await page.keyboard.press("Shift+Tab")
  await until(async () => (await rowsOf(page)) === "Arrival -Storm -The lamp room -Night watch 5", 3000)

  // Fold Arrival's nested scenes, then open them again.
  await row(page, "Arrival").locator("button").first().click()
  check("a scene's nested ones fold away", await until(async () => (await rowsOf(page)) === "Arrival 5", 2000), await rowsOf(page))
  await row(page, "Arrival").locator("button").first().click()

  // A new scene from the field: made from Longform's scene template, opened.
  await page.locator("[data-new-scene]").fill("The keeper's log")
  await page.locator("[data-new-scene]").press("Enter")
  check("a new scene goes at the end and opens", await until(async () => (await rowsOf(page)).endsWith("5 The keeper's log") && decodeURIComponent(page.url()).includes("The keeper's log.md"), 5000), [await rowsOf(page), page.url()])
  check("its note starts from the scene template", await until(() => fs.existsSync(abs("Writing/The Lighthouse Keeper/The keeper's log.md")) && fs.readFileSync(abs("Writing/The Lighthouse Keeper/The keeper's log.md"), "utf8").includes("# The keeper's log"), 3000))
  await page.locator("[data-new-scene]").fill("a/b")
  check("a name with / is refused as it's typed", (await page.locator("[data-new-scene]").getAttribute("aria-invalid")) === "true")
  await page.locator("[data-new-scene]").fill("")

  // Rename in place.
  await row(page, "5").dblclick()
  await page.locator("[data-writing] input[aria-label='Scene name']").fill("Five days")
  await page.keyboard.press("Enter")
  check("rename in place: the list and the note follow", await until(async () => (await rowsOf(page)).includes(" Five days ") && fs.existsSync(abs("Writing/The Lighthouse Keeper/Five days.md")), 5000), await rowsOf(page))

  // Add the note that's in the folder.
  await page.locator("[data-unknown-note=Letters] button", { hasText: "Add" }).click()
  check("a note in the folder added as the last scene", await until(async () => (await rowsOf(page)).endsWith("Letters") && !(await page.locator("[data-unknown]").count()), 4000), await rowsOf(page))

  // The right-click menu.
  await row(page, "Letters").click({ button: "right" }); await wait(250)
  check("a scene's menu: rename, new scenes, indent, move, remove", await page.getByRole("menuitem", { name: /Rename/ }).count() === 1 && await page.getByRole("menuitem", { name: /New scene below/ }).count() === 1
    && await page.getByRole("menuitem", { name: /Move to trash/ }).count() === 1)
  await page.getByRole("menuitem", { name: /^Indent/ }).click()
  check("its Indent nests it", await until(async () => (await rowsOf(page)).endsWith("-Letters"), 3000), await rowsOf(page))

  // Project tab: words, drafts, session.
  await page.locator("[data-writing] [role=radio][data-option=project]").click()
  check("the project tab: words, both drafts, the session's goal", await until(async () => (await page.locator("[data-writing-project]").textContent()).includes("Draft 2")
    && /of 500\s*words this session/.test(await page.locator("[data-session]").textContent()), 3000), await page.locator("[data-writing-project]").textContent())
  await page.screenshot({ path: `${OUT}writing-project-light.png` })

  // Compile with the project's workflow (Longform's Default Workflow, from its settings).
  await page.locator("[data-writing] [role=radio][data-option=compile]").click()
  check("compile shows the workflow's steps with their kinds", await until(async () => (await page.locator("[data-step]").count()) === 5, 3000)
    && (await page.locator("[data-step=concatenate-text]").textContent()).includes("Join"))
  await page.screenshot({ path: `${OUT}writing-compile-light.png` })
  await page.locator("[data-compile]").click()
  check("compiling writes manuscript.md and opens it", await until(() => fs.existsSync(abs("Writing/The Lighthouse Keeper/manuscript.md"))
    && fs.readFileSync(abs("Writing/The Lighthouse Keeper/manuscript.md"), "utf8").includes("## Storm") && decodeURIComponent(page.url()).includes("manuscript.md"), 8000), page.url())
  const ms = fs.readFileSync(abs("Writing/The Lighthouse Keeper/manuscript.md"), "utf8")
  check("the manuscript: the scenes in their new order, headings by depth", ms.indexOf("# Arrival") < ms.indexOf("## Storm") && ms.indexOf("## Storm") < ms.indexOf("## The lamp room")
    && ms.includes("# The keeper's log") && ms.includes("## Letters") && !ms.includes("[["), ms.slice(0, 400))
  check("a toast offers Export to PDF", await until(() => page.getByRole("button", { name: "Export to PDF" }).count(), 3000) > 0)
  await page.screenshot({ path: `${OUT}writing-compiled-light.png` })

  // A step added from the palette; an invalid order flagged.
  await page.locator("[data-add-step]").click(); await wait(300)
  await page.keyboard.type("Remove comments"); await page.keyboard.press("Enter")
  check("a step added at the end runs as a manuscript step there (after the join)", await until(async () => (await page.locator("[data-step=remove-comments]").textContent()).includes("Manuscript"), 3000))
  await page.locator("[data-step=remove-comments] button[aria-label^='Remove step']").click()
  await until(async () => !(await page.locator("[data-step=remove-comments]").count()), 3000)

  // The folder menu: New writing project.
  await page.locator('[data-tree-path="Writing"]').first().click({ button: "right" })
  await wait(300)
  const item = page.getByRole("menuitem", { name: /New writing project/ })
  check("a folder's menu has New writing project", await item.count() === 1)
  if (await item.count()) {
    await page.screenshot({ path: `${OUT}writing-folder-menu.png` })
    await item.click(); await wait(300)
    await page.keyboard.type("Many"); await page.keyboard.press("Enter"); await wait(300)
    await page.keyboard.type("Harbour Lights"); await page.keyboard.press("Enter")
    check("it makes the project's folder and index, and shows it", await until(() => fs.existsSync(abs("Writing/Harbour Lights/Index.md")), 5000)
      && await until(async () => (await page.locator("[data-writing-picker]").textContent()).includes("Harbour Lights"), 4000))
  }
  await ctx.close()
}

// ---------- dark
{
  const { ctx, page } = await open({ ...DESK, colorScheme: "dark" }, "dark", file("Writing/The Lighthouse Keeper/Storm.md"))
  await page.locator("[data-writing] [data-scene]").first().waitFor({ timeout: 10000 })
  await page.screenshot({ path: `${OUT}writing-panel-dark.png` })
  await ctx.close()
}

// ---------- phone: the tab, a drag by the handle
{
  const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, colorScheme: "light" }, "phone", "#view/writing-projects", NOVEL)
  await page.locator("[data-writing] [data-scene]").first().waitFor({ timeout: 10000 }).catch(() => {})
  await page.screenshot({ path: `${OUT}writing-phone-first.png` })
  check("phone: the tab shows the scenes, each with a handle", await page.locator("[data-writing] [data-scene]").count() >= 5 && await page.locator("[data-writing] [aria-label='Drag to move']").count() >= 5)
  const h = page.locator("[data-writing] [data-scene=Letters] [aria-label='Drag to move']"), target = page.locator("[data-writing] [data-scene=Arrival]")
  const a = await h.boundingBox(), b = await target.boundingBox()
  const before = await rowsOf(page)
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2, b.y + 4, { steps: 14 }); await wait(100)
  await page.mouse.up()
  check("phone: dragging by the handle moves the scene to the top", await until(async () => (await rowsOf(page)).startsWith("Letters "), 3000), [before, await rowsOf(page)])
  await page.screenshot({ path: `${OUT}writing-phone.png` })
  await ctx.close()
}
done()
