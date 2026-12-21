/**
 * The narrow part of VS Code's API the extension uses, as plain types: no file of the runtime
 * imports `vscode`. `extension.cjs` hands the real object to `activate`, the sandbox's extension
 * host a fake that follows these types; a test checks that `@types/vscode` is assignable to them.
 */

export interface Disposable {
  dispose(): unknown
}

export interface Uri {
  readonly scheme: string
  readonly fsPath: string
  readonly query: string
  toString(): string
}

export interface Position {
  readonly line: number
  readonly character: number
}

export interface Range {
  readonly start: Position
  readonly end: Position
}

export interface Selection extends Range {
  readonly anchor: Position
  readonly active: Position
  readonly isEmpty: boolean
}

export interface TextLine {
  readonly text: string
}

export interface TextDocument {
  readonly uri: Uri
  readonly version: number
  readonly isDirty: boolean
  readonly lineCount: number
  lineAt(line: number): TextLine
  getText(): string
}

/** A problem a language server found in a file (`languages.getDiagnostics`). */
export interface Diagnostic {
  readonly range: Range
  readonly message: string
  /** `DiagnosticSeverity`: `Error` is the gravest. */
  readonly severity: number
  readonly source?: string | undefined
}

/** The files whose problems changed. */
export interface DiagnosticChange {
  readonly uris: ReadonlyArray<Uri>
}

/** A theme's color, by its id: opaque. */
export type ThemeColor = object

/** How a kind of decoration looks: the part of VS Code's options the extension uses. */
export interface DecorationRenderOptions {
  readonly isWholeLine?: boolean
  readonly borderWidth?: string
  readonly borderStyle?: string
  readonly borderColor?: string | ThemeColor
  readonly overviewRulerColor?: string | ThemeColor
  readonly overviewRulerLane?: number
  readonly after?: {
    readonly color?: string | ThemeColor
    readonly margin?: string
    readonly fontStyle?: string
  }
}

/** A kind of decoration, made once (`createTextEditorDecorationType`). */
export interface TextEditorDecorationType {
  readonly key: string
  dispose(): void
}

/** Text VS Code shows as Markdown, or as code. */
export type MarkedString = string | { language: string; value: string }

/** Where one decoration goes, the text it shows after the line, and its hover. */
export interface DecorationOptions {
  readonly range: Range
  readonly renderOptions?: { readonly after?: { readonly contentText?: string } }
  readonly hoverMessage?: MarkdownString | MarkedString | Array<MarkdownString | MarkedString>
}

export interface TextEditor {
  readonly document: TextDocument
  readonly selection: Selection
  revealRange(range: Range, revealType?: number): void
  setDecorations(
    decorationType: TextEditorDecorationType,
    rangesOrOptions: ReadonlyArray<DecorationOptions> | ReadonlyArray<Range>,
  ): void
}

/** Text shown in a hover: ours as Markdown, Claude's words as text only. */
export interface MarkdownString {
  readonly value: string
  isTrusted?: boolean | { readonly enabledCommands: ReadonlyArray<string> }
  appendText(value: string): MarkdownString
  appendMarkdown(value: string): MarkdownString
  appendCodeblock(value: string, language?: string): MarkdownString
}

export interface TextDocumentContentProvider {
  provideTextDocumentContent(uri: Uri): string | undefined
}

export interface WindowState {
  readonly focused: boolean
}

export interface WorkspaceFolder {
  readonly uri: Uri
}

export interface TextDocumentShowOptions {
  readonly preserveFocus?: boolean
  readonly preview?: boolean
  readonly selection?: Range
}

/** What a click on a status bar item runs. */
export interface Command {
  readonly command: string
  readonly title: string
  readonly arguments?: Array<unknown>
}

/** A button of the status bar. */
export interface StatusBarItem {
  text: string
  command: string | Command | undefined
  show(): void
  hide(): void
  dispose(): void
}

/** How a change of the selection came: `1` the keyboard, `2` the mouse, `3` a command. */
export interface SelectionChange {
  readonly textEditor: TextEditor
  readonly kind?: number | undefined
}

/** Something to wait for, as VS Code's `Thenable`. */
export interface Thenable<T> extends PromiseLike<T> {}

/** An event of VS Code: listen, and dispose to stop. */
export type Event<T> = (listener: (event: T) => unknown) => Disposable

export interface Extension {
  readonly isActive: boolean
  readonly exports: unknown
  activate(): Thenable<unknown>
}

export interface VsCodeApi {
  readonly version: string
  readonly env: { readonly appName: string }
  readonly Uri: { file(path: string): Uri; parse(value: string): Uri }
  readonly Range: new (
    startLine: number,
    startCharacter: number,
    endLine: number,
    endCharacter: number,
  ) => Range
  readonly ThemeColor: new (id: string) => ThemeColor
  readonly StatusBarAlignment: { readonly Left: number; readonly Right: number }
  readonly MarkdownString: new (value?: string) => MarkdownString
  readonly DiagnosticSeverity: { readonly Error: number }
  readonly Selection: new (
    anchorLine: number,
    anchorCharacter: number,
    activeLine: number,
    activeCharacter: number,
  ) => Selection
  readonly window: {
    readonly activeTextEditor: TextEditor | undefined
    readonly visibleTextEditors: ReadonlyArray<TextEditor>
    readonly state: WindowState
    readonly terminals: ReadonlyArray<unknown>
    showTextDocument(
      document: TextDocument,
      options?: TextDocumentShowOptions,
    ): Thenable<TextEditor>
    setStatusBarMessage(text: string, hideAfterTimeout: number): Disposable
    createStatusBarItem(alignment?: number, priority?: number): StatusBarItem
    createTextEditorDecorationType(options: DecorationRenderOptions): TextEditorDecorationType
    readonly onDidChangeVisibleTextEditors: Event<ReadonlyArray<TextEditor>>
    readonly onDidChangeTextEditorSelection: Event<SelectionChange>
    readonly onDidChangeWindowState: Event<WindowState>
    readonly onDidChangeActiveTextEditor: Event<TextEditor | undefined>
  }
  readonly workspace: {
    readonly workspaceFolders: ReadonlyArray<WorkspaceFolder> | undefined
    readonly textDocuments: ReadonlyArray<TextDocument>
    openTextDocument(uri: Uri): Thenable<TextDocument>
    readonly onDidChangeWorkspaceFolders: Event<unknown>
    readonly onDidChangeTextDocument: Event<{ readonly document: TextDocument }>
    registerTextDocumentContentProvider(
      scheme: string,
      provider: TextDocumentContentProvider,
    ): Disposable
    readonly onDidSaveTextDocument: Event<TextDocument>
  }
  readonly commands: {
    registerCommand(command: string, callback: (...args: Array<unknown>) => unknown): Disposable
    executeCommand(command: string, ...rest: Array<unknown>): Thenable<unknown>
  }
  readonly languages: {
    getDiagnostics(resource: Uri): ReadonlyArray<Diagnostic>
    readonly onDidChangeDiagnostics: Event<DiagnosticChange>
  }
  readonly extensions: {
    getExtension(extensionId: string): Extension | undefined
  }
  readonly debug: {
    readonly activeDebugSession: unknown
  }
}

/** What `activate` is given with the API: where the extension leaves what it disposes of. */
export interface ExtensionContext {
  readonly subscriptions: Array<Disposable>
}
