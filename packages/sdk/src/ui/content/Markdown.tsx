import {
  ChevronDown,
  CircleExclamationPoint,
  ExternalLink,
  Info,
  Lightbulb,
  OctagonAlert,
  TriangleExclamationPoint,
} from "lucide-react"
import {
  createContext,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import ReactMarkdown, { type Components, type UrlTransform } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import type { LucideIcon } from "../types.ts"
import { CodeBlock } from "./CodeBlock.tsx"
import {
  type AlertKind,
  cutSource,
  isExternal,
  type ReferenceMatch,
  remarkAlerts,
  remarkHeadingIds,
  remarkReferences,
  safeHref,
  safeImageSrc,
  splitStable,
  withDefinitions,
} from "./markdownRules.ts"

export interface MarkdownProps {
  readonly source: string
  /** `conversation` 14 / 22, `docs` 14 / 24, `compact` 13 / 18. */
  readonly variant?: "conversation" | "docs" | "compact" | undefined
  /** Cuts the text there, with a visible "Text cut here". */
  readonly maxLength?: number | undefined
  /** Folds above this height (px), with a gradient and "Show all". */
  readonly fold?: { readonly maxHeight: number } | undefined
  /** Finds references in plain text and gives the chip that replaces each. */
  readonly references?: ((text: string) => ReadonlyArray<ReferenceMatch<ReactNode>>) | undefined
  /** Turns a link that is neither `http(s)` nor `#…` into an address, or refuses it (`null`). */
  readonly resolveLink?: ((href: string) => string | null) | undefined
  /** Gives headings their slug as `id`. */
  readonly headingAnchors?: boolean | undefined
  /**
   * What else a code block lets me do, beside its copy button (`CodeBlock`'s `action`); `null`
   * for none. Keep it stable (`useCallback`): the text is drawn again when it changes. While the
   * text is written, only a finished block's code gets it, never a block still open.
   */
  readonly codeAction?: ((code: CodeOf) => ReactNode) | undefined
  /**
   * The text is still written: each finished block is parsed once, only the end again, and a
   * finished block keeps its nodes (I can select it, copy it, run its code meanwhile). Once an
   * instance has written this way, it stays cut in blocks when the text is done.
   */
  readonly streaming?: boolean | undefined
  readonly className?: string | undefined
}

/** A code block of the text: its fence's language, its text. */
export interface CodeOf {
  readonly language: string | undefined
  readonly text: string
}

const VARIANTS = {
  conversation: "text-body-prose",
  docs: "text-docs-prose",
  compact: "text-small",
} as const

/**
 * Markdown made safe: no raw HTML, links only to the web and to the app, images as
 * links (except in docs, from the docs' own folder), read-only task lists, tables that scroll,
 * alerts as callouts, code through `CodeBlock`. Text written by others is shown as such by the
 * page around it.
 */
export const Markdown = ({
  source,
  variant = "conversation",
  maxLength,
  fold,
  references,
  resolveLink,
  headingAnchors = false,
  codeAction,
  streaming = false,
  className,
}: MarkdownProps) => {
  const t = useT(ComponentsMessages)
  const [unfolded, setUnfolded] = useState(false)
  const { text, cut } = cutSource(source, maxLength)

  // One table for the whole life of the text: a new table would be new types, every node rebuilt.
  const components = useMemo(() => componentsFor(variant, t), [variant, t])
  const urlTransform = useCallback<UrlTransform>(
    (url, key) =>
      key === "src"
        ? variant === "docs"
          ? (safeImageSrc(url, resolveLink) ?? "")
          : url
        : (safeHref(url, resolveLink) ?? ""),
    [variant, resolveLink],
  )

  const wrote = useRef(false)
  if (streaming) wrote.current = true
  // Heading ids count every heading of the text: they need it whole.
  const split = wrote.current && !headingAnchors
  const { done, tail, definitions } = split
    ? splitStable(text)
    : { done: [], tail: text, definitions: "" }
  const end = useThrottledText(tail, streaming && tail.length > HUGE_TAIL)
  const chunk = (key: number, block: string, finished: boolean) => (
    <Chunk
      key={key}
      text={split ? withDefinitions(block, definitions) : block}
      components={components}
      urlTransform={urlTransform}
      references={references}
      headingAnchors={headingAnchors}
      codeAction={finished ? codeAction : undefined}
    />
  )
  // One list of blocks, keyed by rank: the end that freezes keeps its place, and its nodes.
  const rendered = [
    ...done.map((block, rank) => chunk(rank, block, true)),
    chunk(done.length, end, !streaming),
  ]

  // The fold shows only when the content is taller than it: a short plan is never cut.
  const body = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const maxHeight = fold?.maxHeight
  useLayoutEffect(() => {
    const element = body.current
    if (element === null || maxHeight === undefined) return
    const measure = () => setOverflows(element.scrollHeight > maxHeight + 1)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    return () => observer.disconnect()
  }, [maxHeight, text])

  const foldable = fold !== undefined && overflows
  const folded = foldable && !unfolded
  return (
    <div className={cx("relative min-w-0", className)}>
      <div
        ref={body}
        className={cx(
          "min-w-0 text-primary break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
          VARIANTS[variant],
          variant !== "docs" && "max-w-[72ch]",
          folded && "overflow-hidden",
        )}
        style={folded ? { maxHeight } : undefined}
      >
        {rendered}
        {cut ? (
          <p className="mt-3 flex items-center gap-2 text-small text-tertiary">
            <span aria-hidden className="h-px w-6 bg-strong" />
            {t("textCut")}
          </p>
        ) : null}
      </div>
      {!foldable ? null : (
        <div
          className={cx(
            "flex justify-start",
            folded
              ? "relative -mt-12 h-12 items-end bg-linear-to-b from-transparent to-(--fold-bg,var(--daive-surface))"
              : "mt-2",
          )}
        >
          <button
            type="button"
            aria-expanded={!folded}
            onClick={() => setUnfolded((value) => !value)}
            className={cx(
              "inline-flex h-6 items-center gap-1 rounded-full border border-default bg-raised px-2.5",
              "text-caption text-secondary shadow-xs hover:text-primary",
              focusRing,
            )}
          >
            <ChevronDown
              aria-hidden
              className={cx("size-3.5 transition-transform duration-base", !folded && "rotate-180")}
            />
            {folded ? t("showAll") : t("showLess")}
          </button>
        </div>
      )}
    </div>
  )
}

const ALERTS: Readonly<
  Record<
    AlertKind,
    {
      icon: LucideIcon
      /** v0's callout: a line on its left and a soft fill, in its tone. */
      tone: string
      title: string
      label: "alertNote" | "alertTip" | "alertImportant" | "alertWarning" | "alertCaution"
    }
  >
> = {
  note: {
    icon: Info,
    tone: "border-info-line bg-info-soft/60",
    title: "text-info",
    label: "alertNote",
  },
  tip: {
    icon: Lightbulb,
    tone: "border-success-line bg-success-soft/60",
    title: "text-success",
    label: "alertTip",
  },
  important: {
    icon: CircleExclamationPoint,
    tone: "border-working-line bg-working-soft/60",
    title: "text-working",
    label: "alertImportant",
  },
  warning: {
    icon: TriangleExclamationPoint,
    tone: "border-warning-line bg-warning-soft/60",
    title: "text-warning",
    label: "alertWarning",
  },
  caution: {
    icon: OctagonAlert,
    tone: "border-danger-line bg-danger-soft/60",
    title: "text-danger",
    label: "alertCaution",
  },
}

type Translate = ReturnType<typeof useT<"components", (typeof ComponentsMessages.messages)["en"]>>

/** Beyond it, the end of a text still written is parsed again at most twice a second. */
const HUGE_TAIL = 60_000
const HUGE_TAIL_EVERY_MS = 500

/** `text`, or while `throttled`, its last value taken at most every `HUGE_TAIL_EVERY_MS`. */
const useThrottledText = (text: string, throttled: boolean): string => {
  const [shown, setShown] = useState(text)
  const last = useRef(0)
  useEffect(() => {
    if (!throttled) return
    const take = () => {
      last.current = Date.now()
      setShown(text)
    }
    const wait = last.current + HUGE_TAIL_EVERY_MS - Date.now()
    if (wait <= 0) {
      take()
      return
    }
    const timer = setTimeout(take, wait)
    return () => clearTimeout(timer)
  }, [text, throttled])
  // A value of another end (the block before it froze meanwhile) is never shown.
  return throttled && text.startsWith(shown) ? shown : text
}

/** The chips of the block drawn, read by its `span`s: the table of components stays the same. */
const ChipsContext = createContext<ReadonlyArray<ReactNode>>([])
/** What a code block of the block drawn lets me do: none in a block still written. */
const CodeActionContext = createContext<((code: CodeOf) => ReactNode) | undefined>(undefined)

interface ChunkProps {
  readonly text: string
  readonly components: Components
  readonly urlTransform: UrlTransform
  readonly references: MarkdownProps["references"]
  readonly headingAnchors: boolean
  readonly codeAction: MarkdownProps["codeAction"]
}

/** One block of the text, parsed again only when its text (or what draws it) changes. */
const Chunk = memo(
  ({ text, components, urlTransform, references, headingAnchors, codeAction }: ChunkProps) => {
    const chips: Array<ReactNode> = []
    const plugins = [
      remarkGfm,
      remarkAlerts,
      ...(headingAnchors ? [remarkHeadingIds] : []),
      ...(references === undefined ? [] : [remarkReferences(references, chips)]),
    ]
    return (
      <CodeActionContext.Provider value={codeAction}>
        <ChipsContext.Provider value={chips}>
          <ReactMarkdown
            skipHtml
            remarkPlugins={plugins}
            urlTransform={urlTransform}
            components={components}
          >
            {text}
          </ReactMarkdown>
        </ChipsContext.Provider>
      </CodeActionContext.Provider>
    )
  },
)

/** The `pre` of a code block, with the action its block gives. */
const Pre = ({
  code,
  variant,
  gap,
}: {
  readonly code: HastLike | undefined
  readonly variant: "conversation" | "docs" | "compact"
  readonly gap: string
}) => {
  const codeAction = useContext(CodeActionContext)
  const className =
    code !== undefined && code.type === "element" ? code.properties?.className : undefined
  const language = Array.isArray(className)
    ? className
        .map(String)
        .find((name) => name.startsWith("language-"))
        ?.slice("language-".length)
    : undefined
  const text = hastText(code)
  // A read-only editor: its language and copy button in a header (none without a language),
  // and, in a conversation, its lines numbered when there are several.
  return (
    <CodeBlock
      code={text}
      language={language}
      lineNumbers={variant !== "docs" && text.trimEnd().includes("\n")}
      action={codeAction?.({ language, text })}
      className={gap}
      maxLines={variant === "docs" ? undefined : 30}
    />
  )
}

/** A reference found in the text: its chip. */
const ReferenceSpan = ({
  index,
  children,
}: {
  readonly index: string | undefined
  readonly children: ReactNode
}) => {
  const chips = useContext(ChipsContext)
  if (index !== undefined) return <>{chips[Number(index)] ?? children}</>
  return <span>{children}</span>
}

/** Every element the Markdown may produce, styled with the tokens. */
const componentsFor = (variant: "conversation" | "docs" | "compact", t: Translate): Components => {
  const gap = variant === "docs" ? "my-4" : variant === "compact" ? "my-1.5" : "my-3"
  return {
    p: ({ children }) => <p className={gap}>{children}</p>,
    a: ({ href, children }) => {
      if (href === undefined || href === "") return <span>{children}</span>
      const external = isExternal(href)
      return (
        <a
          href={href}
          {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
          className={cx(
            "rounded-sm text-link underline decoration-link-line decoration-1 underline-offset-3",
            "transition-colors hover:decoration-link-line-hover",
            focusRing,
          )}
        >
          {children}
          {external ? (
            <>
              <ExternalLink
                aria-hidden
                className="mb-0.5 ml-0.5 inline size-3 align-middle text-tertiary"
              />
              <span className="sr-only"> ({t("newTab")})</span>
            </>
          ) : null}
        </a>
      )
    },
    img: ({ src, alt }) => {
      const label = t("image", { alt: alt ?? "" })
      if (variant === "docs" && typeof src === "string" && src !== "") {
        return (
          <img
            src={src}
            alt={alt ?? ""}
            className="my-4 max-w-full rounded-lg border border-subtle"
          />
        )
      }
      const href = typeof src === "string" ? safeHref(src) : null
      return href === null || !isExternal(href) ? (
        <span className="text-secondary">{label}</span>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(
            "rounded-sm text-link underline decoration-link-line underline-offset-3 hover:decoration-link-line-hover",
            focusRing,
          )}
        >
          {label}
        </a>
      )
    },
    h1: ({ children, id }) => heading(variant, 1, id, children, t),
    h2: ({ children, id }) => heading(variant, 2, id, children, t),
    h3: ({ children, id }) => heading(variant, 3, id, children, t),
    h4: ({ children, id }) => heading(variant, 4, id, children, t),
    h5: ({ children, id }) => heading(variant, 5, id, children, t),
    h6: ({ children, id }) => heading(variant, 6, id, children, t),
    ul: ({ children, className }) => (
      <ul
        className={cx(
          gap,
          className?.includes("contains-task-list") ? "list-none pl-1" : "list-disc pl-5",
          "marker:text-tertiary [&_ol]:my-1 [&_ul]:my-1",
        )}
      >
        {children}
      </ul>
    ),
    ol: ({ children, start }) => (
      <ol
        start={start}
        className={cx(gap, "list-decimal pl-5 marker:text-tertiary [&_ol]:my-1 [&_ul]:my-1")}
      >
        {children}
      </ol>
    ),
    li: ({ children, className }) => (
      <li
        className={cx(
          "my-0.5 pl-0.5",
          // The box hangs on the left: the text flows as text (a flex row would put every code
          // span and text node apart, as if spaced).
          className?.includes("task-list-item") && "relative pl-6",
        )}
      >
        {children}
      </li>
    ),
    input: ({ checked, type }) =>
      type === "checkbox" ? (
        <span
          role="img"
          aria-label={checked ? t("taskDone") : t("taskTodo")}
          className={cx(
            "absolute top-[0.2em] left-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-sm border",
            checked ? "border-primary bg-primary text-primary-fg" : "border-control bg-raised",
          )}
        >
          {checked ? (
            <svg aria-hidden viewBox="0 0 12 12" className="size-3" fill="none">
              <path
                d="M2.5 6.2 5 8.5l4.5-5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
        </span>
      ) : null,
    blockquote: ({ children }) => (
      <blockquote className={cx(gap, "border-l-2 border-strong pl-3 text-secondary")}>
        {children}
      </blockquote>
    ),
    aside: (props) => {
      const kind = (props as { readonly "data-alert"?: AlertKind })["data-alert"] ?? "note"
      const alert = ALERTS[kind] ?? ALERTS.note
      const Icon = alert.icon
      return (
        <aside className={cx(gap, "rounded-r-lg border-l-2 py-2 pr-3 pl-3", alert.tone)}>
          <p className={cx("mb-1 flex items-center gap-1.5 font-medium", alert.title)}>
            <Icon aria-hidden className="size-4 shrink-0" />
            {t(alert.label)}
          </p>
          <div className="text-primary [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
            {props.children}
          </div>
        </aside>
      )
    },
    hr: () => <hr className="my-6 border-subtle" />,
    pre: ({ node }) => (
      <Pre code={node?.children[0] as HastLike | undefined} variant={variant} gap={gap} />
    ),
    code: ({ children }) => (
      <code className="rounded-sm bg-sunken px-1 py-px font-mono text-[0.85em]">{children}</code>
    ),
    // v0's table: a line around every cell, the head on a soft fill, as wide as its text (a doc's
    // across the column).
    table: ({ children }) => (
      <div className={cx(gap, "overflow-x-auto")}>
        <table className={cx("border-collapse text-left", variant === "docs" && "w-full")}>
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => <thead>{children}</thead>,
    th: ({ children, style }) => (
      <th
        style={style}
        className="border border-default bg-sunken/60 px-2.5 py-1.5 font-semibold text-primary"
      >
        {children}
      </th>
    ),
    td: ({ children, style }) => (
      <td style={style} className="border border-default px-2.5 py-1.5 align-top">
        {children}
      </td>
    ),
    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    del: ({ children }) => <del className="text-secondary">{children}</del>,
    span: (props) => (
      <ReferenceSpan index={(props as { readonly "data-reference"?: string })["data-reference"]}>
        {props.children}
      </ReferenceSpan>
    ),
  }
}

/**
 * Headings sit under the page's own `h1` and its sections' `h2`: a conversation's `#` is an `h3`,
 * a doc's an `h2`. Sizes follow the source level.
 */
const heading = (
  variant: "conversation" | "docs" | "compact",
  level: 1 | 2 | 3 | 4 | 5 | 6,
  id: string | undefined,
  children: ReactNode,
  t: Translate,
) => {
  const shifted = Math.min(6, level + (variant === "docs" ? 1 : 2))
  const Tag = `h${shifted}` as "h2" | "h3" | "h4" | "h5" | "h6"
  const look =
    level === 1
      ? variant === "docs"
        ? "mt-8 mb-3 text-display-sm"
        : "mt-6 mb-2 text-title font-medium"
      : level === 2
        ? variant === "docs"
          ? "mt-10 mb-3 text-[18px] leading-7 font-semibold"
          : "mt-5 mb-2 text-title font-medium"
        : level === 3
          ? variant === "docs"
            ? "mt-6 mb-2 text-title font-semibold"
            : "mt-5 mb-1.5 text-heading font-medium"
          : "mt-4 mb-1 text-heading font-medium text-secondary"
  // A doc's section names its address: a "#" on hover, a link to it (v0's docs).
  const anchor =
    variant === "docs" && id !== undefined && level <= 3 ? (
      <a
        href={`#${id}`}
        aria-label={t("sectionLink")}
        tabIndex={-1}
        className="ml-2 text-tertiary no-underline opacity-0 transition-opacity duration-fast group-hover/heading:opacity-100 hover:text-link"
      >
        #
      </a>
    ) : null
  return (
    <Tag id={id} className={cx(look, "group/heading scroll-mt-24")}>
      {children}
      {anchor}
    </Tag>
  )
}

interface HastLike {
  readonly type: string
  readonly value?: string
  readonly properties?: { readonly className?: unknown }
  readonly children?: ReadonlyArray<HastLike>
}

const hastText = (node: HastLike | undefined): string =>
  node === undefined ? "" : (node.value ?? (node.children ?? []).map(hastText).join(""))
