import { type ReactNode, type Ref, useMemo, useRef, useState } from "react"
import {
  linesOfTokens,
  type MarkdownToken,
  type MarkdownTokenKind,
  type PlaceholderSyntax,
  tokenizeMarkdown,
} from "../content/markdownTokens.ts"
import { cx } from "../internal/cx.ts"
import { useMergedRefs } from "../internal/useMergedRefs.ts"
import { CaretPopover } from "../overlay/CaretPopover.tsx"
import { insertAtCaret } from "./CodeField.tsx"
import { type ReferenceGroup, useReferenceList } from "./ReferenceList.tsx"

/**
 * Colors only: a change of weight or style could change the width of a character, and the text
 * under the textarea must stay exactly where the textarea draws its caret (v0's `KIND_CLASSES`).
 */
const KIND_CLASSES: Readonly<Record<MarkdownTokenKind, string>> = {
  text: "",
  heading: "text-code-function",
  code: "rounded-sm bg-sunken text-code-string",
  strong: "text-primary",
  skill: "text-tint-fuchsia-fg",
  marker: "text-accent",
  placeholder: "",
}

/** A declared placeholder in violet; an unknown one in red, wavy (v0's `placeholderClasses`). */
const classesOf = (token: MarkdownToken, known: ReadonlySet<string>) =>
  token.kind !== "placeholder"
    ? KIND_CLASSES[token.kind]
    : token.builtin === true || known.has(token.name ?? "")
      ? "rounded-sm bg-accent/15 text-accent"
      : "rounded-sm bg-danger-soft text-danger underline decoration-danger-dot decoration-wavy underline-offset-4"

const Lines = ({
  source,
  known,
  syntax,
}: {
  readonly source: string
  readonly known: ReadonlySet<string>
  readonly syntax: PlaceholderSyntax
}) => {
  const lines = useMemo(() => linesOfTokens(tokenizeMarkdown(source, syntax)), [source, syntax])
  return lines.map((line, index) => (
    <div key={index}>
      {line.length === 0
        ? " "
        : line.map((token, at) => (
            <span key={at} className={classesOf(token, known)}>
              {token.text}
            </span>
          ))}
    </div>
  ))
}

export interface EditorBarProps {
  /** The name of what is edited, in code: `consignes`, `instructions.md`. */
  readonly file: ReactNode
  /** What it takes, on the right: "Markdown · {{ enter }}". */
  readonly hint?: ReactNode
}

/** The bar above a code field, v0's: three grey dots, the file's name, a hint on the right. */
export const EditorBar = ({ file, hint }: EditorBarProps) => (
  <div className="flex items-center gap-3 border-b border-subtle bg-sunken/60 px-3.5 py-1.5">
    <span aria-hidden className="flex gap-1">
      <span className="size-1.5 rounded-full bg-strong" />
      <span className="size-1.5 rounded-full bg-strong" />
      <span className="size-1.5 rounded-full bg-strong" />
    </span>
    <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-secondary">{file}</span>
    {hint === undefined ? null : <span className="shrink-0 text-[11px] text-tertiary">{hint}</span>}
  </div>
)

/** What completes the word I am typing: the list offered, and what a pick writes. */
export interface Completion {
  /** Where the word starts: the list stands under it. */
  readonly from: number
  /** What filters the list. */
  readonly query: string
  readonly groups: ReadonlyArray<ReferenceGroup>
  /** The text a pick puts in place of the characters from `from` to `to`. */
  readonly insert: (path: string) => {
    readonly from: number
    readonly to: number
    readonly text: string
  }
}

export interface CodeEditorProps {
  readonly id?: string | undefined
  readonly value: string
  readonly onChange: (value: string) => void
  /** The placeholders it may use: the others show red and wavy. */
  readonly placeholders: ReadonlyArray<string>
  /** How the text writes them: Daive's `{{ name }}` (default), or a skill's `$name`. */
  readonly placeholderSyntax?: PlaceholderSyntax | undefined
  readonly textareaRef?: Ref<HTMLTextAreaElement> | undefined
  readonly placeholder?: string | undefined
  readonly invalid?: boolean | undefined
  readonly "aria-describedby"?: string | undefined
  readonly "aria-label"?: string | undefined
  /** The field is at least this many lines tall; it grows with its text. */
  readonly minLines?: number | undefined
  /** An `EditorBar` above the text. */
  readonly header?: ReactNode
  readonly onBlur?: (() => void) | undefined
  /** What to complete with the caret at `caret` of `text`; `null`: nothing. */
  readonly completion?: ((text: string, caret: number) => Completion | null) | undefined
  /** What the list of completions is, for screen readers. */
  readonly completionLabel?: string | undefined
  readonly className?: string | undefined
}

/**
 * A Markdown prompt field, highlighted as it is typed (v0's `CodeEditor`): a transparent textarea
 * over the highlighted text, both in one grid cell, so the field grows with its text. Declared
 * placeholders show violet, unknown ones red and wavy, headings, code and `/skill` in their colors.
 * With `completion`, a list under the word I type offers what goes there.
 */
export const CodeEditor = ({
  id,
  value,
  onChange,
  placeholders,
  placeholderSyntax = "braces",
  textareaRef,
  placeholder,
  invalid = false,
  minLines = 8,
  header,
  onBlur,
  completion,
  completionLabel,
  className,
  ...aria
}: CodeEditorProps) => {
  const known = useMemo(() => new Set(placeholders), [placeholders])
  const field = useRef<HTMLTextAreaElement>(null)
  const refs = useMergedRefs(field, textareaRef)
  const [completing, setCompleting] = useState<Completion | null>(null)
  // The word I left the list on: it opens again on another one only.
  const left = useRef<number | null>(null)
  const follow = (textarea: HTMLTextAreaElement) => {
    if (completion === undefined) return
    const next =
      textarea.selectionStart === textarea.selectionEnd
        ? completion(textarea.value, textarea.selectionStart)
        : null
    if (next === null) left.current = null
    setCompleting(next === null || next.from === left.current ? null : next)
  }
  const leave = () => {
    left.current = completing?.from ?? null
    setCompleting(null)
  }
  const choices = useReferenceList({
    groups: completing?.groups ?? [],
    query: completing?.query ?? null,
    onPick: (path) => {
      if (completing === null || field.current === null) return
      const { from, to, text } = completing.insert(path)
      setCompleting(null)
      field.current.setSelectionRange(from, to)
      insertAtCaret(field.current, text)
    },
    onLeave: leave,
  })
  return (
    <div
      data-invalid={invalid ? "" : undefined}
      className={cx(
        "overflow-hidden rounded-xl border bg-field transition-[border-color,box-shadow] duration-fast",
        invalid
          ? "border-danger-line focus-within:border-danger-dot focus-within:ring-4 focus-within:ring-danger-dot/15"
          : "border-field-line focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/15",
        className,
      )}
    >
      {header}
      <div
        className="relative grid grid-cols-1 font-mono text-[13px] leading-6"
        style={{ minHeight: `${minLines * 1.5 + 1.25}rem` }}
      >
        <pre
          aria-hidden
          className="pointer-events-none col-start-1 row-start-1 m-0 px-3.5 py-2.5 font-mono break-words whitespace-pre-wrap text-primary [overflow-wrap:anywhere]"
        >
          <Lines source={value} known={known} syntax={placeholderSyntax} />
        </pre>
        <textarea
          ref={refs}
          id={id}
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            follow(event.target)
          }}
          onSelect={(event) => follow(event.currentTarget)}
          onKeyDown={(event) => {
            if (completing !== null) choices.onKey(event)
          }}
          onBlur={() => {
            setCompleting(null)
            onBlur?.()
          }}
          {...(completing === null
            ? {}
            : { role: "combobox", "aria-expanded": true, ...choices.owns })}
          rows={1}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-invalid={invalid || undefined}
          aria-describedby={aria["aria-describedby"]}
          aria-label={aria["aria-label"]}
          className="col-start-1 row-start-1 w-full min-w-0 resize-none overflow-hidden bg-transparent px-3.5 py-2.5 font-mono break-words whitespace-pre-wrap text-transparent caret-accent outline-hidden [overflow-wrap:anywhere] selection:bg-focus/25 placeholder:text-tertiary"
        />
      </div>
      {completing === null ? null : (
        <CaretPopover
          open
          onClose={leave}
          field={field}
          position={completing.from}
          aria-label={completionLabel}
          className="w-96"
        >
          {choices.list}
        </CaretPopover>
      )}
    </div>
  )
}

export interface PromptBlockProps {
  readonly source: string
  readonly placeholders: ReadonlyArray<string>
  readonly placeholderSyntax?: PlaceholderSyntax | undefined
  readonly className?: string | undefined
}

/** A Markdown prompt, read only, highlighted as `CodeEditor` shows it. */
export const PromptBlock = ({
  source,
  placeholders,
  placeholderSyntax = "braces",
  className,
}: PromptBlockProps) => {
  const known = useMemo(() => new Set(placeholders), [placeholders])
  return (
    <pre
      className={cx(
        "m-0 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-primary [overflow-wrap:anywhere]",
        className,
      )}
    >
      <Lines source={source} known={known} syntax={placeholderSyntax} />
    </pre>
  )
}
