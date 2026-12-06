// Style settings: the app's own section, written out so the app parses no YAML to start, is what its YAML reads as.
//   node style-settings/.test/test.ts
import { isDeepStrictEqual } from "node:util"
import { check, done } from "../../testkit.ts"

const { readSettings } = await import("../parse.ts")
const { appSection } = await import("../builtin.ts")

const YAML = `/* @settings
name: Vaultite
id: vaultite
settings:
  - id: primary
    title: Accent colour
    description: Buttons, links, switches and the cursor. Unset, the colour scheme's
    type: variable-color
    format: hex
    alt-format:
      - id: ring
        format: hex
  - id: line-width
    title: Line width
    description: A note's widest line, in pixels
    type: variable-number-slider
    default: 700
    min: 500
    max: 1400
    step: 20
    format: px
*/`
const read = readSettings(YAML, "Vaultite")
check("the app's section is its YAML's", isDeepStrictEqual(appSection(), read.sections[0]) && !read.problems.length, [appSection(), read])
check("each call is a copy of its own", appSection() !== appSection() && appSection().settings !== appSection().settings)
done()
