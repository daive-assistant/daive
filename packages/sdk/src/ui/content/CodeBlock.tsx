import { ChevronDown } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { CopyButton } from "../primitives/CopyButton.tsx"
import {
  fenceLanguage,
  fenceName,
  linesOf,
  type Token,
  type TokenKind,
  tokenize,
} from "./codeTokens.ts"

/** v0's code colors, by token. */
const KIND_CLASSES: Readonly<Record<TokenKind, string>> = {
  text: "",
  comment: "text-code-comment",
  string: "text-code-string",
  variable: "text-code-number",
  keyword: "text-code-keyword",
  command: "text-code-function",
  operator: "text-code-punctuation",
  flag: "text-code-type",
  number: "text-code-number",
}

/** Beyond it a block is shown plain: coloring a huge paste is not worth the wait (v0's). */
const HIGHLIGHT_LIMIT = 100_000

export interface CodeBlockProps {
  readonly code: string
  /**
   * Shown in the header (`ts`, `sh`), and colored: sh, TypeScript, Python and JSON at once, any
   * other language Monaco has a grammar for (Rust, Go, YAML, SQL…) once that grammar is loaded.
   */
  readonly language?: string | undefined
  /** Shown in the header instead of the language. */
  readonly filename?: string | undefined
  readonly lineNumbers?: boolean | undefined
  /** The number of the first line, with `lineNumbers` (a block taken from a file): 1 by default. */
  readonly firstLine?: number | undefined
  /** Folds after this many lines, with "Show all". */
  readonly maxLines?: number | undefined
  /** Wraps long lines instead of scrolling sideways. */
  readonly wrap?: boolean | undefined
  /** No header: the copy button floats on hover (code in a sentence's flow, a log line). */
  readonly bare?: boolean | undefined
  /** Beside the copy button: what else the page lets me do with this code (run it…). */
  readonly action?: ReactNode
  readonly className?: string | undefined
}

/**
 * Code as text, v0's: `sunken`, radius 8, mono 12.5 / 20, colored when its language is known; a
 * header with the copy button, or (`bare`) none and the button floating on hover.
 */
export const CodeBlock = ({
  code,
  language,
  filename,
  lineNumbers = false,
  firstLine = 1,
  maxLines,
  wrap = false,
  bare,
  action,
  className,
}: CodeBlockProps) => {
  const t = useT(ComponentsMessages)
  const [expanded, setExpanded] = useState(false)
  const text = code.endsWith("\n") ? code.slice(0, -1) : code
  const lines = text.split("\n")
  const folded = maxLines !== undefined && !expanded && lines.length > maxLines
  const shown = folded ? lines.slice(0, maxLines) : lines
  const caption = filename ?? language
  const headless = bare ?? caption === undefined
  const gutter = String(firstLine + lines.length - 1).length
  const known = fenceLanguage(language)
  const name = fenceName(language)
  const highlighted = name !== "" && text.length <= HIGHLIGHT_LIMIT
  // The colored lines, cut as the plain ones: line numbers and the fold keep working.
  const own = useMemo(
    () => (known === null || !highlighted ? null : linesOf(tokenize(known, text))),
    [known, highlighted, text],
  )
  // Any other language from Monaco's grammars, loaded with it on demand. While the text streams in,
  // the lines colored before stay colored; the others show plain until the new colors come.
  const [late, setLate] = useState<ReadonlyArray<ReadonlyArray<Token>> | null>(null)
  useEffect(() => {
    if (known !== null || !highlighted) return
    let live = true
    import("../code/monacoTokens.ts")
      .then((module) => module.monacoLines(name, text))
      .then(
        (lines) => {
          if (live) setLate(lines)
        },
        () => {},
      )
    return () => {
      live = false
    }
  }, [known, highlighted, name, text])
  const colored = own ?? (highlighted ? late : null)
  // A line the colors do not cover (yet) shows plain.
  const lineOf = (index: number, line: string): ReactNode => {
    const tokens = colored?.[index]
    return tokens === undefined || tokens.map((token) => token.text).join("") !== line
      ? line
      : tokens.map((token, at) =>
          token.kind === "text" ? (
            token.text
          ) : (
            <span key={at} className={KIND_CLASSES[token.kind]}>
              {token.text}
            </span>
          ),
        )
  }
  return (
    <figure
      className={cx(
        "group/code relative min-w-0 overflow-hidden rounded-lg bg-sunken",
        // v0's block has no line; a header needs one to sit on.
        !headless && "border border-subtle",
        className,
      )}
    >
      {headless ? (
        // Its own box: the button's frame is `relative`, which would put it in the flow.
        <div
          className={cx(
            "absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 rounded-md bg-sunken",
            "opacity-0 transition-opacity duration-fast group-hover/code:opacity-100 focus-within:opacity-100",
            "[@media(hover:none)]:opacity-100",
          )}
        >
          {action}
          <CopyButton value={code} />
        </div>
      ) : (
        <figcaption className="flex h-8 items-center justify-between gap-2 border-b border-subtle pr-1 pl-3">
          <span className="truncate font-mono text-mono-sm text-tertiary">{caption}</span>
          <span className="flex items-center gap-0.5">
            {action}
            <CopyButton value={code} />
          </span>
        </figcaption>
      )}
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a block that scrolls sideways must be reachable by keyboard.
        tabIndex={0}
        className={cx(
          "overflow-x-auto p-3 font-mono text-mono text-primary",
          wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre",
          focusRing,
          "focus-visible:-outline-offset-2",
        )}
      >
        <code className="block">
          {lineNumbers
            ? shown.map((line, index) => (
                <span key={index} className="block">
                  <span
                    aria-hidden
                    className="mr-4 inline-block text-right text-code-comment select-none tabular-nums"
                    style={{ width: `${gutter}ch` }}
                  >
                    {firstLine + index}
                  </span>
                  {lineOf(index, line)}
                  {"\n"}
                </span>
              ))
            : shown.map((line, index) => (
                <span key={index}>
                  {index === 0 ? null : "\n"}
                  {lineOf(index, line)}
                </span>
              ))}
        </code>
      </pre>
      {maxLines !== undefined && lines.length > maxLines ? (
        <div
          className={cx(
            "flex justify-center pt-1 pb-2",
            folded &&
              "relative -mt-10 bg-linear-to-b from-transparent via-sunken/90 to-sunken pt-8",
          )}
        >
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={!folded}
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
            {folded
              ? `${t("showAll")} · ${t("hiddenLines", { n: lines.length - (maxLines ?? 0) })}`
              : t("showLess")}
          </button>
        </div>
      ) : null}
    </figure>
  )
}
