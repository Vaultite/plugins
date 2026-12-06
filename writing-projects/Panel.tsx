// The writing panel (the sidebar, a tab, a phone screen): the project picked, then its scenes (drag to reorder, drag
// sideways or Tab to nest, rename in place, new scene at the bottom), its words and session, and compile.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import { AlertTriangle, ChevronDown, ChevronRight, FilePlus2, Feather, GripVertical, Plus, X } from "lucide-react"
import {
  Button, choose, cn, confirmDialog, keyHint, Loading, menuBelow, menuFor, notify, openFile, Ring, runCommandById, Segmented, SortableList, Switch, type MenuItem,
} from "@vaultite"
import { checkWorkflow, type Workflow } from "./compile"
import { indentScene, insertScene, moveScenes, nameProblem, numberScenes, stepScene, subtreeEnd } from "./model"
import { progress } from "./sessions"
import {
  current, data, fmt, pending, run, sceneList, select, selected, setScenes, undo, words, type Data, type ProjectView, type SceneView,
} from "./state"

const INDENT = 16
type Mode = "panel" | "tab" | "phone"
type Tab = "scenes" | "project" | "compile"
const tabs = new Map<string, Tab>()

/** Ask for a title and a kind, then make the project in `folder` and show it. */
export function newProject(folder: string) {
  choose({
    title: "New writing project", placeholder: "Kind of project…", heading: folder ? `In ${folder}` : "At the vault's top",
    items: [
      { id: "scenes", label: "Many scenes", detail: "A folder of notes in order, with an index note: a novel, a long essay", icon: Feather },
      { id: "single", label: "One note", detail: "The whole piece in a single note: a short story, an essay", icon: FilePlus2 },
    ],
    onPick: (kind) => setTimeout(() => askTitle(folder, kind.id), 0),
  })
}
function askTitle(folder: string, format: string) {
  choose({
    title: "Project title", placeholder: "Title…", heading: format === "scenes" ? "A folder of that name holds its scenes" : "The note's name", items: [],
    empty: <p className="px-3 py-6 text-center text-[15px] text-muted-foreground">Type the project's title, then Enter</p>,
    other: (t) => (t.trim() ? { id: t.trim(), label: nameProblem(t) ?? `Make “${t.trim()}”` } : null),
    onPick: async (it) => {
      if (nameProblem(it.id)) return notify(nameProblem(it.id)!)
      const r = await run<{ path: string }>("create", { title: it.id, folder, format }, "Couldn't make the project")
      if (r) { select(r.path); if (format === "single") openFile(r.path) }
    },
  })
}

export function WritingPanel({ mode, file }: { mode: Mode; file: string }) {
  const d = data.use(), sel = selected.use(), pend = pending.use()
  const p = current(d, sel)
  const [tab, setTabState] = useState<Tab>(() => tabs.get(p?.path ?? "") ?? "scenes")
  const setTab = (t: Tab) => { setTabState(t); if (p) tabs.set(p.path, t) }
  const shown: Tab = p?.format === "single" && tab === "scenes" ? "project" : tab
  if (!d) return <Loading className="px-2 text-[13px]" />
  if (!p) {
    return (
      <div className="flex flex-col items-start gap-2 px-2 pb-3 text-[13px] text-muted-foreground" data-writing-empty>
        <p>No writing projects yet. Right-click a folder for New writing project, or make one here.</p>
        <Button size="small" onClick={() => newProject("")}><Plus className="size-3.5" />New writing project</Button>
      </div>
    )
  }
  const phone = mode === "phone"
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 pb-3", mode === "tab" && "mx-auto w-full max-w-xl px-4 pt-4")} data-writing={p.path}>
      <Picker d={d} p={p} count={mode !== "panel"} />
      <Segmented small={!phone} big={phone} label="Show" value={shown} onChange={setTab} options={[
        ...(p.format === "scenes" ? [{ value: "scenes" as Tab, label: "Scenes" }] : []),
        { value: "project", label: "Project" }, { value: "compile", label: "Compile" },
      ]} />
      {shown === "scenes" && <Scenes p={p} file={file} pend={pend} numbered={d.settings.numberScenes} phone={phone} />}
      {shown === "project" && <ProjectTab d={d} p={p} file={file} />}
      {shown === "compile" && <CompileTab d={d} p={p} />}
    </div>
  )
}

/** The project's title, a click away from the others, a new draft or project, and its index note. */
function Picker({ d, p, count }: { d: Data; p: ProjectView; count: boolean }) {
  const items = (): MenuItem[] => [
    ...d.projects.map((x) => ({ label: x.title, hint: x.draftTitle ?? undefined, checked: x.path === p.path, run: () => select(x.path) })),
    { label: "Open index note", sep: true, run: () => openFile(p.path) },
    { label: "New draft…", run: () => newDraft(p) },
    { label: "New writing project…", run: () => newProject(p.format === "scenes" ? p.folder.split("/").slice(0, -1).join("/") : p.folder) },
  ]
  return (
    <button type="button" onClick={(e) => menuBelow(e, items())} onContextMenu={menuFor(items)} data-writing-picker
      className="flex h-7 min-w-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-left text-[13px] font-semibold hover:bg-foreground/[0.06]">
      <span className="truncate">{p.title}</span>
      {p.draftTitle && <span className="shrink-0 rounded-[4px] bg-foreground/[0.06] px-1 text-[11px] font-medium text-muted-foreground">{p.draftTitle}</span>}
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      {count && <><span className="flex-1" /><span className="shrink-0 text-[11.5px] font-normal text-tertiary tabular-nums">{words(p.words)}</span></>}
    </button>
  )
}

function newDraft(p: ProjectView) {
  choose({
    title: "New draft", placeholder: "Draft name…", heading: `A new draft of ${p.title}, its scenes copied`, items: [],
    empty: <p className="px-3 py-6 text-center text-[15px] text-muted-foreground">Name the draft (Draft 2), then Enter</p>,
    other: (t) => (t.trim() ? { id: t.trim(), label: nameProblem(t) ?? `Make draft “${t.trim()}”` } : null),
    onPick: async (it) => {
      const r = await run<{ path: string }>("draft.new", { project: p.path, draft: it.id }, "Couldn't make the draft")
      if (r) select(r.path)
    },
  })
}

// ---------- scenes

type Row = SceneView & { i: number; kids: boolean }
const collapsedOf = new Map<string, Set<string>>()

function Scenes({ p, file, pend, numbered, phone }: { p: ProjectView; file: string; pend: unknown; numbered: boolean; phone: boolean }) {
  const list = sceneList(p)
  const byTitle = useMemo(() => new Map(p.scenes.map((s) => [s.title, s])), [p.scenes])
  const numbers = numberScenes(list)
  const all: Row[] = list.map((s, i) => ({
    ...(byTitle.get(s.title) ?? { path: "", exists: false, words: 0 }), ...s, number: numbers[i].join("."), i, kids: !!list[i + 1] && list[i + 1].indent > s.indent,
  }))
  const [collapsed, setCollapsed] = useState<Set<string>>(() => collapsedOf.get(p.path) ?? new Set())
  useEffect(() => { setCollapsed(collapsedOf.get(p.path) ?? new Set()) }, [p.path])
  const fold = (title: string, on?: boolean) => {
    const next = new Set(collapsed)
    if (on ?? !next.has(title)) next.add(title); else next.delete(title)
    collapsedOf.set(p.path, next); setCollapsed(next)
  }
  const rows: Row[] = []
  for (let i = 0; i < all.length; i++) { rows.push(all[i]); if (collapsed.has(all[i].title) && all[i].kids) i = subtreeEnd(list, i) - 1 }
  const [focus, setFocus] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const focusRow = (title: string) => { setFocus(title); requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-scene="${CSS.escape(title)}"]`)?.focus()) }
  const count = (i: number) => (collapsed.has(list[i].title) ? subtreeEnd(list, i) - i : 1)

  // ----- dragging: up and down to move, sideways to nest (a phone drags by the handle)
  const drag = useRef<{ i: number; x: number; y: number; on: boolean; moved: boolean } | null>(null)
  const [hint, setHint] = useState<{ slot: number; indent: number; top: number } | null>(null)
  const down = (e: ReactPointerEvent, r: Row, handle = false) => {
    if (e.button !== 0 || editing || (e.pointerType === "touch" && !handle)) return
    drag.current = { i: r.i, x: e.clientX, y: e.clientY, on: false, moved: false }
    if (handle) { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current.on = true }
  }
  const slotAt = (y: number) => {
    const els = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-scene]") ?? [])]
    const k = els.findIndex((el) => { const b = el.getBoundingClientRect(); return y < b.top + b.height / 2 })
    const vis = k < 0 ? rows.length : k
    const top = vis < els.length ? els[vis].offsetTop : (els.at(-1) ? els.at(-1)!.offsetTop + els.at(-1)!.offsetHeight : 0)
    return { vis, slot: vis < rows.length ? rows[vis].i : list.length, top }
  }
  const move = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return
      d.on = true; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    }
    d.moved = true
    const { slot, top } = slotAt(e.clientY), n = count(d.i)
    const rest = [...list.slice(0, d.i), ...list.slice(d.i + n)], at = slot > d.i ? Math.max(d.i, slot - n) : slot
    const above = rest[at - 1]
    const indent = Math.max(0, Math.min(above ? above.indent + 1 : 0, list[d.i].indent + Math.round((e.clientX - d.x) / INDENT)))
    setHint({ slot, indent, top })
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d?.on || !hint) { setHint(null); return }
    const h = hint
    setHint(null)
    if (!d.moved) return
    const n = count(d.i)
    if (h.slot > d.i && h.slot < d.i + n) return
    void setScenes(p, moveScenes(list, d.i, h.slot, h.indent, n), "Couldn't move the scene")
    clickGuard.current = Date.now()
  }
  const clickGuard = useRef(0)

  // ----- what a row does
  const indent = (i: number, by: number) => void setScenes(p, indentScene(list, i, by), by > 0 ? "Couldn't indent the scene" : "Couldn't unindent the scene")
  const step = (i: number, dir: -1 | 1) => void setScenes(p, stepScene(list, i, dir, collapsed.has(list[i].title)), "Couldn't move the scene")
  const rename = async (r: Row, to: string) => {
    setEditing(null)
    const name = to.trim()
    if (!name || name === r.title) return
    const why = nameProblem(name)
    if (why) return notify(why)
    if (await run("scene.rename", { project: p.path, scene: r.title, to: name }, "Couldn't rename the scene")) focusRow(name)
  }
  const add = async (title: string, at: "before" | "after" | "end" = "end", rel?: Row) => {
    const why = nameProblem(title)
    if (why) { notify(why); return false }
    pending.set({ path: p.path, scenes: insertScene(list, title, at, rel?.i ?? -1) })
    const r = await run<{ path: string }>("scene.new", { project: p.path, title, ...(rel && at !== "end" ? { [at]: rel.title } : {}) }, "Couldn't make the scene")
    if (!r) { pending.set(null); return false }
    openFile(r.path)
    return true
  }
  const askNew = (at: "before" | "after", rel: Row) => {
    choose({
      title: "New scene", placeholder: "Scene name…", heading: `${at === "before" ? "Before" : "After"} ${rel.title}`, items: [],
      empty: <p className="px-3 py-6 text-center text-[15px] text-muted-foreground">Name the scene, then Enter</p>,
      other: (t) => (t.trim() ? { id: t.trim(), label: nameProblem(t) ?? `Make “${t.trim()}”` } : null),
      onPick: (it) => void add(it.id, at, rel),
    })
  }
  const remove = async (r: Row, trash: boolean) => {
    if (trash && !await confirmDialog({ title: `Move ${r.title} to the trash?`, body: "Its note goes to the trash and it leaves the scene list.", confirm: "Move to trash", danger: true })) return
    await run("scene.remove", { project: p.path, scene: r.title, trash }, "Couldn't remove the scene")
  }
  const menu = (r: Row): MenuItem[] => [
    ...(r.exists ? [{ label: "Open in new tab", run: () => openFile(r.path, { newTab: true }) }] : []),
    { label: "Rename…", hint: keyHint("F2"), run: () => setEditing(r.title) },
    { label: "New scene above…", sep: true, run: () => askNew("before", r) },
    { label: "New scene below…", run: () => askNew("after", r) },
    { label: "Indent", sep: true, hint: keyHint("Tab"), disabled: r.i === 0 || r.indent > list[r.i - 1].indent, run: () => indent(r.i, 1) },
    { label: "Unindent", hint: keyHint("Shift+Tab"), disabled: r.indent === 0, run: () => indent(r.i, -1) },
    { label: "Move up", hint: keyHint("Alt+ArrowUp"), disabled: r.i === 0, run: () => step(r.i, -1) },
    { label: "Move down", hint: keyHint("Alt+ArrowDown"), disabled: subtreeEnd(list, r.i) >= list.length && r.i === list.length - 1, run: () => step(r.i, 1) },
    { label: "Remove from project", sep: true, run: () => void remove(r, false) },
    ...(r.exists ? [{ label: "Move to trash…", danger: true, run: () => void remove(r, true) }] : []),
  ]
  const key = (e: KeyboardEvent, r: Row) => {
    if (editing) return
    const k = rows.findIndex((x) => x.title === r.title), mod = e.metaKey || e.ctrlKey
    const go = (to: Row | undefined) => { if (to) { e.preventDefault(); focusRow(to.title) } }
    if (e.key === "ArrowDown" && !e.altKey) go(rows[k + 1])
    else if (e.key === "ArrowUp" && !e.altKey) go(rows[k - 1])
    else if (e.key === "Home") go(rows[0])
    else if (e.key === "End") go(rows.at(-1))
    else if (e.key === "ArrowDown" && e.altKey) { e.preventDefault(); step(r.i, 1) }
    else if (e.key === "ArrowUp" && e.altKey) { e.preventDefault(); step(r.i, -1) }
    else if (e.key === "Tab") { e.preventDefault(); indent(r.i, e.shiftKey ? -1 : 1) }
    else if (e.key === "ArrowRight") { if (r.kids && collapsed.has(r.title)) { e.preventDefault(); fold(r.title, false) } else if (r.kids) go(rows[k + 1]) }
    else if (e.key === "ArrowLeft") {
      if (r.kids && !collapsed.has(r.title)) { e.preventDefault(); fold(r.title, true) }
      else { for (let j = r.i - 1; j >= 0; j--) if (list[j].indent < r.indent) { go(rows.find((x) => x.i === j)); break } }
    } else if (e.key === "Enter" && r.exists) { e.preventDefault(); openFile(r.path, { newTab: mod }) }
    else if (e.key === "F2") { e.preventDefault(); setEditing(r.title) }
    else if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); void undo(p, e.shiftKey) }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); void undo(p, true) }
  }

  return (
    <div className="flex flex-col gap-1" data-pending={pend ? "" : undefined}>
      <div ref={listRef} role="tree" aria-label={`Scenes of ${p.title}`} className="relative flex flex-col" onPointerMove={move} onPointerUp={up}
        onPointerCancel={() => { drag.current = null; setHint(null) }}
        onKeyDown={(e) => { if (e.key === "Escape" && drag.current) { drag.current = null; setHint(null) } }}>
        {rows.map((r) => {
          const active = !!r.path && r.path === file, tabbable = (focus ?? rows.find((x) => x.path === file)?.title ?? rows[0]?.title) === r.title
          return (
            <div key={r.title} role="treeitem" aria-level={r.indent + 1} aria-selected={active} aria-expanded={r.kids ? !collapsed.has(r.title) : undefined}
              tabIndex={tabbable ? 0 : -1} data-scene={r.title} data-indent={r.indent} onFocus={() => setFocus(r.title)}
              onPointerDown={(e) => down(e, r)} onKeyDown={(e) => key(e, r)} onContextMenu={menuFor(() => menu(r))}
              onClick={(e) => { if (Date.now() - clickGuard.current < 300 || editing === r.title) return; if (r.exists) openFile(r.path, { newTab: e.metaKey || e.ctrlKey }) }}
              onDoubleClick={() => setEditing(r.title)}
              style={{ paddingLeft: 4 + r.indent * INDENT }}
              className={cn("group flex h-7 cursor-default items-center gap-1 rounded-[5px] pr-1.5 text-[13px] outline-none select-none focus-visible:ring-2 focus-visible:ring-primary/40 max-md:h-10 max-md:text-[15px]",
                active ? "bg-foreground/[0.08] font-medium" : "hover:bg-foreground/[0.05]", drag.current?.on && drag.current.i === r.i && "opacity-40")}>
              {r.kids
                ? <button type="button" tabIndex={-1} aria-label={collapsed.has(r.title) ? "Show nested scenes" : "Hide nested scenes"} onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); fold(r.title) }} className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-[3px] text-muted-foreground hover:bg-foreground/[0.08]">
                  {collapsed.has(r.title) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </button>
                : <span className="size-4 shrink-0" />}
              {numbered && <span className="shrink-0 text-[11.5px] text-tertiary tabular-nums">{r.number}</span>}
              {editing === r.title
                ? <input autoFocus defaultValue={r.title} aria-label="Scene name" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.currentTarget.select()} onBlur={(e) => void rename(r, e.currentTarget.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setEditing(null); focusRow(r.title) } }}
                  className="h-6 min-w-0 flex-1 rounded-[4px] bg-background px-1 outline-none ring-1 ring-primary/50" />
                : <span className={cn("min-w-0 flex-1 truncate", !r.exists && "text-tertiary line-through")}>{r.title}</span>}
              {!r.exists && <span data-tip="Its note isn't in the scene folder" className="shrink-0"><AlertTriangle className="size-3.5 text-[var(--orange)]" /></span>}
              {r.exists && <span className="shrink-0 text-[11.5px] text-tertiary tabular-nums">{fmt(r.words)}</span>}
              {phone && <span aria-label="Drag to move" onPointerDown={(e) => { e.stopPropagation(); down(e, r, true) }} className="grid size-8 shrink-0 touch-none place-items-center text-tertiary">
                <GripVertical className="size-4" />
              </span>}
            </div>
          )
        })}
        {hint && <div aria-hidden className="pointer-events-none absolute right-1 h-[2px] -translate-y-px rounded-full bg-primary" data-drop-hint
          style={{ top: hint.top, left: 4 + hint.indent * INDENT + 16 }} />}
        {!rows.length && <p className="px-1.5 py-1 text-[13px] text-muted-foreground">No scenes yet: name the first one below.</p>}
      </div>
      <NewScene onAdd={(t) => add(t)} phone={phone} />
      {p.unknown.length > 0 && <Unknown p={p} />}
    </div>
  )
}

function NewScene({ onAdd, phone }: { onAdd: (title: string) => Promise<boolean>; phone: boolean }) {
  const [text, setText] = useState("")
  const why = text.trim() ? nameProblem(text) : null
  return (
    <form className="flex flex-col px-1" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && !why && await onAdd(text.trim())) setText("") }}>
      <div className="flex items-center gap-1">
        <Plus className="size-3.5 shrink-0 text-tertiary" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="New scene" aria-label="New scene" data-new-scene
          onKeyDown={(e) => { if (e.key === "Escape") setText("") }} aria-invalid={!!why}
          className={cn("h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-tertiary", phone && "h-10 text-[15px]", why && "text-[var(--red)]")} />
      </div>
      {why && <p className="pl-4.5 text-[11.5px] text-[var(--red)]">{why}</p>}
    </form>
  )
}

/** Notes in the scene folder that aren't scenes: add them (at the end) or ignore them, as Longform asks. */
function Unknown({ p }: { p: ProjectView }) {
  const n = p.unknown.length
  return (
    <div className="mt-1 flex flex-col gap-0.5 rounded-[8px] bg-foreground/[0.04] p-1.5 text-[12.5px]" data-unknown>
      <div className="flex items-center gap-1 px-0.5 text-muted-foreground">
        <span className="flex-1">{n === 1 ? "A note in the folder isn't a scene" : `${n} notes in the folder aren't scenes`}</span>
        {n > 1 && <button type="button" className="cursor-pointer rounded-[4px] px-1 hover:bg-foreground/[0.08] hover:text-foreground"
          onClick={() => void run("include", { project: p.path, names: p.unknown }, "Couldn't add them")}>Add all</button>}
      </div>
      {p.unknown.map((name) => (
        <div key={name} className="flex h-6 items-center gap-1 px-0.5" data-unknown-note={name}>
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <button type="button" className="cursor-pointer rounded-[4px] px-1 text-primary hover:bg-foreground/[0.08]"
            onClick={() => void run("include", { project: p.path, names: [name] }, "Couldn't add it")}>Add</button>
          <button type="button" className="cursor-pointer rounded-[4px] px-1 text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
            onClick={() => void run("include", { project: p.path, names: [name], ignore: true }, "Couldn't ignore it")}>Ignore</button>
        </div>
      ))}
    </div>
  )
}

// ---------- the project: words, drafts, the session

function ProjectTab({ d, p, file }: { d: Data; p: ProjectView; file: string }) {
  const drafts = d.projects.filter((x) => x.title === p.title)
  const goal = d.settings.sessionGoal, scope = d.settings.applyGoalTo
  const paths = scope === "project" ? (p.format === "single" ? [p.path] : p.scenes.map((s) => s.path)) : scope === "note" ? [file] : []
  const done = progress(d.session ? { ...d.session, base: {} } : undefined, scope, paths)
  const max = Math.max(1, ...d.history.map((h) => h.total))
  return (
    <div className="flex flex-col gap-3 px-1 text-[13px]" data-writing-project>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={drafts.length > 1 ? "Words in this draft" : "Words"} value={fmt(p.words)} />
        {p.format === "scenes" && <Stat label="Scenes" value={fmt(p.scenes.length)} />}
      </div>
      {drafts.length > 1 && (
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[11.5px] font-medium text-muted-foreground">Drafts</h3>
          {drafts.map((x) => (
            <button key={x.path} type="button" onClick={() => select(x.path)} aria-current={x.path === p.path}
              className={cn("flex h-7 cursor-pointer items-center gap-2 rounded-[5px] px-1.5 text-left hover:bg-foreground/[0.05]", x.path === p.path && "bg-foreground/[0.08] font-medium")}>
              <span className="min-w-0 flex-1 truncate">{x.draftTitle ?? draftName(x)}</span>
              <span className="text-[11.5px] text-tertiary tabular-nums">{fmt(x.words)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1.5 rounded-[10px] bg-foreground/[0.04] p-2.5" data-session>
        <div className="flex items-center gap-2.5">
          {goal > 0 && <Ring value={done} goal={goal} color="var(--writing-projects)" size={40} />}
          <div className="min-w-0 flex-1">
            <div className="font-semibold tabular-nums">{goal > 0 ? `${fmt(done)} of ${fmt(goal)}` : words(done)}</div>
            <div className="text-[12px] text-muted-foreground">
              {d.session ? `words this session${scope === "project" ? ", in this project" : scope === "note" ? ", in the open note" : ""}` : "No session yet"}
            </div>
          </div>
        </div>
        <button type="button" onClick={() => void run("session.new", {}, "Couldn't start a session")}
          className="self-start cursor-pointer rounded-[5px] px-1 text-[12px] text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">Start a new session</button>
      </div>
      {d.history.length > 1 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-[11.5px] font-medium text-muted-foreground">Sessions</h3>
          {d.history.slice(0, 7).map((h) => (
            <div key={h.start} className="flex items-center gap-2 text-[12px]">
              <span className="w-20 shrink-0 text-muted-foreground tabular-nums">{new Date(h.start).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
              <span className="h-1.5 rounded-full bg-[var(--writing-projects)]" style={{ width: `${Math.max(2, (h.total / max) * 100)}%`, maxWidth: "60%" }} />
              <span className="ml-auto text-tertiary tabular-nums">{fmt(h.total)}</span>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={() => openFile(p.path)} className="self-start cursor-pointer text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
        Open {p.format === "single" ? "the note" : "the index note"}
      </button>
    </div>
  )
}

/** A draft without a name of its own: its folder's name (a many-scene project), else its note's. */
const draftName = (p: ProjectView) => (p.format === "scenes" ? p.path.split("/").slice(-2, -1)[0] || p.title : p.path.split("/").pop()!.replace(/\.md$/, ""))

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-[10px] bg-foreground/[0.04] px-2.5 py-2">
    <div className="text-[18px] font-semibold tabular-nums">{value}</div>
    <div className="text-[11.5px] text-muted-foreground">{label}</div>
  </div>
)

// ---------- compile: a workflow's steps, their options, and the button

/** Compile a project with a workflow, then say where it went: open it, or export it to PDF. */
export async function compileProject(p: ProjectView, workflow?: string) {
  const r = await run<{ written: { path: string; open: boolean }[]; words: number; missing: string[] }>("compile", { project: p.path, ...(workflow ? { workflow } : {}) }, "Couldn't compile")
  if (!r) return
  const out = r.written.at(-1)
  if (out?.open) openFile(out.path)
  const gone = r.missing.length ? ` ${r.missing.length} missing scene${r.missing.length > 1 ? "s" : ""} left out.` : ""
  if (!out) return notify(`Compiled ${words(r.words)}; the workflow saves nothing (add Save as note).${gone}`)
  notify(`Compiled ${words(r.words)} into ${out.path.split("/").pop()}.${gone}`, {
    action: { label: "Export to PDF", run: () => { openFile(out.path); setTimeout(() => runCommandById("export-pdf:pdf"), 400) } },
  })
}

function CompileTab({ d, p }: { d: Data; p: ProjectView }) {
  const names = Object.keys(d.workflows)
  const name = p.workflow && d.workflows[p.workflow] ? p.workflow : names[0]
  const [picked, setPicked] = useState<string | null>(null)
  const wname = picked && d.workflows[picked] ? picked : name
  const w = wname ? d.workflows[wname] : null
  const [busy, setBusy] = useState(false)
  const save = (next: Workflow, from?: string) => run("workflow.save", { name: next.name, workflow: next, ...(from ? { from } : {}) }, "Couldn't save the workflow")
  const ask = (title: string, typed: string, done: (name: string) => void) => choose({
    title, placeholder: "Workflow name…", items: [], typed,
    empty: <p className="px-3 py-6 text-center text-[15px] text-muted-foreground">Type a name, then Enter</p>,
    other: (t) => (t.trim() ? { id: t.trim(), label: d.workflows[t.trim()] ? `${t.trim()} is taken` : `Use “${t.trim()}”` } : null),
    onPick: (it) => { if (!d.workflows[it.id]) done(it.id) },
  })
  const menu = (): MenuItem[] => [
    ...names.map((n) => ({ label: n, checked: n === wname, run: () => setPicked(n) })),
    { label: "New workflow…", sep: true, run: () => ask("New workflow", "", (n) => { void save({ name: n, description: "", steps: [{ id: "concatenate-text", optionValues: {} }, { id: "write-to-note", optionValues: {} }] }); setPicked(n) }) },
    ...(w ? [
      { label: "Rename…", run: () => ask("Rename workflow", w.name, (n) => { void save({ ...w, name: n }, w.name); setPicked(n) }) },
      { label: "Duplicate", run: () => { let n = `${w.name} copy`; for (let i = 2; d.workflows[n]; i++) n = `${w.name} copy ${i}`; void save({ ...w, name: n }); setPicked(n) } },
      { label: "Delete…", danger: true, disabled: names.length < 2, run: async () => {
        if (await confirmDialog({ title: `Delete the workflow ${w.name}?`, body: "Projects that used it compile with the first workflow.", confirm: "Delete", danger: true })) {
          await run("workflow.save", { name: w.name }, "Couldn't delete the workflow"); setPicked(null)
        }
      } },
    ] : []),
  ]
  if (!w) return <p className="px-1 text-[13px] text-muted-foreground">No workflows.</p>
  const check = checkWorkflow(w, p.format === "scenes")
  const steps = w.steps.map((s, i) => ({ key: `${i}:${s.id}`, s, i }))
  const setStep = (i: number, values: Record<string, unknown>) => void save({ ...w, steps: w.steps.map((s, k) => (k === i ? { ...s, optionValues: { ...s.optionValues, ...values } } : s)) })
  return (
    <div className="flex flex-col gap-2 px-1 text-[13px]" data-writing-compile>
      <div className="flex items-center gap-1">
        <span className="text-muted-foreground">Workflow</span>
        <button type="button" onClick={(e) => menuBelow(e, menu())} data-workflow-picker
          className="flex h-7 min-w-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 font-medium hover:bg-foreground/[0.06]">
          <span className="truncate">{w.name}</span><ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </div>
      <textarea key={`${w.name}:d`} defaultValue={w.description} placeholder="What this workflow is for" rows={2} aria-label="Workflow description"
        onBlur={(e) => { if (e.currentTarget.value !== w.description) void save({ ...w, description: e.currentTarget.value }) }}
        className="resize-none rounded-[6px] bg-foreground/[0.04] px-2 py-1 text-[12.5px] text-muted-foreground outline-none focus:ring-1 focus:ring-primary/40" />
      <SortableList ids={steps.map((x) => x.key)} className="flex flex-col gap-1.5" onMove={(from, to) => {
        const a = steps.findIndex((x) => x.key === from), b = steps.findIndex((x) => x.key === to)
        const next = [...w.steps]; const [it] = next.splice(a, 1); next.splice(b, 0, it)
        void save({ ...w, steps: next })
      }}>
        {(key) => {
          const { s, i } = steps.find((x) => x.key === key)!, info = d.steps.find((x) => x.id === s.id)
          const kind = check.kinds[i], bad = check.error && check.at === i
          return (
            <div className={cn("flex flex-col gap-1 rounded-[8px] border-[0.5px] border-border bg-card px-2 py-1.5", bad && "border-[var(--red)]")} data-step={s.id}>
              <div className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-medium">{info?.name ?? s.id}</span>
                {kind && <span className="rounded-[4px] bg-foreground/[0.06] px-1 text-[10.5px] text-muted-foreground">{kind}</span>}
                <button type="button" aria-label={`Remove step ${info?.name ?? s.id}`} onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => void save({ ...w, steps: w.steps.filter((_, k) => k !== i) })}
                  className="grid size-5 cursor-pointer place-items-center rounded-[4px] text-tertiary hover:bg-foreground/[0.08] hover:text-foreground"><X className="size-3.5" /></button>
              </div>
              {info && info.options.length > 0 && <div className="flex flex-col gap-1" onPointerDown={(e) => e.stopPropagation()}>
                {info.options.map((o) => {
                  const v = s.optionValues[o.id] ?? o.default
                  if (o.type === "Boolean") return (
                    <label key={o.id} className="flex items-center gap-2 text-[12px] text-muted-foreground" data-tip={o.description}>
                      <span className="flex-1">{o.name}</span><Switch on={v !== false} label={o.name} onChange={(on) => setStep(i, { [o.id]: on })} />
                    </label>
                  )
                  const shownText = String(v).replace(/\n/g, "\\n")
                  return (
                    <label key={o.id} className="flex flex-col gap-0.5 text-[12px] text-muted-foreground" data-tip={o.description}>
                      <span>{o.name}</span>
                      {o.type === "MultilineText"
                        ? <textarea key={`${w.name}:${key}:${shownText}`} defaultValue={String(v)} rows={3} onBlur={(e) => { if (e.currentTarget.value !== String(v)) setStep(i, { [o.id]: e.currentTarget.value }) }}
                          className="rounded-[5px] bg-foreground/[0.04] px-1.5 py-1 font-mono text-[12px] text-foreground outline-none focus:ring-1 focus:ring-primary/40" />
                        : <input key={`${w.name}:${key}:${shownText}`} defaultValue={shownText} onBlur={(e) => { if (e.currentTarget.value !== shownText) setStep(i, { [o.id]: e.currentTarget.value }) }}
                          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur() }}
                          className="h-6 rounded-[5px] bg-foreground/[0.04] px-1.5 font-mono text-[12px] text-foreground outline-none focus:ring-1 focus:ring-primary/40" />}
                    </label>
                  )
                })}
              </div>}
              {bad && <p className="text-[12px] text-[var(--red)]">{check.error}</p>}
            </div>
          )
        }}
      </SortableList>
      <button type="button" data-add-step onClick={() => choose({
        title: "Add a step", placeholder: "Step…",
        items: d.steps.map((x) => ({ id: x.id, label: x.name, detail: `${x.kinds.join(", ")}: ${x.description}` })),
        onPick: (it) => void save({ ...w, steps: [...w.steps, { id: it.id, optionValues: {} }] }),
      })} className="flex h-7 cursor-pointer items-center gap-1 self-start rounded-[6px] px-1.5 text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
        <Plus className="size-3.5" />Add step
      </button>
      <Button look="primary" size="small" busy={busy} disabled={!!check.error} data-compile
        onClick={async () => { setBusy(true); try { await compileProject(p, wname) } finally { setBusy(false) } }}>
        Compile {p.format === "scenes" ? `${p.scenes.length} scenes` : "note"}
      </Button>
      {check.error && !check.kinds.length && check.at === 0 && w.steps.length === 0 && <p className="text-[12px] text-muted-foreground">Add steps to compile.</p>}
    </div>
  )
}
