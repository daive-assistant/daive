import { useEffect, useImperativeHandle, useRef } from "react"
import { cx } from "../internal/cx.ts"
import { applyDaiveTheme, configureTypeScript, monaco, uriOf } from "./monaco.ts"
import type { TsDiagnostic, TsEditorCommand, TsEditorProps } from "./TsEditor.tsx"
import { importEdit } from "./tsImports.ts"

const SEVERITY: Readonly<Record<number, TsDiagnostic["severity"]>> = {
  [monaco.MarkerSeverity.Error]: "error",
  [monaco.MarkerSeverity.Warning]: "warning",
  [monaco.MarkerSeverity.Info]: "info",
  [monaco.MarkerSeverity.Hint]: "info",
}

const KEYS: Readonly<Record<string, number>> = {
  enter: monaco.KeyCode.Enter,
  escape: monaco.KeyCode.Escape,
  period: monaco.KeyCode.Period,
  ".": monaco.KeyCode.Period,
  slash: monaco.KeyCode.Slash,
  "/": monaco.KeyCode.Slash,
}

/** `Mod+Shift+S` as Monaco's key binding; `null` for a key it does not know. */
const bindingOf = (keys: string): number | null => {
  let binding = 0
  for (const part of keys.split("+").map((one) => one.trim().toLowerCase())) {
    if (part === "mod") binding |= monaco.KeyMod.CtrlCmd
    else if (part === "shift") binding |= monaco.KeyMod.Shift
    else if (part === "alt") binding |= monaco.KeyMod.Alt
    else if (/^[a-z]$/.test(part)) binding |= monaco.KeyCode.KeyA + part.charCodeAt(0) - 97
    else if (/^[0-9]$/.test(part)) binding |= monaco.KeyCode.Digit0 + Number(part)
    else if (KEYS[part] !== undefined) binding |= KEYS[part]
    else return null
  }
  return binding
}

/** The editor's font from the theme's `--font-mono`. */
const monoFont = () =>
  getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() ||
  "ui-monospace, Menlo, monospace"

/**
 * The Monaco side of `TsEditor`, loaded on its first use. One model per file (`path`), kept in
 * step with `value` as an edit of its own (so "Take their version" can be undone).
 */
const MonacoTsEditor = (props: TsEditorProps) => {
  const { value, path, libraries = [], files = [], readOnly = false } = props
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const latest = useRef(props)
  latest.current = props
  // The value the model holds as the editor last told it: a `value` that differs comes from outside.
  const told = useRef(value)

  configureTypeScript(libraries, files, path)

  useEffect(() => {
    if (host.current === null) return
    applyDaiveTheme()
    const uri = uriOf(path)
    const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, "typescript", uri)
    if (model.getValue() !== value) model.setValue(value)
    told.current = value
    const created = monaco.editor.create(host.current, {
      model,
      ariaLabel: latest.current["aria-label"],
      readOnly,
      automaticLayout: true,
      fixedOverflowWidgets: true,
      fontFamily: monoFont(),
      fontSize: 12.5,
      lineHeight: 20,
      letterSpacing: 0,
      tabSize: 2,
      insertSpaces: true,
      detectIndentation: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 10, bottom: 10 },
      lineNumbersMinChars: 3,
      glyphMargin: false,
      folding: true,
      showFoldingControls: "mouseover",
      renderLineHighlight: "all",
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
      guides: { indentation: true, bracketPairs: false },
      bracketPairColorization: { enabled: false },
      cursorBlinking: "smooth",
      cursorSmoothCaretAnimation: "on",
      smoothScrolling: true,
      stickyScroll: { enabled: true, maxLineCount: 3 },
      suggest: { preview: true, showStatusBar: true, localityBonus: true },
      quickSuggestions: { other: true, comments: false, strings: true },
      parameterHints: { enabled: true },
      inlayHints: { enabled: "off" },
      fontLigatures: false,
      wordWrap: "off",
      contextmenu: true,
      "semanticHighlighting.enabled": true,
    })
    editor.current = created
    const changes = model.onDidChangeContent(() => {
      const next = model.getValue()
      told.current = next
      latest.current.onChange(next)
    })
    const tellMarkers = () => {
      const markers = monaco.editor.getModelMarkers({ resource: uri })
      latest.current.onDiagnostics?.(
        markers
          .filter((one) => one.severity !== monaco.MarkerSeverity.Hint)
          .map((one) => ({
            severity: SEVERITY[one.severity] ?? "info",
            message: one.message,
            line: one.startLineNumber,
            column: one.startColumn,
            code:
              one.code === undefined
                ? null
                : typeof one.code === "string"
                  ? one.code
                  : one.code.value,
          })),
      )
    }
    const markers = monaco.editor.onDidChangeMarkers((uris) => {
      if (uris.some((one) => one.toString() === uri.toString())) tellMarkers()
    })
    tellMarkers()
    return () => {
      markers.dispose()
      changes.dispose()
      created.dispose()
      model.dispose()
      editor.current = null
    }
    // The editor is made once per file; `value` and the options follow below.
  }, [path])

  // What the editor had told when this `value` came. The effect below can run late, after more
  // typing (a keystroke between this render and its effect): `value` is then an older value of the
  // editor's own, not one from outside, and replacing the model with it would lose that keystroke.
  const toldWhenRendered = told.current

  // A value from outside (another version taken, the file changed on disk): an edit of its own.
  useEffect(() => {
    const model = editor.current?.getModel()
    if (
      model === null ||
      model === undefined ||
      value === told.current ||
      value === toldWhenRendered
    ) {
      return
    }
    told.current = value
    if (model.getValue() === value) return
    editor.current?.pushUndoStop()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null)
    editor.current?.pushUndoStop()
  }, [value])

  useEffect(() => {
    editor.current?.updateOptions({ readOnly, ariaLabel: props["aria-label"] })
  }, [readOnly, props["aria-label"]])

  // The page's keys, answered from the editor too (its own `Mod+Enter` would add a line).
  const commandKeys = (props.commands ?? []).map((one) => one.keys).join("|")
  useEffect(() => {
    const current = editor.current
    if (current === null) return
    const disposables = (latest.current.commands ?? []).flatMap(
      (command: TsEditorCommand, index) => {
        const binding = bindingOf(command.keys)
        if (binding === null) return []
        return [
          current.addAction({
            id: `daive.command.${index}.${command.keys}`,
            label: command.keys,
            keybindings: [binding],
            run: () => latest.current.commands?.find((one) => one.keys === command.keys)?.run(),
          }),
        ]
      },
    )
    return () => {
      for (const one of disposables) one.dispose()
    }
  }, [commandKeys, path])

  useImperativeHandle(
    props.ref,
    () => ({
      insertSnippet: (snippet, importing) => {
        const current = editor.current
        const model = current?.getModel()
        if (current === null || current === undefined || model === null || model === undefined) {
          return
        }
        current.focus()
        if (importing !== undefined) {
          const edit = importEdit(model.getValue(), importing.name, importing.specifier)
          if (edit !== null) {
            const start = model.getPositionAt(edit.offset)
            const end = model.getPositionAt(edit.offset + edit.length)
            current.executeEdits("daive.import", [
              {
                range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
                text: edit.text,
              },
            ])
          }
        }
        const snippets = current.getContribution("snippetController2") as unknown as {
          readonly insert: (template: string) => void
        } | null
        snippets?.insert(snippet)
      },
      reveal: (line, column = 1) => {
        const current = editor.current
        if (current === null) return
        current.setPosition({ lineNumber: line, column })
        current.revealLineInCenterIfOutsideViewport(line)
        current.focus()
      },
      focus: () => editor.current?.focus(),
    }),
    [],
  )

  return <div ref={host} className={cx("min-h-0 min-w-0", props.className)} />
}

export default MonacoTsEditor
