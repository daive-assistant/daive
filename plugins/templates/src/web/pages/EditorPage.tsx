import { pageField, Refused, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Breadcrumb,
  Button,
  ConfirmDialog,
  downloadText,
  ErrorState,
  IconButton,
  Menu,
  Page,
  PageNotFound,
  Skeleton,
  SplitPane,
  TsEditor,
  type TsEditorCommand,
  type TsFile,
  TwoStepButton,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  ClaudeWriting,
  causeTextOf,
  DraftStatus,
  failureTextOf,
  hrefOf,
  namedSchemasAtom,
  navigate,
  type PageProps,
  SessionDock,
  useAutosave,
  useHost,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Copy,
  Download,
  Ellipsis,
  FileQuestion,
  Hammer,
  History,
  PanelRight,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import { documentOf, exportFileOf } from "../../shared/frame.ts"
import { dataIssues, readTemplateFile } from "../../shared/issues.ts"
import { JSX_TYPES, LIBRARY_MODULE, LIBRARY_TYPES, REACT_TYPES } from "../../shared/library.ts"
import { importedPackages, type PackageTypes } from "../../shared/packages.ts"
import type { Source, Subject } from "../../shared/rpcs.ts"
import { MARKDOWN_FILE, TEMPLATE_FILE, VIEW_FILE } from "../../shared/template.ts"
import { useAuthorDock, useAuthorWriting } from "../components/Author.tsx"
import { AddFileDialog, KeepSampleDialog, SaveDialog } from "../components/dialogs.tsx"
import { type EditorHandle, MarkdownEditor } from "../components/MarkdownEditor.tsx"
import { useNewTemplate } from "../components/NewTemplate.tsx"
import { Preview, usePreview } from "../components/Preview.tsx"
import { type Fix, fixOfIssue, fixOfProblem, Problems } from "../components/Problems.tsx"
import { SettingsPane } from "../components/SettingsPane.tsx"
import { StateBadge } from "../components/StateBadge.tsx"
import {
  compileAtom,
  dataScriptsAtom,
  discardDraftAtom,
  PLUGIN_ID,
  packageTypesAtom,
  saveDraftAtom,
  sourceAtom,
  subjectKey,
  templatesAtom,
  writeFileAtom,
} from "../data/atoms.ts"
import { describedText, offeredName, typedText } from "../model/description.ts"
import { conflictsOf, NO_FILES, pathsOf, pendingOf, reduceFiles, textOf } from "../model/files.ts"
import { listRoute, templateRoute } from "../routes.ts"

/** The tab of `template.json` as a form, beside those of the files. */
const SETTINGS = "*"

/** Below this width of the editor, px, the preview covers the code, open or folded. */
const NARROW = 760

/** Where the editor says a template's files are: no real folder of this machine. */
const placeOf = (subject: Subject): string =>
  `/daive/templates/${"draft" in subject ? subject.draft : subject.template}`

const LIBRARIES = [
  { specifier: LIBRARY_MODULE, path: "/daive/library/templates.d.ts", content: LIBRARY_TYPES },
  { specifier: "react", path: "/daive/library/react.d.ts", content: REACT_TYPES },
  { specifier: "react/jsx-runtime", path: "/daive/library/jsx-runtime.d.ts", content: JSX_TYPES },
]

/** The code TypeScript reads and checks. */
const isCode = (one: { readonly path: string }) => /\.tsx?$/.test(one.path)

/**
 * The declarations of the packages a view imports, as files TypeScript finds from any template: in
 * a `node_modules` above them. One without declarations is there all the same, of any type.
 */
const filesOfPackages = (packages: ReadonlyArray<PackageTypes>): ReadonlyArray<TsFile> =>
  packages.flatMap(({ name, files }) =>
    files.length === 0
      ? [
          {
            path: `/daive/untyped/${name}.d.ts`,
            content: `declare module "${name}"\ndeclare module "${name}/*"\n`,
          },
        ]
      : files.map((one) => ({ path: `/daive/node_modules/${one.path}`, content: one.content })),
  )

/** The declarations of the packages `texts` import: those of before while others are read. */
const usePackageFiles = (
  texts: ReadonlyArray<{ readonly path: string; readonly content: string }>,
): ReadonlyArray<TsFile> => {
  const names = importedPackages(texts.filter(isCode).map((one) => one.content)).join(" ")
  const read = useAtomValue(packageTypesAtom(names))
  const last = useRef<ReadonlyArray<PackageTypes>>([])
  if (AsyncResult.isSuccess(read)) last.current = read.value
  const packages = last.current
  return useMemo(() => filesOfPackages(packages), [packages])
}

const FileTab = ({
  active,
  dirty = false,
  onSelect,
  children,
}: {
  readonly active: boolean
  readonly dirty?: boolean
  readonly onSelect: () => void
  readonly children: string
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onSelect}
    className={`flex h-full shrink-0 items-center gap-1.5 border-b-2 px-2.5 font-mono text-mono-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
      active
        ? "border-accent text-primary"
        : "border-transparent text-secondary hover:bg-hover hover:text-primary"
    }`}
  >
    {children}
    {dirty ? <span aria-hidden className="size-1.5 rounded-full bg-accent" /> : null}
  </button>
)

/**
 * The editor of a template or of a draft: its files, written as I type; its settings as a form; the
 * live preview beside; what is wrong at its line; and Claude docked, who writes the same folder.
 */
const Editor = ({
  subject,
  source,
  claude,
  onLeave,
}: {
  readonly subject: Subject
  readonly source: Source
  readonly claude: boolean
  /** I am about to make what it shows go. */
  readonly onLeave: (leaving: boolean) => void
}) => {
  const t = useT(TemplatesMessages)
  const host = useHost()
  const key = subjectKey(subject)
  const draft = "draft" in subject ? subject.draft : null
  const name = "template" in subject ? subject.template : null

  const [files, dispatch] = useReducer(reduceFiles, source.files, (read) =>
    reduceFiles(NO_FILES, { _tag: "Disk", files: read }),
  )
  const held = useRef(files)
  held.current = files
  useEffect(() => dispatch({ _tag: "Disk", files: source.files }), [source.files])
  const paths = pathsOf(files)
  const conflicts = conflictsOf(files)

  // What I type is written a moment after: Claude reads it, the preview compiles it.
  const write = useAtomSet(writeFileAtom, { mode: "promiseExit" })
  const [unwritten, setUnwritten] = useState<Text | null>(null)
  const why = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: JSON.stringify(files.edits),
    dirty: pendingOf(files).length > 0,
    save: async () => {
      why.current = null
      for (const { path, content, base } of pendingOf(held.current)) {
        const exit = await write({ payload: { subject, path, content, base } })
        if (Exit.isSuccess(exit)) dispatch({ _tag: "Wrote", path, content })
        else why.current = failureTextOf(exit)
      }
      setUnwritten(why.current)
      return why.current === null
    },
  })
  const { flush } = autosave
  /** What I typed is on the disk: `null`, or why it is not. */
  const settled = useCallback(async (): Promise<Text | null> => {
    await flush()
    return why.current
  }, [flush])

  const schemas = useAtomValue(namedSchemasAtom)
  const file = useMemo(
    () => readTemplateFile(textOf(files, TEMPLATE_FILE) ?? null, schemas).file,
    [files, schemas],
  )
  const title = file?.label.trim() || (name ?? t("editor.newTitle"))
  useDocumentTitle(title)
  const templates = useAtomValue(templatesAtom)
  const known = AsyncResult.isSuccess(templates) ? templates.value : []
  const info = known.find((one) => one.name === name) ?? null
  const scriptsRead = useAtomValue(dataScriptsAtom)
  const scripts = AsyncResult.isSuccess(scriptsRead) ? scriptsRead.value : []
  const script = scripts.find((one) => one.name === file?.data?.script) ?? null
  const writing = useAuthorWriting(subject)
  const texts = useMemo(
    () => pathsOf(files).map((path) => ({ path, content: textOf(files, path) ?? "" })),
    [files],
  )
  const packageFiles = usePackageFiles(texts)
  const preview = usePreview(key, source.digest, file, texts)

  const markdown = preview.text !== null
  const main = markdown ? MARKDOWN_FILE : VIEW_FILE

  const [tab, setTab] = useState<string>(VIEW_FILE)
  const path = tab === SETTINGS || paths.includes(tab) ? tab : (paths[0] ?? SETTINGS)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical(draft === null ? "template" : "draft"),
      ...(name === null ? {} : { template: pageField.reference(name) }),
      ...(draft === null ? {} : { draft: pageField.technical(draft) }),
      file: pageField.technical(path === SETTINGS ? "settings" : path),
    },
  })

  // What is wrong, each at its place; a click shows it.
  const fixes: ReadonlyArray<Fix> = [
    ...source.issues.map(fixOfIssue),
    ...(file === null || !AsyncResult.isSuccess(scriptsRead)
      ? []
      : dataIssues(file, scripts, preview.text).map(fixOfIssue)),
    ...preview.problems.map((one) => fixOfProblem(one, main)),
  ]
  const editor = useRef<EditorHandle | null>(null)
  const holdEditor = useCallback((handle: EditorHandle | null) => {
    editor.current = handle
  }, [])
  const [going, setGoing] = useState<Fix | null>(null)
  useEffect(() => {
    if (going === null || going.path !== path) return
    // The file's own text comes with the next paint.
    const timer = setTimeout(() => {
      if (going.line === null) editor.current?.focus()
      else editor.current?.reveal(going.line, going.column ?? 1)
      setGoing(null)
    }, 60)
    return () => clearTimeout(timer)
  }, [going, path])
  const go = (fix: Fix) => {
    setTab(paths.includes(fix.path) ? fix.path : path)
    setGoing(fix)
  }

  const fail = (heading: Text, body: Text | null) =>
    host.toast({ tone: "danger", title: heading, ...(body === null ? {} : { body }) })
  const type = (at: string, content: string) => dispatch({ _tag: "Typed", path: at, content })
  /** Writes a file at once (a new one, a sample), over what is there. */
  const put = async (at: string, content: string | null): Promise<Text | null> => {
    const exit = await write({ payload: { subject, path: at, content, base: null } })
    if (Exit.isFailure(exit)) return failureTextOf(exit)
    dispatch({ _tag: "Wrote", path: at, content })
    return null
  }

  // "Save the template" for a draft, "Compile" for a view of mine; a text of mine is saved as I type.
  const compile = useAtomSet(compileAtom, { mode: "promiseExit" })
  const saveDraft = useAtomSet(saveDraftAtom, { mode: "promiseExit" })
  const discard = useAtomSet(discardDraftAtom, { mode: "promiseExit" })
  const duplicate = useNewTemplate()
  const [dialog, setDialog] = useState<"save" | "add" | "keep" | "discard" | null>(null)
  const [compiling, setCompiling] = useState(false)
  const act = async () => {
    if (name === null) {
      setDialog("save")
      return
    }
    if (markdown) return void (await settled())
    setCompiling(true)
    const refusal = await settled()
    const exit = refusal === null ? await compile({ payload: { name } }) : null
    setCompiling(false)
    if (exit === null) return
    if (Exit.isFailure(exit)) fail(TemplatesMessages.text("preview.failed"), failureTextOf(exit))
    else if (exit.value._tag === "Failed") {
      fail(TemplatesMessages.text("editor.compileFailed"), null)
    } else {
      host.toast({
        tone: "success",
        title: TemplatesMessages.text("editor.compiledToast", { name: title }),
      })
    }
  }
  const actRef = useRef(act)
  actRef.current = act
  const commands: ReadonlyArray<TsEditorCommand> = useMemo(
    () => [{ keys: "Mod+S", run: () => void actRef.current() }],
    [],
  )
  useShortcut(
    {
      id: `${PLUGIN_ID}.editor.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: TemplatesMessages.text("page.title"),
      label: TemplatesMessages.text("editor.saveShortcut"),
      run: () => void actRef.current(),
    },
    [],
  )
  const saveAs = async (as: string): Promise<Text | null> => {
    const refusal = await settled()
    if (refusal !== null || draft === null) return refusal
    onLeave(true)
    const exit = await saveDraft({ payload: { id: draft, name: as } })
    if (Exit.isFailure(exit)) {
      onLeave(false)
      return failureTextOf(exit)
    }
    host.toast({
      tone: "success",
      title: TemplatesMessages.text("save.saved", { name: title }),
    })
    navigate(templateRoute(exit.value.name), { replace: true })
    return null
  }

  const exportHtml = () => {
    if (preview.code === null) return
    const { inputs, data } = preview.shown
    downloadText(
      exportFileOf(name ?? offeredName(title, new Set()), new Date()),
      "text/html",
      documentOf({ code: preview.code, title, boot: { inputs, data } }),
    )
  }

  const dock = useAuthorDock(subject, claude, markdown, settled)
  const [previewOpen, setPreviewOpen] = useState(() => window.innerWidth >= 1000)
  const place = placeOf(subject)
  const editable = tab !== SETTINGS && path !== SETTINGS
  const conflict = conflicts.find((one) => one === path) ?? conflicts[0]

  const code = (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="flex h-10 shrink-0 items-stretch border-b border-subtle bg-surface">
        <div
          role="tablist"
          aria-label={t("editor.files")}
          className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={path === SETTINGS}
            onClick={() => setTab(SETTINGS)}
            className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 text-small focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
              path === SETTINGS
                ? "border-accent text-primary"
                : "border-transparent text-secondary hover:bg-hover hover:text-primary"
            }`}
          >
            <SlidersHorizontal aria-hidden className="size-3.5" />
            {t("editor.settings")}
          </button>
          {paths.map((one) => (
            <FileTab
              key={one}
              active={one === path}
              dirty={files.edits[one] !== undefined}
              onSelect={() => setTab(one)}
            >
              {one}
            </FileTab>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 border-l border-subtle px-1.5">
          <IconButton
            icon={Plus}
            size="sm"
            label={t("editor.addFile")}
            onClick={() => setDialog("add")}
          />
          {editable && path !== main && path !== TEMPLATE_FILE ? (
            <TwoStepButton
              key={path}
              label={t("editor.deleteFile", { path })}
              confirmLabel={t("editor.deleteFileConfirm")}
              icon={Trash2}
              iconOnly
              onConfirm={async () => {
                const refusal = await put(path, null)
                if (refusal === null) setTab(main)
                else setUnwritten(refusal)
              }}
            />
          ) : null}
        </div>
      </div>
      {unwritten === null ? null : (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          variant="page"
          actions={
            <Button variant="secondary" size="sm" onClick={() => void flush()}>
              {t("editor.retry")}
            </Button>
          }
        >
          <TextView text={unwritten} />
        </Banner>
      )}
      {conflict === undefined ? null : (
        <Banner
          tone="waiting"
          icon={History}
          variant="page"
          actions={
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => dispatch({ _tag: "TakeTheirs", path: conflict })}
              >
                {t("editor.takeTheirs")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => dispatch({ _tag: "KeepMine", path: conflict })}
              >
                {t("editor.keepMine")}
              </Button>
            </>
          }
        >
          {t("editor.conflict", { path: conflict })}
        </Banner>
      )}
      <div className="min-h-0 flex-1">
        {editable && path === MARKDOWN_FILE ? (
          <MarkdownEditor
            ref={holdEditor}
            value={textOf(files, path) ?? ""}
            onChange={(content) => type(path, content)}
            file={file}
            script={script}
          />
        ) : editable ? (
          <TsEditor
            ref={holdEditor}
            className="h-full"
            value={textOf(files, path) ?? ""}
            onChange={(content) => type(path, content)}
            path={`${place}/${path}`}
            libraries={LIBRARIES}
            files={[
              ...packageFiles,
              ...texts
                .filter(isCode)
                .map((one) => ({ path: `${place}/${one.path}`, content: one.content })),
            ]}
            commands={commands}
            aria-label={t("editor.codeOf", { path })}
          />
        ) : (
          <SettingsPane
            file={file}
            scripts={scripts}
            onChange={(change) => {
              const next = describedText(textOf(files, TEMPLATE_FILE) ?? "", change)
              if (next !== null) type(TEMPLATE_FILE, next)
            }}
            onType={(side, index, checked) => {
              const next = typedText(textOf(files, TEMPLATE_FILE) ?? "", side, index, checked)
              if (next !== null) type(TEMPLATE_FILE, next)
            }}
            onOpenFile={() => setTab(TEMPLATE_FILE)}
          />
        )}
      </div>
      <Problems fixes={fixes} onGo={go} />
    </div>
  )

  return (
    <Page width="fill">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 page-corner-4 border-b border-subtle bg-surface py-2 pl-4">
          <Breadcrumb steps={[{ label: t("page.title"), href: hrefOf(listRoute()) }]} />
          <span aria-hidden className="text-disabled">
            /
          </span>
          <h1 className="min-w-0 truncate text-title font-semibold text-primary">{title}</h1>
          {draft !== null ? <DraftStatus state={autosave.state} /> : null}
          {info === null ? null : <StateBadge state={info.state} />}
          {writing ? <ClaudeWriting /> : null}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            {/* Here, not over the code: narrow, the preview covers the code. */}
            <Button
              variant="ghost"
              size="sm"
              icon={PanelRight}
              onClick={() => setPreviewOpen((open) => !open)}
            >
              {t(previewOpen ? "editor.hidePreview" : "editor.showPreview")}
            </Button>
            {markdown ? null : (
              <Button
                variant="ghost"
                size="sm"
                icon={Download}
                title={t("editor.exportHelp")}
                disabledReason={preview.code === null ? t("editor.exportNothing") : undefined}
                onClick={exportHtml}
              >
                {t("editor.export")}
              </Button>
            )}
            {markdown && draft === null ? null : (
              <Button
                variant="primary"
                size="sm"
                icon={draft === null ? Hammer : Save}
                shortcut="Mod+S"
                pending={compiling}
                onClick={() => void act()}
              >
                {draft === null ? t("editor.compile") : t("editor.save")}
              </Button>
            )}
            <Menu
              aria-label={t("editor.more")}
              align="end"
              trigger={<IconButton icon={Ellipsis} size="sm" label={t("editor.more")} />}
              items={
                draft === null
                  ? [
                      {
                        key: "duplicate",
                        label: t("card.duplicate"),
                        icon: Copy,
                        onSelect: () => void duplicate({ from: name ?? "" }),
                      },
                    ]
                  : [
                      {
                        key: "discard",
                        label: t("editor.discard"),
                        icon: Trash2,
                        tone: "danger",
                        onSelect: () => setDialog("discard"),
                      },
                    ]
              }
            />
          </div>
        </header>
        <SessionDock {...dock} className="min-h-0 flex-1">
          <SplitPane
            id="templates.editor"
            className="h-full"
            cover={NARROW}
            panes={[
              {
                id: "code",
                min: 320,
                default: "fill",
                label: t(markdown ? "editor.text" : "editor.code"),
                children: code,
              },
              ...(previewOpen
                ? [
                    {
                      id: "preview",
                      min: 320,
                      default: 560,
                      label: t("editor.preview"),
                      children: (
                        <Preview
                          preview={preview}
                          title={title}
                          file={file}
                          script={script}
                          onKeep={() => setDialog("keep")}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </SessionDock>
      </div>
      {dialog === "save" ? (
        <SaveDialog
          icon={Save}
          offered={offeredName(file?.label ?? "", new Set(known.map((one) => one.name)))}
          taken={new Set(known.map((one) => one.name))}
          onDo={saveAs}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "add" ? (
        <AddFileDialog
          icon={Plus}
          taken={paths}
          markdown={markdown}
          onDo={async (at) => {
            const refusal = await put(at, at.endsWith(".json") ? "{}\n" : "")
            if (refusal === null) setTab(at)
            return refusal
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "keep" ? (
        <KeepSampleDialog
          icon={Save}
          offered={preview.samples.includes(preview.source) ? preview.source : "example"}
          taken={preview.samples}
          onDo={async (sample) => {
            const { inputs, data } = preview.shown
            const refusal = await put(
              `fixtures/${sample}.json`,
              `${JSON.stringify({ inputs, data }, null, 2)}\n`,
            )
            if (refusal === null) preview.pick(sample)
            return refusal
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === "discard"}
        onOpenChange={(open) => setDialog(open ? "discard" : null)}
        tone="danger"
        title={t("editor.discardTitle")}
        body={t("editor.discardBody")}
        confirmLabel={t("editor.discard")}
        describeError={(cause) =>
          Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : t("draft.discardFailed")
        }
        onConfirm={async () => {
          if (draft === null) return
          onLeave(true)
          const exit = await discard({ payload: { id: draft } })
          if (Exit.isFailure(exit)) {
            onLeave(false)
            throw exit.cause
          }
          navigate(listRoute(), { replace: true })
        }}
      />
    </Page>
  )
}

const Loading = () => {
  const t = useT(TemplatesMessages)
  useDocumentTitle(t("editor.loading"))
  return (
    <Page width="fill">
      <div aria-busy className="flex min-h-0 flex-1 flex-col gap-4 p-4">
        <span role="status" className="sr-only">
          {t("editor.loading")}
        </span>
        <Skeleton className="h-8 w-72" />
        <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-full w-full" />
          <Skeleton className="h-full w-full" />
        </div>
      </div>
    </Page>
  )
}

const Missing = ({ draft }: { readonly draft: boolean }) => {
  const t = useT(TemplatesMessages)
  return (
    <PageNotFound
      icon={FileQuestion}
      title={t(draft ? "draft.goneTitle" : "editor.notFoundTitle")}
      description={t(draft ? "draft.goneDescription" : "editor.notFoundDescription")}
      breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
      back={{ label: t("editor.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** What is at `subject`, once read: the editor, or why there is none. */
const SubjectPage = ({ subject }: { readonly subject: Subject }) => {
  const t = useT(TemplatesMessages)
  const claude = useQuery().get("claude") === "1"
  const draft = "draft" in subject
  const read = useAtomValue(sourceAtom(subjectKey(subject)))
  const leaving = useRef(false)
  // Kept through a lost connection, while the watch subscribes again.
  const state = AsyncResult.isSuccess(read)
    ? read.value
    : AsyncResult.isFailure(read)
      ? (Option.getOrUndefined(read.previousSuccess)?.value ?? null)
      : null
  // Saved from another tab, or by me: its template takes over.
  const savedAs = state?._tag === "Gone" ? state.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(templateRoute(savedAs), { replace: true })
  }, [savedAs])
  if (state?._tag === "Source") {
    return (
      <Editor
        subject={subject}
        source={state}
        claude={claude}
        onLeave={(now) => {
          leaving.current = now
        }}
      />
    )
  }
  if (state?._tag === "Gone") {
    return leaving.current || savedAs !== null ? <Loading /> : <Missing draft={draft} />
  }
  if (!AsyncResult.isFailure(read)) return <Loading />
  if (Option.getOrUndefined(Cause.findErrorOption(read.cause)) instanceof Refused) {
    return <Missing draft={draft} />
  }
  return (
    <Page>
      <ErrorState
        title={t("editor.errorTitle")}
        message={<TextView text={causeTextOf(read.cause)} />}
      />
    </Page>
  )
}

/** `/p/templates/t/:name`: the editor of a template of mine. */
export const TemplatePage = ({ params }: PageProps) => (
  <SubjectPage key={params.name} subject={{ template: params.name ?? "" }} />
)

/** `/p/templates/d/:id`: the editor of a draft. */
export const DraftPage = ({ params }: PageProps) => (
  <SubjectPage key={params.id} subject={{ draft: params.id ?? "" }} />
)
