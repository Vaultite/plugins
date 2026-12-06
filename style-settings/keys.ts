// What Style Settings' sections are and the keys their values are kept under: no parser, so the app loads YAML only for
// a stylesheet that has @settings (parse.ts).
export type Option = { label: string; value: string }
export type Setting = {
  id: string; type: string; title: string; description: string
  default?: unknown; defaultLight?: string; defaultDark?: string
  options?: Option[]; allowEmpty?: boolean; quotes?: boolean
  format?: string; min?: number; max?: number; step?: number
  opacity?: boolean; altFormat?: { id: string; format: string }[]
  level?: number; collapsed?: boolean; markdown?: boolean
}
export type Section = { id: string; name: string; collapsed: boolean; settings: Setting[]; source: string }
export type Found = { sections: Section[]; problems: string[] }

/** The types it draws and applies; others (color-gradient) are listed as problems, not drawn. */
export const TYPES = ["heading", "info-text", "class-toggle", "class-select", "variable-text", "variable-number",
  "variable-number-slider", "variable-select", "variable-color", "variable-themed-color"]

/** A name a CSS variable or class can take: anything else is dropped, so a value can't reach outside its rule. */
export const NAME = /^-?[A-Za-z_][\w-]*$/

/** The key a value is kept under in data.json, as Obsidian's Style Settings keeps it (so its data.json carries over). */
export const keyOf = (section: string, id: string, mode?: "light" | "dark") => `${section}@@${id}${mode ? `@@${mode}` : ""}`
