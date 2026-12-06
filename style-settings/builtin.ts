// The app's own knobs that Settings doesn't have (fonts and text sizes it has), said as a Style Settings section: the
// accent and the notes' line width are the app's CSS variables (--primary, --ring; --line-width).
import type { Section } from "./keys.ts"

export const APP = "vaultite"

// (as parse.ts reads it from Style Settings' YAML, written out: the app parses no YAML to start; the test compares them)
const SECTION: Section = {
  id: APP, name: "Vaultite", collapsed: false, source: "Vaultite", settings: [
    { id: "primary", type: "variable-color", title: "Accent colour", description: "Buttons, links, switches and the cursor. Unset, the colour scheme's",
      format: "hex", altFormat: [{ id: "ring", format: "hex" }] },
    { id: "line-width", type: "variable-number-slider", title: "Line width", description: "A note's widest line, in pixels", default: 700, format: "px",
      min: 500, max: 1400, step: 20 },
  ],
}

/** Its section: its defaults are the app's look, so they're never written (outputOf's `quiet`). */
export const appSection = (): Section => structuredClone(SECTION)
