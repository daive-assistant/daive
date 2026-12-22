import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type TextareaHTMLAttributes,
  useMemo,
  useState,
} from "react"
import {
  type CodeLanguage,
  linesOf,
  type Token,
  type TokenKind,
  tokenize,
} from "../content/codeTokens.ts"
import { cx } from "../internal/cx.ts"

/**
 * Colors only: a change of weight or style could change the width of a character, and the text
 * under the textarea must stay exactly where the textarea draws its caret.
 */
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

/** The name a variable token refers to: `$iid`, `${iid:?}` → `iid`. */
const variableName = (text: string): string => /^\$\{?([A-Za-z_]\w*)/.exec(text)?.[1] ?? ""

/** A declared input stands out on a violet wash (v0's placeholders). */
const classesOf = (token: Token, inputs: ReadonlyArray<string>): string =>
  token.kind === "variable" && inputs.includes(variableName(token.text))
    ? "rounded-sm bg-tint-violet text-accent"
    : KIND_CLASSES[token.kind]

/** Two spaces, the indentation of shell scripts. */
const INDENT = "  "

/**
 * Types `text` in `field` over its selection, as if typed: the browser's undo history keeps it,
 * unlike a change of the value.
 */
export const insertAtCaret = (field: HTMLTextAreaElement | HTMLInputElement, text: string) => {
  field.focus()
  if (!document.execCommand("insertText", false, text)) {
    const end = field.value.length
    field.setRangeText(text, field.selectionStart ?? end, field.selectionEnd ?? end, "end")
    field.dispatchEvent(new Event("input", { bubbles: true }))
  }
}

/** Whether `text` is JSON; an empty field is not wrong yet. */
const parsesAsJson = (text: string): boolean => {
  if (text.trim() === "") return true
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** The index of the line the caret is on, from 0. */
const lineOfCaret = (textarea: HTMLTextAreaElement) =>
  textarea.value.slice(0, textarea.selectionStart).split("\n").length - 1

export interface CodeFieldProps
  extends Pick<
    TextareaHTMLAttributes<HTMLTextAreaElement>,
    "id" | "placeholder" | "aria-describedby" | "aria-label" | "aria-labelledby"
  > {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly language: CodeLanguage
  /** The inputs it declares: `$name` of one of them stands out. */
  readonly inputs?: ReadonlyArray<string> | undefined
  readonly textareaRef?: RefObject<HTMLTextAreaElement | null> | undefined
  readonly invalid?: boolean | undefined
  /** The height of an empty field, in lines (default 8). */
  readonly minLines?: number | undefined
  /** A line to mark as wrong, from 1 (where a document failed to decode). */
  readonly problemLine?: number | undefined
  /** The program's file name in a bar above the code, after v0's three dots (`script.sh`). */
  readonly filename?: ReactNode
  readonly className?: string | undefined
}

/**
 * A code field, v0's `CodeEditor`: a transparent textarea over the highlighted text, both in one
 * grid cell so that the field grows with its text; line numbers, the caret's line marked; Tab
 * indents (Shift+Tab takes it back, Esc leaves the field) and Enter keeps the indentation.
 */
export const CodeField = ({
  value,
  onChange,
  language,
  inputs = [],
  textareaRef,
  invalid = false,
  minLines = 8,
  problemLine,
  filename,
  className,
  ...attributes
}: CodeFieldProps) => {
  const lines = useMemo(() => linesOf(tokenize(language, value)), [language, value])
  // JSON is checked as it is typed: one that does not parse shows the field invalid.
  const broken = useMemo(() => language === "json" && !parsesAsJson(value), [language, value])
  const wrong = invalid || broken
  const [caretLine, setCaretLine] = useState<number | null>(null)
  const followCaret = (textarea: HTMLTextAreaElement) => setCaretLine(lineOfCaret(textarea))

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const textarea = event.currentTarget
    if (event.key === "Escape") {
      textarea.blur()
      return
    }
    if (event.key === "Tab" && !event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault()
      const start = textarea.value.lastIndexOf("\n", textarea.selectionStart - 1) + 1
      if (event.shiftKey) {
        const removable = /^ {1,2}|^\t/.exec(textarea.value.slice(start))?.[0].length ?? 0
        if (removable === 0) return
        const caret = textarea.selectionStart
        textarea.setSelectionRange(start, start + removable)
        insertAtCaret(textarea, "")
        const back = Math.max(start, caret - removable)
        textarea.setSelectionRange(back, back)
        return
      }
      insertAtCaret(textarea, INDENT)
      return
    }
    if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      const start = textarea.value.lastIndexOf("\n", textarea.selectionStart - 1) + 1
      const indent = /^[ \t]*/.exec(textarea.value.slice(start, textarea.selectionStart))?.[0]
      if (indent) {
        event.preventDefault()
        insertAtCaret(textarea, `\n${indent}`)
      }
    }
  }

  return (
    <div
      className={cx(
        "overflow-hidden rounded-xl border bg-field shadow-xs transition",
        wrong
          ? "border-danger-line focus-within:ring-4 focus-within:ring-danger/10"
          : "border-field-line focus-within:border-accent focus-within:ring-4 focus-within:ring-focus/15",
        className,
      )}
    >
      {filename === undefined ? null : (
        <div className="flex items-center gap-3 border-b border-subtle bg-sunken/60 px-3 py-1.5">
          <span aria-hidden className="flex gap-1">
            <span className="size-2 rounded-full bg-strong" />
            <span className="size-2 rounded-full bg-strong" />
            <span className="size-2 rounded-full bg-strong" />
          </span>
          <span className="font-mono text-mono-sm text-secondary">{filename}</span>
        </div>
      )}
      <div className="relative">
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-10 border-r border-subtle bg-sunken/50"
        />
        <div
          className="relative grid grid-cols-1 font-mono text-[13px] leading-6"
          style={{ minHeight: `${minLines * 1.5 + 1.25}rem` }}
        >
          <pre
            aria-hidden
            className="pointer-events-none col-start-1 row-start-1 m-0 py-2.5 pr-3.5 font-mono break-words whitespace-pre-wrap text-primary [overflow-wrap:anywhere]"
          >
            {lines.map((line, index) => (
              <div
                key={index}
                className={cx(
                  "relative pl-12",
                  problemLine === index + 1
                    ? "bg-danger-soft"
                    : caretLine === index && "bg-accent/5",
                )}
              >
                <span
                  className={cx(
                    "absolute left-0 w-8 text-right text-xs leading-6 tabular-nums select-none",
                    caretLine === index ? "text-accent" : "text-tertiary",
                  )}
                >
                  {index + 1}
                </span>
                {line.length === 0
                  ? " "
                  : line.map((token, at) => (
                      <span key={at} className={classesOf(token, inputs)}>
                        {token.text}
                      </span>
                    ))}
              </div>
            ))}
          </pre>
          <textarea
            {...attributes}
            ref={textareaRef}
            aria-invalid={wrong || undefined}
            value={value}
            onChange={(event) => {
              onChange(event.target.value)
              followCaret(event.target)
            }}
            onKeyDown={onKeyDown}
            onSelect={(event) => followCaret(event.currentTarget)}
            onFocus={(event) => followCaret(event.currentTarget)}
            onBlur={() => setCaretLine(null)}
            rows={1}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className="col-start-1 row-start-1 w-full min-w-0 resize-none overflow-hidden bg-transparent py-2.5 pr-3.5 pl-12 font-mono break-words whitespace-pre-wrap text-transparent caret-accent outline-none [overflow-wrap:anywhere] selection:bg-accent/25 placeholder:text-tertiary"
          />
        </div>
      </div>
    </div>
  )
}
