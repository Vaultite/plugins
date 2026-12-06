// Word counts for prose: frontmatter, comments, inline queries and Markdown marks left out; a word is a run of letters,
// digits and marks (inner ' ’ - . , kept: don't, 3.14), and each Chinese or Japanese character counts as one.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’\-.,][\p{L}\p{N}\p{M}]+)*/gu

/** A note's text without what isn't read as prose. */
export function proseOf(text: string): string {
  return text
    .replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/%%[\s\S]*?%%/g, " ")
    .replace(/`\$?=[^`]*`/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[.\][ \t]*/gm, "")
    .replace(/[*_~=#>`|]/g, " ")
}

export const countWords = (text: string) => proseOf(text).replace(CJK, " $& ").match(WORD)?.length ?? 0
