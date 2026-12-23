/// <reference types="vite/client" />
import * as monaco from "monaco-editor/editor"
import "monaco-editor/features/register.all"
import "monaco-editor/languages/definitions/typescript/register"
import EditorWorker from "monaco-editor/editor/editor.worker?worker"
import * as ts from "monaco-editor/languages/features/typescript/register"
import TsWorker from "monaco-editor/languages/features/typescript/ts.worker?worker"
import type { TsFile, TsLibrary } from "./TsEditor.tsx"

/**
 * Monaco for Daive, set up once: its workers (the editor's and TypeScript's, bundled by Vite), a
 * theme made from the theme's tokens (read at run time from the page, so a token changed in
 * `theme.css` changes the editor too), and TypeScript as Node runs a script.
 */

declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment
  }
}

window.MonacoEnvironment = {
  getWorker: (_id: string, label: string) =>
    label === "typescript" || label === "javascript" ? new TsWorker() : new EditorWorker(),
}

export { monaco }

// ——— Theme ———

const THEME = "daive"

let canvas: CanvasRenderingContext2D | null = null

/** A color of CSS (`oklch(…)`, `#fff`, `rgb(…)`) as `#rrggbb[aa]`, which Monaco takes. */
const hexOf = (css: string, fallback: string): string => {
  if (canvas === null) {
    canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  }
  if (canvas === null || css.trim() === "") return fallback
  canvas.clearRect(0, 0, 1, 1)
  canvas.fillStyle = fallback
  canvas.fillStyle = css
  canvas.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 255] = canvas.getImageData(0, 0, 1, 1).data
  const hex = (n: number) => n.toString(16).padStart(2, "0")
  return `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? "" : hex(a)}`
}

/** A token of the theme (`--daive-code-keyword`) as the page computes it now. */
const tokenOf = (style: CSSStyleDeclaration, name: string, fallback: string) =>
  hexOf(style.getPropertyValue(`--daive-${name}`), fallback)

/** `color` at `alpha` (0–1), for a selection or a line drawn over the text. */
const withAlpha = (color: string, alpha: number) =>
  `${color.slice(0, 7)}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`

const isDark = () => document.documentElement.dataset.theme === "dark"

/** The editor's theme from the page's tokens, in the theme the page shows now. */
const defineDaiveTheme = () => {
  const style = getComputedStyle(document.documentElement)
  const dark = isDark()
  const token = (name: string, fallback: string) => tokenOf(style, name, fallback)
  const background = token("raised", dark ? "#18181b" : "#ffffff")
  const text = token("text-primary", dark ? "#fafafa" : "#18181b")
  const secondary = token("text-secondary", "#71717a")
  const tertiary = token("text-tertiary", "#a1a1aa")
  const accent = token("accent", "#7c3aed")
  const border = token("border", dark ? "#3f3f46" : "#e4e4e7")
  const subtle = token("border-subtle", dark ? "#27272a" : "#f4f4f5")
  const hover = token("hover", dark ? "#27272a" : "#f4f4f5")
  const overlay = token("overlay", background)
  const selected = token("selected", hover)
  const danger = token("danger-dot", "#ef4444")
  const warning = token("warning-dot", "#f59e0b")
  const info = token("info-dot", "#0ea5e9")
  const success = token("success-dot", "#22c55e")
  const code = (name: string) => token(`code-${name}`, text).slice(1, 7)
  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: text.slice(1, 7) },
      { token: "keyword", foreground: code("keyword") },
      { token: "string", foreground: code("string") },
      { token: "string.escape", foreground: code("number") },
      { token: "regexp", foreground: code("string") },
      { token: "number", foreground: code("number") },
      { token: "comment", foreground: code("comment"), fontStyle: "italic" },
      { token: "comment.doc", foreground: code("comment"), fontStyle: "italic" },
      { token: "type", foreground: code("type") },
      { token: "type.identifier", foreground: code("type") },
      { token: "identifier", foreground: text.slice(1, 7) },
      { token: "delimiter", foreground: code("punctuation") },
      { token: "delimiter.bracket", foreground: code("punctuation") },
      { token: "operator", foreground: code("punctuation") },
      { token: "annotation", foreground: code("function") },
    ],
    colors: {
      "editor.background": background,
      "editor.foreground": text,
      "editorLineNumber.foreground": withAlpha(tertiary, 0.8),
      "editorLineNumber.activeForeground": secondary,
      "editor.lineHighlightBackground": withAlpha(hover, 0.6),
      "editor.lineHighlightBorder": "#00000000",
      "editorCursor.foreground": accent,
      "editor.selectionBackground": withAlpha(accent, dark ? 0.35 : 0.2),
      "editor.inactiveSelectionBackground": withAlpha(accent, 0.12),
      "editor.selectionHighlightBackground": withAlpha(accent, 0.12),
      "editor.wordHighlightBackground": withAlpha(accent, 0.1),
      "editor.wordHighlightStrongBackground": withAlpha(accent, 0.16),
      "editor.findMatchBackground": withAlpha(warning, 0.45),
      "editor.findMatchHighlightBackground": withAlpha(warning, 0.22),
      "editorIndentGuide.background1": subtle,
      "editorIndentGuide.activeBackground1": border,
      "editorWhitespace.foreground": subtle,
      "editorBracketMatch.background": withAlpha(accent, 0.12),
      "editorBracketMatch.border": withAlpha(accent, 0.5),
      "editorError.foreground": danger,
      "editorWarning.foreground": warning,
      "editorInfo.foreground": info,
      "editorGutter.background": background,
      "editorWidget.background": overlay,
      "editorWidget.foreground": text,
      "editorWidget.border": border,
      "editorHoverWidget.background": overlay,
      "editorHoverWidget.border": border,
      "editorSuggestWidget.background": overlay,
      "editorSuggestWidget.border": border,
      "editorSuggestWidget.foreground": text,
      "editorSuggestWidget.selectedBackground": selected,
      "editorSuggestWidget.selectedForeground": text,
      "editorSuggestWidget.highlightForeground": accent,
      "editorSuggestWidget.focusHighlightForeground": accent,
      "list.hoverBackground": hover,
      focusBorder: withAlpha(accent, 0.6),
      "input.background": background,
      "input.border": border,
      "editorOverviewRuler.border": "#00000000",
      "editorOverviewRuler.errorForeground": danger,
      "editorOverviewRuler.warningForeground": warning,
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": withAlpha(tertiary, 0.25),
      "scrollbarSlider.hoverBackground": withAlpha(tertiary, 0.4),
      "scrollbarSlider.activeBackground": withAlpha(tertiary, 0.55),
      "editorGhostText.foreground": tertiary,
      "editorLink.activeForeground": accent,
      "textLink.foreground": accent,
      "textLink.activeForeground": accent,
      "textCodeBlock.background": withAlpha(hover, 0.8),
      "editorCodeLens.foreground": tertiary,
      "editorInlayHint.foreground": tertiary,
      "editorInlayHint.background": "#00000000",
      "editorStickyScroll.background": background,
      "editorStickyScrollHover.background": hover,
      "minimap.background": background,
      "peekView.border": accent,
      "debugConsole.infoForeground": success,
    },
  })
}

let themed = false

/** The theme defined and applied, and followed: the page's theme changes, the editor's with it. */
export const applyDaiveTheme = () => {
  if (themed) return
  themed = true
  defineDaiveTheme()
  monaco.editor.setTheme(THEME)
  new MutationObserver(() => {
    // The page's tokens change with its `data-theme`; their computed values once styles apply.
    requestAnimationFrame(() => {
      defineDaiveTheme()
      monaco.editor.setTheme(THEME)
    })
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
}

// ——— TypeScript ———

/** A file of the project as TypeScript names it: a `file://` URI of its absolute path. */
export const uriOf = (path: string) => monaco.Uri.file(path)

/**
 * The name TypeScript gives a file it did not get a model for. Under a `node_modules` it makes that
 * name itself from a specifier (`@scope/name`), where a URI would write `%40scope`.
 */
const nameOf = (path: string): string =>
  uriOf(path)
    .toString()
    .replace(/\/node_modules\/.*$/, (inside) => inside.replaceAll("%40", "@"))

/** TypeScript's `ModuleKind.Preserve`, `ModuleResolutionKind.Bundler`, `ModuleDetectionKind.Force`. */
const PRESERVE = 200
const BUNDLER = 100
const FORCE = 3
/** TypeScript's `JsxEmit.ReactJSX`: a `.tsx` file is checked against the `react/jsx-runtime` it is given. */
const REACT_JSX = 4

let compilerKey = ""
let given: ReadonlyArray<{ readonly content: string; readonly filePath: string }> | null = null

/**
 * TypeScript as Node runs a script (as the `tsconfig.json` Daive writes in its folder: erasable
 * syntax, `import type`, `.ts` extensions, strict), each module mapped to its file by its
 * specifier, and the declarations every file sees. Set again only when they change.
 */
export const configureTypeScript = (
  libraries: ReadonlyArray<TsLibrary>,
  files: ReadonlyArray<TsFile>,
  own: string,
) => {
  const defaults = ts.typescriptDefaults
  const paths = Object.fromEntries(
    libraries.map((one) => [one.specifier, [uriOf(one.path).toString()]]),
  )
  const options = {
    target: 99,
    lib: ["es2024"],
    module: PRESERVE,
    moduleResolution: BUNDLER,
    moduleDetection: FORCE,
    jsx: REACT_JSX,
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    erasableSyntaxOnly: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    allowNonTsExtensions: true,
    paths,
  }
  const nextCompiler = JSON.stringify(options)
  if (nextCompiler !== compilerKey) {
    compilerKey = nextCompiler
    defaults.setCompilerOptions(options as ts.CompilerOptions)
    defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false })
    defaults.setEagerModelSync(true)
  }
  const ownName = nameOf(own)
  const extra = [
    ...libraries.map((one) => ({ content: one.content, filePath: nameOf(one.path) })),
    ...files.map((one) => ({ content: one.content, filePath: nameOf(one.path) })),
  ].filter((one) => one.filePath !== ownName)
  // Compared one by one, at each keystroke: the declarations of a package can be megabytes long.
  const before = given
  const same =
    before !== null &&
    before.length === extra.length &&
    extra.every(
      (one, index) =>
        one.filePath === before[index]?.filePath && one.content === before[index]?.content,
    )
  if (!same) {
    given = extra
    defaults.setExtraLibs(extra)
  }
}
