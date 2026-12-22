import { CLOSED_TYPES } from "../../shared/model.ts"

/**
 * What the page of an issue shows of its text, pure. Linear's images are signed addresses that
 * expire within minutes: each is a link to the issue in Linear instead, never the image itself.
 */

/** An image of Markdown, `![alt](address "title")`. */
const IMAGE = /!\[[^\]\n]*\]\(\s*<?[^)\s>]+>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g

/** `markdown` with each image replaced by a link `label` to `url`. */
export const imagesAsLinks = (markdown: string, label: string, url: string): string =>
  markdown.replace(IMAGE, () => `[${label}](${url})`)

/** How many of `subIssues` are closed. */
export const doneOf = (
  subIssues: ReadonlyArray<{ readonly state: { readonly type: string } | null }>,
): number => subIssues.filter((one) => CLOSED_TYPES.some((type) => type === one.state?.type)).length
