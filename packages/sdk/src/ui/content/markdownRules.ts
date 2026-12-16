/**
 * The rules that keep Markdown safe and the small tree transforms it needs, without React: what a
 * link may point at, GitHub alerts, references turned into chips, heading ids.
 */
import GithubSlugger from "github-slugger"

/** What a link may open: the web (`http`, `https`) and the app's own routes (`#/…`, `#anchor`). */
export const safeHref = (
  href: string,
  resolveLink?: ((href: string) => string | null) | undefined,
): string | null => {
  const trimmed = href.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith("#")) return trimmed
  if (resolveLink === undefined) return null
  const resolved = resolveLink(trimmed)
  if (resolved === null) return null
  // What the resolver returns obeys the same rule, plus same-origin paths (`/docs/…` assets).
  if (/^https?:\/\//i.test(resolved) || resolved.startsWith("#")) return resolved
  if (resolved.startsWith("/") && !resolved.startsWith("//")) return resolved
  return null
}

/**
 * What a docs image may load: only what `resolveLink` turns into a same-origin path (the docs'
 * own folder); never a remote image.
 */
export const safeImageSrc = (
  src: string,
  resolveLink?: ((href: string) => string | null) | undefined,
): string | null => {
  if (resolveLink === undefined) return null
  const resolved = resolveLink(src.trim())
  return resolved?.startsWith("/") === true && !resolved.startsWith("//") ? resolved : null
}

/** Whether a link leaves the app (opens in a new tab, with an external mark). */
export const isExternal = (href: string): boolean => /^https?:\/\//i.test(href)

/** Cuts a source at `max` characters, at the last space before it when one is near. */
export const cutSource = (
  source: string,
  max: number | undefined,
): { readonly text: string; readonly cut: boolean } => {
  if (max === undefined || source.length <= max) return { text: source, cut: false }
  const head = source.slice(0, max)
  const space = head.lastIndexOf(" ")
  return { text: space > max * 0.8 ? head.slice(0, space) : head, cut: true }
}

export type AlertKind = "note" | "tip" | "important" | "warning" | "caution"
const ALERT = /^\[!(note|tip|important|warning|caution)\]\s*/i

/** The few mdast fields these transforms read and write. */
interface MdNode {
  type: string
  value?: string
  depth?: number
  children?: Array<MdNode>
  data?: { hName?: string; hProperties?: Record<string, unknown> }
}

const textOf = (node: MdNode): string => node.value ?? (node.children ?? []).map(textOf).join("")

/** `> [!note]` blockquotes become `aside` callouts (GitHub and GitLab alerts). */
export const remarkAlerts = () => (tree: unknown) => {
  const walk = (node: MdNode) => {
    if (node.type === "blockquote") {
      const first = node.children?.[0]
      const text = first?.type === "paragraph" ? first.children?.[0] : undefined
      const match = text?.type === "text" ? ALERT.exec(text.value ?? "") : null
      if (match !== null && text !== undefined && first !== undefined) {
        text.value = (text.value ?? "").slice(match[0].length)
        if (text.value === "" && first.children !== undefined) {
          first.children.shift()
          // A line break after the marker leaves an empty break first: drop it too.
          if (first.children[0]?.type === "break") first.children.shift()
        }
        node.data = {
          hName: "aside",
          hProperties: { dataAlert: (match[1] ?? "note").toLowerCase() },
        }
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree as MdNode)
}

/** Heading ids, as the docs index computes them (`github-slugger`), for anchors. */
export const remarkHeadingIds = () => (tree: unknown) => {
  const slugger = new GithubSlugger()
  const walk = (node: MdNode) => {
    if (node.type === "heading") {
      node.data = {
        ...node.data,
        hProperties: { ...node.data?.hProperties, id: slugger.slug(textOf(node)) },
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree as MdNode)
}

export interface ReferenceMatch<C> {
  readonly start: number
  readonly end: number
  readonly chip: C
}

/**
 * Text that names references (`team/api!42`) becomes chips: each match is cut out of its text
 * node into a `span` carrying the chip's index in `chips`. Code and links are left alone.
 */
export const remarkReferences =
  <C>(find: (text: string) => ReadonlyArray<ReferenceMatch<C>>, chips: Array<C>) =>
  () =>
  (tree: unknown) => {
    const walk = (node: MdNode) => {
      if (node.children === undefined || node.type === "link" || node.type === "linkReference") {
        return
      }
      node.children = node.children.flatMap((child): Array<MdNode> => {
        if (child.type !== "text" || child.value === undefined) {
          walk(child)
          return [child]
        }
        const value = child.value
        const matches = [...find(value)]
          .filter(
            (match) => match.start >= 0 && match.end <= value.length && match.start < match.end,
          )
          .sort((a, b) => a.start - b.start)
        if (matches.length === 0) return [child]
        const parts: Array<MdNode> = []
        let at = 0
        for (const match of matches) {
          if (match.start < at) continue
          if (match.start > at) parts.push({ type: "text", value: value.slice(at, match.start) })
          chips.push(match.chip)
          parts.push({
            type: "daiveReference",
            data: { hName: "span", hProperties: { dataReference: String(chips.length - 1) } },
            children: [{ type: "text", value: value.slice(match.start, match.end) }],
          })
          at = match.end
        }
        if (at < value.length) parts.push({ type: "text", value: value.slice(at) })
        return parts
      })
    }
    walk(tree as MdNode)
  }
