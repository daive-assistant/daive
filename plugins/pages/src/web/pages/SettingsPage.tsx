import { type Issue, issueText, pageField, Refused } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  Field,
  Input,
  IssueList,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  useHost,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Save, Sparkles, TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { pageIssues } from "../../shared/link.ts"
import { BLANK_PAGE, isPageName, type PageDocument, titleOf } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { PageEntry, PagesState } from "../../shared/rpcs.ts"
import { PageFields } from "../components/PageFields.tsx"
import { Loading, Missing } from "../components/states.tsx"
import { useEditWithClaude } from "../components/useEditWithClaude.ts"
import { pagesAtom, savePageAtom } from "../data/atoms.ts"
import { offeredName } from "../model/names.ts"
import { listRoute, pageRoute } from "../routes.ts"

const issuesOf = (cause: Cause.Cause<unknown>): ReadonlyArray<Issue> => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause))
  return error instanceof Refused ? (error.issues ?? []) : []
}

/** What a page of mine joins, by hand: a new one from what I have, or one I change. */
const Settings = ({
  state,
  entry,
}: {
  readonly state: PagesState
  readonly entry: PageEntry | null
}) => {
  const t = useT(PagesMessages)
  const host = useHost()
  const kinds = useAtomValue(catalogValueAtom)?.targetKinds ?? []
  const save = useAtomSet(savePageAtom, { mode: "promiseExit" })
  const { edit, pending: opening } = useEditWithClaude()
  // What I read when it opened: a save over a file that changed since is refused.
  const [base] = useState(entry)
  const [document, setDocument] = useState<PageDocument>(entry?.document ?? BLANK_PAGE)
  const [typed, setTyped] = useState<string | null>(entry?.name ?? null)
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{
    readonly message: ReactNode
    readonly issues: ReadonlyArray<Issue>
  } | null>(null)
  const taken = new Set(state.pages.map((one) => one.name).filter((one) => one !== base?.name))
  const name = typed ?? offeredName(document.title, taken)
  const view = state.views.find((one) => one.name === document.view) ?? null
  const script = state.scripts.find((one) => one.name === document.script) ?? null
  const issues = pageIssues(document, { view, script, scripts: state.scripts, kinds })
  const nameProblem = !isPageName(name)
    ? t("refused.name")
    : taken.has(name)
      ? t("refused.taken", { name })
      : undefined
  const title = base === null ? t("create.handTitle") : titleOf(base.name, base.document)

  const submit = async () => {
    setAsked(true)
    if (pending || issues.length > 0 || nameProblem !== undefined) return
    setPending(true)
    setFailure(null)
    const exit = await save({
      payload: { previous: base?.name ?? null, name, document, base: base?.digest ?? null },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure({
        message: <TextView text={causeTextOf(exit.cause)} />,
        issues: issuesOf(exit.cause),
      })
      return
    }
    host.toast({
      tone: "success",
      title: PagesMessages.text("save.saved", { name: titleOf(name, document) }),
    })
    navigate(document.target === undefined ? pageRoute(name) : listRoute(), { replace: true })
  }
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          sticky
          title={title}
          documentTitle={title}
          description={t("settings.about")}
          breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
          actions={
            <>
              {base === null ? null : (
                <Button icon={Sparkles} pending={opening} onClick={() => void edit(base.name)}>
                  {t("edit.withClaude")}
                </Button>
              )}
              <Button variant="primary" icon={Save} pending={pending} onClick={() => void submit()}>
                {t("save.do")}
              </Button>
            </>
          }
        />
      }
    >
      <div className="flex max-w-2xl flex-col gap-6">
        {failure === null ? null : (
          <Banner tone="danger" icon={TriangleAlert}>
            {failure.message}
            <IssueList
              issues={failure.issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
            />
          </Banner>
        )}
        <PageFields
          document={document}
          onChange={setDocument}
          views={state.views}
          scripts={state.scripts}
          kinds={kinds}
          view={view?.file ?? null}
          script={script}
          own={{ view: false, script: false }}
          // Nothing is wrong yet with what I have not reached.
          issues={asked || base !== null ? issues : []}
        />
        <Field
          label={t("fields.name")}
          help={t("fields.nameHelp")}
          error={asked || typed !== null ? nameProblem : undefined}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
              value={name}
              onChange={(event) => setTyped(event.target.value.trim())}
            />
          )}
        </Field>
      </div>
    </Page>
  )
}

const Unread = () => {
  const t = useT(PagesMessages)
  const state = useAtomValue(pagesAtom)
  return AsyncResult.isFailure(state) ? (
    <Page>
      <ErrorState title={t("list.error")} message={<TextView text={causeTextOf(state.cause)} />} />
    </Page>
  ) : (
    <Loading />
  )
}

/** `/p/pages/new?by=hand`: a page from a template and a script I have. */
export const NewSettings = () => {
  const state = useAtomValue(pagesAtom)
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("new") },
  })
  return AsyncResult.isSuccess(state) ? <Settings state={state.value} entry={null} /> : <Unread />
}

/** `/p/pages/e/:name`: what the page `name` joins. */
export const SettingsPage = ({ params }: PageProps) => {
  const { name = "" } = params
  const state = useAtomValue(pagesAtom)
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("settings"), name: pageField.reference(name) },
  })
  if (!AsyncResult.isSuccess(state)) return <Unread />
  const entry = state.value.pages.find((one) => one.name === name)
  return entry === undefined || entry.document === null ? (
    <Missing />
  ) : (
    <Settings key={name} state={state.value} entry={entry} />
  )
}
