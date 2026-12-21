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
  readonly isDirty: boolean
  readonly lineCount: number
  lineAt(line: number): TextLine
  getText(): string
}

export interface TextEditor {
  readonly document: TextDocument
  readonly selection: Selection
  revealRange(range: Range, revealType?: number): void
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
  readonly Uri: { file(path: string): Uri }
  readonly Selection: new (
    anchorLine: number,
    anchorCharacter: number,
    activeLine: number,
    activeCharacter: number,
  ) => Selection
  readonly window: {
    readonly activeTextEditor: TextEditor | undefined
    readonly state: WindowState
    readonly terminals: ReadonlyArray<unknown>
    showTextDocument(
      document: TextDocument,
      options?: TextDocumentShowOptions,
    ): Thenable<TextEditor>
    setStatusBarMessage(text: string, hideAfterTimeout: number): Disposable
    readonly onDidChangeWindowState: Event<WindowState>
    readonly onDidChangeActiveTextEditor: Event<TextEditor | undefined>
  }
  readonly workspace: {
    readonly workspaceFolders: ReadonlyArray<WorkspaceFolder> | undefined
    readonly textDocuments: ReadonlyArray<TextDocument>
    openTextDocument(uri: Uri): Thenable<TextDocument>
    readonly onDidChangeWorkspaceFolders: Event<unknown>
    readonly onDidChangeTextDocument: Event<unknown>
    readonly onDidSaveTextDocument: Event<TextDocument>
  }
  readonly commands: {
    registerCommand(command: string, callback: (...args: Array<unknown>) => unknown): Disposable
    executeCommand(command: string, ...rest: Array<unknown>): Thenable<unknown>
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
