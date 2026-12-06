// What the panel, the status bar and the commands share in the app: the projects as the server last said (kept by the
// background), the project picked on this device, scene lists changed here before the server says so, and undo.
import { cell, notify, notifyError, op } from "@vaultite"
import type { Scene } from "./model"
import type { StepOption, Kind, Workflow } from "./compile"

export type SceneView = Scene & { path: string; exists: boolean; words: number; number: string }
export type ProjectView = {
  path: string; title: string; draftTitle: string | null; format: "scenes" | "single"; workflow: string | null; sceneFolder: string
  folder: string; sceneTemplate: string | null; ignoredFiles: string[]; scenes: SceneView[]; unknown: string[]; words: number
}
export type Settings = { sessionGoal: number; applyGoalTo: "all" | "project" | "note"; notifyOnGoal: boolean; statusBar: boolean; numberScenes: boolean }
export type StepInfo = { id: string; name: string; description: string; kinds: Kind[]; options: StepOption[] }
export type Data = {
  projects: ProjectView[]; settings: Settings; workflows: Record<string, Workflow>; steps: StepInfo[]
  session: { start: string; day: string; total: number; written: Record<string, number> } | null
  history: { day: string; start: string; total: number }[]
}

export const ID = "writing-projects"
export const data = cell<Data | null>(null)
/** Bumped after a change here: the background asks the server again at once. */
export const version = cell(0)
export const refresh = () => version.update((n) => n + 1)

const KEY = "writing-projects:selected"
const stored = () => { try { return localStorage.getItem(KEY) ?? "" } catch { return "" } }
export const selected = cell<string>(stored())
export function select(path: string) {
  selected.set(path)
  try { localStorage.setItem(KEY, path) } catch { /* (private mode) */ }
}

/** A scene list changed here, shown until the server's list says the same. */
export const pending = cell<{ path: string; scenes: Scene[] } | null>(null)

/** The project a note belongs to: its index, one of its scenes, or a single-note project itself. */
export function projectOf(path: string, d = data.get()): { project: ProjectView; scene: number } | null {
  if (!path || !d) return null
  for (const p of d.projects) {
    if (p.path === path) return { project: p, scene: -1 }
    const i = p.scenes.findIndex((s) => s.path === path)
    if (i >= 0) return { project: p, scene: i }
  }
  return null
}

/** The project the panel shows: the one picked here, else the first. */
export function current(d = data.get(), sel = selected.get()) {
  if (!d?.projects.length) return null
  return d.projects.find((p) => p.path === sel) ?? d.projects[0]
}

export const sceneList = (p: ProjectView, pend = pending.get()): Scene[] =>
  pend?.path === p.path ? pend.scenes : p.scenes.map(({ title, indent }) => ({ title, indent }))

/** Run an op of this plugin's, then ask the server again; a failure says what it was about. */
export async function run<T = unknown>(id: string, params: Record<string, unknown>, what: string): Promise<T | null> {
  try {
    const r = await op<T>(`${ID}.${id}`, params)
    refresh()
    return r
  } catch (e) {
    notifyError(e, what)
    refresh()
    return null
  }
}

// ---------- undo of scene list changes, per project (Longform's: twenty deep)

const undos = new Map<string, Scene[][]>(), redos = new Map<string, Scene[][]>()
const same = (a: Scene[], b: Scene[]) => JSON.stringify(a) === JSON.stringify(b)

/** Set a project's scene list (a drag, an indent), remembered for undo. */
export async function setScenes(p: ProjectView, next: Scene[], how = "Couldn't change the scenes") {
  const was = sceneList(p)
  if (same(was, next)) return
  undos.set(p.path, [...(undos.get(p.path) ?? []), was].slice(-20))
  redos.delete(p.path)
  await write(p, next, how)
}
async function write(p: ProjectView, next: Scene[], how: string) {
  pending.set({ path: p.path, scenes: next })
  const r = await run("scenes", { project: p.path, scenes: next }, how)
  if (!r) { if (pending.get()?.scenes === next) pending.set(null); return }
  // (the server's next answer is the list now, whatever it made of this one)
  const off = data.subscribe(() => { off(); if (pending.get()?.scenes === next) pending.set(null) })
}
export async function undo(p: ProjectView, redo = false) {
  const from = redo ? redos : undos, to = redo ? undos : redos
  const stack = from.get(p.path) ?? []
  const last = stack.pop()
  if (!last) return notify(redo ? "Nothing to redo" : "Nothing to undo")
  to.set(p.path, [...(to.get(p.path) ?? []), sceneList(p)].slice(-20))
  await write(p, last, redo ? "Couldn't redo" : "Couldn't undo")
}

/** Clears what was shown ahead of the server once it says the same (or something newer). */
data.subscribe(() => {
  const pend = pending.get(), d = data.get()
  const p = pend && d?.projects.find((x) => x.path === pend.path)
  if (pend && p && same(p.scenes.map(({ title, indent }) => ({ title, indent })), pend.scenes)) pending.set(null)
})

export const fmt = (n: number) => n.toLocaleString()
export const words = (n: number) => `${fmt(n)} ${n === 1 ? "word" : "words"}`
