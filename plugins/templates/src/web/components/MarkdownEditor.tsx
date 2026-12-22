import type { MyScript } from "@daive/plugin-scripts/shared"
import { useT } from "@daive/sdk/i18n/react"
import { CodeEditor, caretRect, EditorBar } from "@daive/sdk/ui"
import { useTypeWords } from "@daive/sdk/web"
import { type Ref, useImperativeHandle, useMemo, useRef } from "react"
import { TemplatesMessages } from "../../messages.ts"
import { markdownProblems, parseMarkdown, scopeOf } from "../../shared/markdown.ts"
import { MARKDOWN_FILE, type TemplateFile } from "../../shared/template.ts"
import { completionOf } from "../model/completion.ts"

/** What a page does with an editor of a file: `TsEditor`'s, or this one's. */
export interface EditorHandle {
  readonly reveal: (line: number, column?: number) => void
  readonly focus: () => void
}

/**
 * The text of a Markdown template: what does not read or names nothing is red, and typing `{{`
 * offers what can go there.
 */
export const MarkdownEditor = ({
  value,
  onChange,
  file,
  script,
  ref,
}: {
  readonly value: string
  readonly onChange: (value: string) => void
  /** `null`: `template.json` does not read, so what the text may read is unknown. */
  readonly file: TemplateFile | null
  readonly script: MyScript | null
  readonly ref?: Ref<EditorHandle> | undefined
}) => {
  const t = useT(TemplatesMessages)
  const typeWords = useTypeWords()
  const area = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const scope = useMemo(() => (file === null ? new Map() : scopeOf(file, script)), [file, script])
  const known = useMemo(() => {
    const template = parseMarkdown(value)
    const wrong = file === null ? template.problems : markdownProblems(template, scope)
    return template.tags.filter((tag) => !wrong.some((one) => one.tag === tag))
  }, [value, file, scope])

  useImperativeHandle(
    ref,
    () => ({
      focus: () => field.current?.focus(),
      reveal: (line, column = 1) => {
        const textarea = field.current
        const scroll = area.current
        if (textarea === null || scroll === null) return
        const before = textarea.value.split("\n").slice(0, line - 1)
        const at = before.reduce((sum, one) => sum + one.length + 1, 0) + column - 1
        textarea.focus({ preventScroll: true })
        textarea.setSelectionRange(at, at)
        const shown = scroll.getBoundingClientRect()
        const top = caretRect(textarea, at).top - shown.top
        if (top < 0 || top > shown.height - 40) scroll.scrollBy({ top: top - shown.height / 3 })
      },
    }),
    [],
  )

  return (
    <div ref={area} className="h-full overflow-y-auto p-3">
      <CodeEditor
        value={value}
        onChange={onChange}
        placeholders={known}
        textareaRef={field}
        minLines={16}
        header={<EditorBar file={MARKDOWN_FILE} hint={t("editor.markdownHint")} />}
        aria-label={t("editor.codeOf", { path: MARKDOWN_FILE })}
        completionLabel={t("editor.completions")}
        completion={(text, caret) =>
          completionOf(text, caret, scope, {
            inputs: t("complete.inputs"),
            data: t("complete.data"),
            item: (name) => t("complete.item", { name }),
            blocks: t("complete.blocks"),
            if: t("complete.if"),
            else: t("complete.else"),
            each: t("complete.each"),
            close: t("complete.close"),
            type: typeWords,
          })
        }
      />
    </div>
  )
}
