// Obsidian plugins' right-click items (a made-up plugin, as Longform, Templater and Make.md do it): on a folder's and a
// file's menus, the editor's, and in its own panel its menu alone. WRITES a plugin and notes: throwaway server only.
//   node menus.mjs <base url>
import fs from "node:fs"
import path from "node:path"
import { apiAt, qa, until, wait } from "../../../qa.mjs"

const { args: [B0], browser, check, done } = await qa(import.meta.url)
const B = B0.endsWith("/") ? B0 : `${B0}/`
const api = apiAt(B, { "X-Vaultite-Client": "app/qa" })
const VAULT = (await api("GET", "vault")).path
const at = (rel) => path.join(VAULT, rel)
const D = "Qa menus", ID = "menu-probe"

const MAIN = `const { Plugin, TFolder, ItemView, Menu, addIcon } = require("obsidian")
class Side extends ItemView {
  getViewType() { return "menu-probe-side" }
  getDisplayText() { return "Probe panel" }
  async onOpen() {
    const own = this.contentEl.createDiv({ cls: "probe-own", text: "Own menu" })
    own.addEventListener("contextmenu", (e) => { document.body.createDiv({ cls: "probe-own-menu", text: "Its own menu" }).style.cssText = "position:fixed;left:" + e.clientX + "px;top:" + e.clientY + "px" })
    const obs = this.contentEl.createDiv({ cls: "probe-obsidian", text: "Obsidian menu" })
    obs.addEventListener("contextmenu", (e) => new Menu().addItem((i) => i.setTitle("Probe item")).showAtMouseEvent(e))
    this.contentEl.createEl("input", { cls: "probe-input" })
  }
}
module.exports = class extends Plugin {
  onload() {
    addIcon("probe-book", '<circle cx="50" cy="50" r="40"/>')
    this.registerView("menu-probe-side", (leaf) => new Side(leaf))
    this.app.workspace.onLayoutReady(() => this.app.workspace.getLeftLeaf(false).setViewState({ type: "menu-probe-side", active: true }))
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFolder) menu.addItem((i) => i.setTitle("Create a story here").setIcon("probe-book").setSection("action")
        .onClick(() => this.app.vault.create(file.path + "/Story.md", "# Story\\n")))
      else menu.addItem((i) => i.setTitle("Stamp this note").setIcon("stamp").onClick(() => this.app.vault.append(file, "stamped\\n")))
    }))
    this.registerEvent(this.app.workspace.on("editor-menu", (menu) => menu.addItem((i) => i.setTitle("Probe the editor"))))
  }
}
`
fs.rmSync(at(D), { recursive: true, force: true })
fs.mkdirSync(at(`${D}/Book`), { recursive: true })
fs.writeFileSync(at(`${D}/One.md`), "One.\n")
fs.mkdirSync(at(`.obsidian/plugins/${ID}`), { recursive: true })
fs.writeFileSync(at(`.obsidian/plugins/${ID}/manifest.json`), JSON.stringify({ id: ID, name: "Menu probe", version: "1.0.0", minAppVersion: "1.0.0", description: "A made-up plugin.", author: "Alice Park" }))
fs.writeFileSync(at(`.obsidian/plugins/${ID}/main.js`), MAIN)
const on = await api("POST", "plugin-compat/enable", { id: ID, on: true })
check("the plugin is on and allowed", on?.allowed, on)

const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
await page.goto(B)
check("the plugin loads", await until(() => page.evaluate((id) => !!window.app?.plugins?.plugins?.[id], ID), 60_000, 300))
const menus = () => page.locator("[role=menu]")
const items = () => menus().last().locator("[role=menuitem]").allInnerTexts()
const close = async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await wait(150) } }
const row = (p) => page.locator(`aside [role=tree] div[data-tree-path="${p}"]`).first()
const right = async (target) => { await target.click({ button: "right" }); await wait(500) }

await until(() => row(D).isVisible(), 15_000)
await row(D).click()
await until(() => row(`${D}/Book`).isVisible(), 5000)
await right(row(`${D}/Book`))
check("a folder's right-click: the plugin's item", (await items()).includes("Create a story here"), await items())
check("with its own icon (addIcon)", await menus().last().getByRole("menuitem", { name: "Create a story here" }).locator("svg.probe-book circle").count() === 1)
await menus().last().getByRole("menuitem", { name: "Create a story here" }).click()
check("it runs on that folder", await until(() => fs.existsSync(at(`${D}/Book/Story.md`)), 8000))
await close()
await right(row(`${D}/One.md`))
check("a file's right-click: the plugin's item, not the folder's", (await items()).includes("Stamp this note") && !(await items()).includes("Create a story here"), await items())
await close()

// Its panel: a right-click on what it answers shows its menu alone; on the panel's name, the app's panel menu
const side = page.locator(".plugin-compat-leaf[data-type=menu-probe-side]")
check("its panel shows", await until(() => side.isVisible(), 15_000))
await right(side.locator(".probe-own"))
check("its own drawn menu shows", await page.locator(".probe-own-menu").isVisible())
check("with no app menu under it", (await menus().count()) === 0, await menus().allInnerTexts())
await close()
await right(side.locator(".probe-obsidian"))
check("an Obsidian menu shows alone", (await menus().count()) === 1 && (await items()).join() === "Probe item", await menus().allInnerTexts())
await close()
const typed = await side.locator(".probe-input").evaluate((el) => { const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented })
check("in its text field the browser's menu is left alone", !typed)
await right(page.locator("[data-panel]").filter({ has: side }).getByText("Probe panel", { exact: true }).first())
check("the panel's name: the app's panel menu", (await menus().count()) === 1 && (await items()).some((t) => /^Hide/.test(t)), await menus().allInnerTexts())
await close()

await row(`${D}/One.md`).click()
await page.locator(".cm-content").first().waitFor()
await right(page.locator(".cm-content").first())
check("an editor's right-click: the plugin's editor-menu item", (await items()).includes("Probe the editor"), await items())
await close()

fs.rmSync(at(D), { recursive: true, force: true })
await api("POST", "plugin-compat/enable", { id: ID, on: false }).catch(() => {})
fs.rmSync(at(`.obsidian/plugins/${ID}`), { recursive: true, force: true })
await done()
