import { issueText, pageField, Refused, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Breadcrumb,
  Button,
  CodeBlock,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  IssueList,
  Menu,
  Page,
  TabPanel,
  Tabs,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  ClaudeWriting,
  catalogValueAtom,
  causeTextOf,
  DraftConflictBanner,
  DraftStatus,
  failureTextOf,
  hrefOf,
  navigate,
  type PageProps,
  SessionDock,
  useAutosave,
  useHost,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Ellipsis,
  Eye,
  FileTerminal,
  Save,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { isPageName, type PageDocument } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { Draft } from "../../shared/rpcs.ts"
import { useAuthorDock, useDraftsBeingWritten } from "../components/Author.tsx"
import { DraftPreview } from "../components/DraftPreview.tsx"
import { PageFields } from "../components/PageFields.tsx"
import { Loading, Missing } from "../components/states.tsx"
import {
  discardDraftAtom,
  draftAtom,
  pagesAtom,
  saveDraftAtom,
  writeDraftAtom,
} from "../data/atoms.ts"
import { offeredName } from "../model/names.ts"
import { listRoute, pageRoute } from "../routes.ts"

/** The first save of a new page: the name its files keep. */
const NameDialog = ({
  offered,
  onSave,
  onClose,
}: {
  readonly offered: string
  readonly onSave: (name: string) => Promise<ReactNode>
  readonly onClose: () => void
}) => {
  const t = useT(PagesMessages)
  const [name, setName] = useState(offered)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const problem = isPageName(name) ? null : t("refused.name")
  const submit = async () => {
    if (problem !== null || pending) return
    setPending(true)
    const failed = await onSave(name)
    setPending(false)
    setFailure(failed)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("save.title")}
      description={t("save.about")}
      footer={
        <Button variant="primary" icon={Save} pending={pending} onClick={() => void submit()}>
          {t("save.do")}
        </Button>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label={t("fields.name")}
          help={t("save.nameHelp")}
          error={problem ?? failure ?? undefined}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
              value={name}
              onChange={(event) => {
                setName(event.target.value.trim())
                setFailure(null)
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  )
}

const same = (a: PageDocument | null, b: PageDocument | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

/** `page.json` as I change it: written a moment after, over the file I read. */
const usePageFile = (id: string, draft: Draft) => {
  const write = useAtomSet(writeDraftAtom, { mode: "promiseExit" })
  const [mine, setMine] = useState<PageDocument | null>(null)
  const base = useRef(draft.digest)
  const why = useRef<Text | null>(null)
  const dirty = mine !== null && !same(mine, draft.document)
  // Nothing of mine waits: what is on the disk is what I change next.
  if (!dirty) base.current = draft.digest
  useEffect(() => {
    if (mine !== null && !dirty) setMine(null)
  }, [mine, dirty])
  const [conflict, setConflict] = useState(false)
  const autosave = useAutosave({
    key: JSON.stringify(mine),
    dirty: dirty && !conflict,
    save: async () => {
      why.current = null
      if (mine === null) return true
      const exit = await write({ payload: { id, document: mine, base: base.current } })
      if (Exit.isFailure(exit)) {
        why.current = failureTextOf(exit) ?? PagesMessages.text("draft.notWritten")
        setConflict(true)
        return false
      }
      return true
    },
  })
  const { flush } = autosave
  const settled = useCallback(async (): Promise<Text | null> => {
    await flush()
    return why.current
  }, [flush])
  return {
    document: mine ?? draft.document,
    change: setMine,
    state: autosave.state,
    conflict: conflict && dirty,
    settled,
    takeTheirs: () => {
      why.current = null
      setMine(null)
      setConflict(false)
    },
    keepMine: () => {
      why.current = null
      base.current = draft.digest
      setConflict(false)
    },
  }
}

const Editor = ({
  id,
  draft,
  claude,
  onLeave,
}: {
  readonly id: string
  readonly draft: Draft
  readonly claude: boolean
  readonly onLeave: (leaving: boolean) => void
}) => {
  const t = useT(PagesMessages)
  const text = useText()
  const host = useHost()
  const state = useAtomValue(pagesAtom)
  const known = AsyncResult.isSuccess(state) ? state.value : { pages: [], views: [], scripts: [] }
  const kinds = useAtomValue(catalogValueAtom)?.targetKinds ?? []
  const file = usePageFile(id, draft)
  const writing = useDraftsBeingWritten().has(id)
  const save = useAtomSet(saveDraftAtom, { mode: "promiseExit" })
  const discard = useAtomSet(discardDraftAtom, { mode: "promiseExit" })
  const [tab, setTab] = useState("preview")
  const [dialog, setDialog] = useState<"name" | "discard" | null>(null)
  const [saving, setSaving] = useState(false)
  const title = file.document?.title.trim() || (draft.page ?? t("draft.new"))
  useDocumentTitle(title)
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: {
      page: pageField.technical("draft"),
      draft: pageField.technical(id),
      ...(draft.page === null ? {} : { name: pageField.reference(draft.page) }),
    },
  })
  const dock = useAuthorDock(id, draft.page, claude, file.settled)

  const saveAs = async (name: string): Promise<Text | null> => {
    const refusal = await file.settled()
    if (refusal !== null) return refusal
    onLeave(true)
    const exit = await save({ payload: { id, name } })
    if (Exit.isFailure(exit)) {
      onLeave(false)
      return failureTextOf(exit) ?? PagesMessages.text("save.failed")
    }
    host.toast({ tone: "success", title: PagesMessages.text("save.saved", { name: title }) })
    navigate(draft.document?.target === undefined ? pageRoute(exit.value.name) : listRoute(), {
      replace: true,
    })
    return null
  }
  const act = async () => {
    if (draft.page === null) {
      setDialog("name")
      return
    }
    setSaving(true)
    const failed = await saveAs(draft.page)
    setSaving(false)
    if (failed !== null) {
      host.toast({ tone: "danger", title: PagesMessages.text("save.failed"), body: failed })
    }
  }
  const taken = new Set([...known.pages, ...known.views, ...known.scripts].map((one) => one.name))
  const { script, view, issues } = draft
  // A draft Claude has not written yet is not wrong: it is empty.
  const blank = view === null && script === null && title === t("draft.new")
  return (
    <Page width="fill">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 page-corner-4 border-b border-subtle bg-surface py-2 pl-4">
          <Breadcrumb steps={[{ label: t("list.title"), href: hrefOf(listRoute()) }]} />
          <span aria-hidden className="text-disabled">
            /
          </span>
          <h1 className="min-w-0 truncate text-title font-semibold text-primary">{title}</h1>
          <DraftStatus state={file.state} />
          {writing ? <ClaudeWriting /> : null}
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              icon={Save}
              pending={saving}
              disabledReason={issues.length > 0 ? t("save.notYet") : undefined}
              onClick={() => void act()}
            >
              {t(draft.page === null ? "save.do" : "save.changes")}
            </Button>
            <Menu
              aria-label={t("draft.more")}
              align="end"
              trigger={<IconButton icon={Ellipsis} size="sm" label={t("draft.more")} />}
              items={[
                {
                  key: "discard",
                  label: t("draft.discard"),
                  icon: Trash2,
                  tone: "danger",
                  onSelect: () => setDialog("discard"),
                },
              ]}
            />
          </div>
        </header>
        <SessionDock {...dock} className="min-h-0 flex-1">
          <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4">
            {file.conflict ? (
              <DraftConflictBanner onTakeTheirs={file.takeTheirs} onKeepMine={file.keepMine} />
            ) : null}
            {issues.length === 0 || blank ? null : (
              <Banner tone="waiting" icon={TriangleAlert} className="mb-4">
                {t("draft.issues")}
                <IssueList
                  issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
                />
              </Banner>
            )}
            <Tabs
              value={tab}
              onChange={setTab}
              aria-label={t("draft.tabs")}
              items={[
                { value: "preview", label: t("draft.preview"), icon: Eye },
                { value: "settings", label: t("draft.settings"), icon: SlidersHorizontal },
                { value: "script", label: t("draft.script"), icon: FileTerminal },
              ]}
            >
              <TabPanel value="preview" className="pt-4">
                <DraftPreview id={id} title={title} view={view} />
              </TabPanel>
              <TabPanel value="settings" className="pt-4">
                {file.document === null ? (
                  <EmptyState
                    size="section"
                    framed
                    icon={TriangleAlert}
                    title={t("draft.unreadable")}
                    description={t("draft.unreadableHelp")}
                  />
                ) : (
                  <PageFields
                    document={file.document}
                    onChange={file.change}
                    views={known.views}
                    scripts={known.scripts}
                    kinds={kinds}
                    view={view?.file ?? null}
                    script={script?.script ?? null}
                    own={{ view: view?.own === true, script: script?.own === true }}
                    issues={blank ? [] : issues}
                  />
                )}
              </TabPanel>
              <TabPanel value="script" className="pt-4">
                {script === null ? (
                  <EmptyState
                    size="section"
                    framed
                    icon={FileTerminal}
                    title={t("draft.noScript")}
                    description={t("draft.noScriptHelp")}
                  />
                ) : script.own ? (
                  <div className="flex flex-col gap-3">
                    <p className="text-small text-secondary">{t("draft.scriptHelp")}</p>
                    {script.script.writes.length === 0 ? null : (
                      <Banner tone="waiting" icon={TriangleAlert}>
                        {t("draft.scriptWrites", {
                          writes: script.script.writes.map((one) => text(one.label)).join(", "),
                        })}
                      </Banner>
                    )}
                    <CodeBlock language="ts" filename="script.ts" lineNumbers code={script.code} />
                  </div>
                ) : (
                  <p className="text-body text-secondary">
                    {t("draft.scriptMine", { name: script.name ?? "" })}
                  </p>
                )}
              </TabPanel>
            </Tabs>
          </div>
        </SessionDock>
      </div>
      {dialog === "name" ? (
        <NameDialog
          offered={offeredName(file.document?.title ?? "", taken)}
          onSave={async (name) => {
            const failed = await saveAs(name)
            return failed === null ? null : <TextView text={failed} />
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === "discard"}
        onOpenChange={(open) => setDialog(open ? "discard" : null)}
        tone="danger"
        title={t("draft.discardTitle")}
        body={t(draft.page === null ? "draft.discardNew" : "draft.discardCopy")}
        confirmLabel={t("draft.discard")}
        describeError={(cause) =>
          Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : t("draft.discardFailed")
        }
        onConfirm={async () => {
          onLeave(true)
          const exit = await discard({ payload: { id } })
          if (Exit.isFailure(exit)) {
            onLeave(false)
            throw exit.cause
          }
          navigate(draft.page === null ? listRoute() : pageRoute(draft.page), { replace: true })
        }}
      />
    </Page>
  )
}

/** `/p/pages/d/:id`: a draft of a page, seen as it is written, Claude beside it. */
export const DraftPage = ({ params }: PageProps) => {
  const { id = "" } = params
  return <Followed key={id} id={id} />
}

const Followed = ({ id }: { readonly id: string }) => {
  const t = useT(PagesMessages)
  const claude = useQuery().get("claude") === "1"
  const read = useAtomValue(draftAtom(id))
  const leaving = useRef(false)
  // Kept through a lost connection, while the watch subscribes again.
  const state = AsyncResult.isSuccess(read)
    ? read.value
    : AsyncResult.isFailure(read)
      ? (Option.getOrUndefined(read.previousSuccess)?.value ?? null)
      : null
  // Saved from another tab: its page takes over.
  const savedAs = state?._tag === "Gone" ? state.savedAs : null
  useEffect(() => {
    if (savedAs !== null && !leaving.current) navigate(pageRoute(savedAs), { replace: true })
  }, [savedAs])
  if (state?._tag === "Draft") {
    return (
      <Editor
        id={id}
        draft={state}
        claude={claude}
        onLeave={(now) => {
          leaving.current = now
        }}
      />
    )
  }
  if (state?._tag === "Gone") {
    return leaving.current || savedAs !== null ? <Loading fill /> : <Missing draft />
  }
  if (!AsyncResult.isFailure(read)) return <Loading fill />
  if (Option.getOrUndefined(Cause.findErrorOption(read.cause)) instanceof Refused) {
    return <Missing draft />
  }
  return (
    <Page>
      <ErrorState title={t("draft.error")} message={<TextView text={causeTextOf(read.cause)} />} />
    </Page>
  )
}
