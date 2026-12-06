// Writing sessions as Longform keeps them: the words written since a session began, per note, against a goal. A note
// that shrinks keeps the most it reached unless deletions count; a note made in the session counts whole.
export type Session = { start: string; day: string; base: Record<string, number>; written: Record<string, number>; total: number }
export type SessionOptions = { newEachDay: boolean; countDeletions: boolean; keep: number }

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

export const newSession = (counts: Record<string, number>, now: Date): Session =>
  ({ start: now.toISOString(), day: dayOf(now), base: { ...counts }, written: {}, total: 0 })

/** The sessions after the notes' word counts are now `counts`: a new one first when there's none or a day began. A
 *  note not seen before counts whole if `born` says it was made in the session, else from what it has now. */
export function tick(sessions: Session[], counts: Record<string, number>, now: Date, o: SessionOptions, born: (path: string) => number | undefined = () => Infinity): Session[] {
  let s = sessions[0], list = sessions
  if (!s || (o.newEachDay && s.day !== dayOf(now))) { s = newSession(counts, now); list = [s, ...sessions] }
  const base = { ...s.base }, written = { ...s.written }
  for (const [p, n] of Object.entries(counts)) {
    base[p] ??= (born(p) ?? 0) >= Date.parse(s.start) ? 0 : n
    let w = Math.max(0, n - base[p])
    if (!o.countDeletions) w = Math.max(w, written[p] ?? 0)
    if (w) written[p] = w
    else delete written[p]
  }
  const total = Object.values(written).reduce((a, b) => a + b, 0)
  return [{ ...s, base, written, total }, ...list.slice(1)].slice(0, Math.max(1, o.keep))
}

/** A note moved: the current session follows it, so its words aren't counted again. */
export function moved(sessions: Session[], from: string, to: string): Session[] {
  const s = sessions[0]
  if (!s || (!(from in s.base) && !(from in s.written))) return sessions
  const base = { ...s.base }, written = { ...s.written }
  if (from in base) { base[to] = base[from]; delete base[from] }
  if (from in written) { written[to] = written[from]; delete written[from] }
  return [{ ...s, base, written }, ...sessions.slice(1)]
}

/** A note that already had words joined a project: what it has now isn't written in this session. */
export function baseline(sessions: Session[], path: string, words: number): Session[] {
  const s = sessions[0]
  if (!s || path in s.base) return sessions
  return [{ ...s, base: { ...s.base, [path]: words } }, ...sessions.slice(1)]
}

/** Words written in the session towards a goal: in every note, in a project's notes, or in one note. */
export function progress(s: Session | undefined, scope: "all" | "project" | "note", paths: string[] = []) {
  if (!s) return 0
  if (scope === "all") return s.total
  return paths.reduce((a, p) => a + (s.written[p] ?? 0), 0)
}
