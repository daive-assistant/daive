import type { Values } from "./template.ts"

/**
 * The document a template shows in, on a page of Daive as in an exported file. A template's code is
 * treated as written by someone else: it runs in a frame without origin, which reaches neither the
 * page, nor the network, nor another window.
 *
 * Two frames, one in the other: the inner one runs the code; the outer one runs nothing and holds
 * the policy a frame cannot hold for itself, `frame-src 'none'`, which keeps the inner one from
 * going to an address (and taking what it shows with it). Both have the same policy: a `srcdoc`
 * takes that of the document it is in, so each allows the one script there is, by its digest.
 *
 * Any style written in the document is let in: a library draws with the `<style>` elements and the
 * `style` attributes it makes. It gives the code nothing it had not (a script already sets any
 * style through the CSSOM), and a style reaches no address: neither a sheet, a picture nor a font.
 */

/** A script or a style as an HTML page holds it: nothing in it ends its element. */
export const inlineCode = (code: string): string =>
  code.replace(/<(?=\/(?:script|style)|!--)/gi, "\\x3c")

/** A style as an HTML page holds it (a CSS escape is not JavaScript's). */
export const inlineStyle = (css: string): string => css.replace(/<(?=\/style|!--)/gi, "\\3c ")

/** `value` as JSON an HTML page holds. */
export const inlineJson = (value: unknown): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c")

const attributeOf = (html: string): string =>
  html.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")

/** The outer document's one style: the frame fills it. */
export const OUTER_STYLE =
  "html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}"

/** A template compiled, as a page holds it: `inlineCode`'s and `inlineStyle`'s text, digested. */
export interface CompiledCode {
  readonly js: string
  readonly css: string
  /** `sha256-…` of `js`, and of `css`. */
  readonly jsHash: string
  readonly cssHash: string
}

/** The policy of both documents. */
export const policyOf = (code: Pick<CompiledCode, "jsHash">): string =>
  [
    "default-src 'none'",
    `script-src '${code.jsHash}'`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ")

/** What a document shows at once, without a page to tell it (an exported file). */
export interface Boot {
  readonly inputs: Values
  readonly data: Values
}

/** The id of the element that holds `Boot`, read by `web/library`. */
export const BOOT_ID = "daive-boot"

const headOf = (policy: string, title: string) =>
  `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${attributeOf(policy)}"><meta name="viewport" content="width=device-width"><meta name="referrer" content="no-referrer"><title>${attributeOf(title)}</title>`

/** The whole document: what a frame of Daive gets as `srcdoc`, and what an export saves. */
export const documentOf = (input: {
  readonly code: CompiledCode
  readonly title: string
  readonly boot?: Boot | undefined
}): string => {
  const { code, title, boot } = input
  const policy = policyOf(code)
  const inner = [
    `<!doctype html><html lang="en" data-theme="light"><head>${headOf(policy, title)}`,
    `<style>${code.css}</style></head><body><div id="root"></div>`,
    boot === undefined
      ? ""
      : `<script type="application/json" id="${BOOT_ID}">${inlineJson(boot)}</script>`,
    `<script>${code.js}</script></body></html>`,
  ].join("")
  return [
    `<!doctype html><html lang="en"><head>${headOf(policy, title)}<style>${OUTER_STYLE}</style></head>`,
    `<body><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="${attributeOf(title)}" srcdoc="${attributeOf(inner)}"></iframe></body></html>`,
  ].join("")
}

/** The name of an exported file: the template's, and the day. */
export const exportFileOf = (name: string, now: Date): string => {
  const two = (value: number) => String(value).padStart(2, "0")
  return `${name}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.html`
}
