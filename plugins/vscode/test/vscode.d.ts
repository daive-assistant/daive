/// <reference types="vscode" />

/**
 * VS Code's API as `@types/vscode` declares it, named in the global scope for one test
 * (`companion.test.ts`), which checks that it is assignable to the narrow shape the runtime uses
 * (`src/runtime/api.ts`). The one place `@types/vscode` is read; no source imports `vscode`.
 */
declare module "vscode" {
  global {
    /** The module `vscode`, as an extension's `require("vscode")` gives it. */
    type DaiveVsCodeOfTypes = {
      readonly version: typeof version
      readonly env: typeof env
      readonly Uri: typeof Uri
      readonly Selection: typeof Selection
      readonly Range: typeof Range
      readonly ThemeColor: typeof ThemeColor
      readonly StatusBarAlignment: typeof StatusBarAlignment
      readonly MarkdownString: typeof MarkdownString
      readonly DiagnosticSeverity: typeof DiagnosticSeverity
      readonly window: typeof window
      readonly workspace: typeof workspace
      readonly commands: typeof commands
      readonly languages: typeof languages
      readonly extensions: typeof extensions
      readonly debug: typeof debug
    }
    /** What VS Code hands `activate`. */
    type DaiveExtensionContextOfTypes = ExtensionContext
  }
}
