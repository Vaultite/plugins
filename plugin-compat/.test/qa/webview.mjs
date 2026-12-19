// Native canvas web cards and the browser fallback with Obsidian plugins enabled, in a throwaway vault.
//   node plugin-compat/.test/qa/webview.mjs
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { desktop, qa, until } from "../../../qa.mjs"

const { browser, check, watch, done } = await qa(import.meta.url)
const d = await desktop(["plugin-compat"])
const site = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html", "X-Frame-Options": "DENY" })
  res.end("<title>Lighthouse</title><h1>Lighthouse</h1><a href='/plan'>Plan</a>")
})
try {
  await new Promise((resolve, reject) => site.once("error", reject).listen(0, "127.0.0.1", resolve))
  const url = `http://127.0.0.1:${site.address().port}/`
  const file = "Lighthouse.canvas"
  const card = { id: "site", type: "link", url, x: -400, y: -300, width: 800, height: 600 }
  fs.writeFileSync(path.join(d.vault, file), JSON.stringify({ nodes: [card], edges: [] }))
  const ready = () => typeof window.createEl === "function" && !!window.app?.workspace
  await watch(d.win).waitForFunction(ready)
  d.vau("open", file)
  const live = d.win.locator("[data-web-card-live] webview")
  check("the canvas opens with its native page", await until(() => live.isVisible(), 10000), await d.win.locator("[data-pane]").first().innerText())
  check("Electron loaded the page outside an iframe", await d.app.evaluate(({ webContents }, url) =>
    webContents.getAllWebContents().some((w) => w.getType() === "webview" && w.getURL() === url), url))
  const page = watch(await browser.newPage())
  await page.goto(d.base)
  await page.waitForFunction(ready)
  check("in a browser, plugins still get a working iframe", await page.evaluate(async () => {
    const el = document.createElement("webview")
    await el.loadURL("about:blank")
    return el.src === "about:blank" && el.querySelector("iframe")?.src === el.src
  }))
} finally {
  await browser.close()
  site.close()
  await d.close()
}
await done()
