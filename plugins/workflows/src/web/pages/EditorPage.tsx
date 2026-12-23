import { type CatalogSnapshot, issueText, pageField, Refused } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  IssueList,
  Page,
  PageHeader,
  PageNotFound,
  Skeleton,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  useDraftPage,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FileQuestion, Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import type { From, WorkflowEntry } from "../../shared/rpcs.ts"
import { templateOf } from "../../shared/templates.ts"
import { Editor } from "../components/Editor.tsx"
import {
  benchAtom,
  discardBenchAtom,
  noBenchAtom,
  PLUGIN_ID,
  workflowsAtom,
} from "../data/atoms.ts"
import { benchRoute, listRoute, workflowRoute } from "../routes.ts"

const EMPTY_DOCUMENT: WorkflowDocument = { version: 1, label: "", steps: [] }

/** A draft that is not here: kept, thrown away, or a link from elsewhere. */
const DraftGone = () => {
  const t = useT(WorkflowsMessages)
  return (
    <PageNotFound
      title={t("bench.goneTitle")}
      description={t("bench.goneDescription")}
      icon={FileQuestion}
      back={{ label: t("list.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** The workflow is not in the project (deleted, renamed, or a link from elsewhere). */
const NotFound = ({ name }: { readonly name: string }) => {
  const t = useT(WorkflowsMessages)
  return (
    <PageNotFound
      title={t("list.notFound", { name })}
      description={t("list.notFoundDescription")}
      icon={FileQuestion}
      back={{ label: t("list.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** The editor's place while what it shows is read: its bar, and the canvas. */
const Loading = () => {
  const t = useT(WorkflowsMessages)
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      role="status"
      aria-busy="true"
      aria-label={t("bench.loading")}
    >
      <div className="flex items-center gap-2 page-corner-3 border-b border-subtle bg-surface py-2 pl-3">
        <Skeleton className="size-8 rounded-lg" />
        <Skeleton className="h-7 w-56 rounded-md" />
        <span className="flex-1" />
        <Skeleton className="h-7 w-40 rounded-md" />
      </div>
      <div className="flex flex-1 items-center gap-20 px-12">
        <Skeleton className="h-16 w-64 rounded-xl" />
        <Skeleton className="h-16 w-64 rounded-xl" />
        <Skeleton className="h-16 w-64 rounded-xl" />
      </div>
    </div>
  )
}

/** A page of words, for what the editor cannot show. */
const Notice = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => {
  const t = useT(WorkflowsMessages)
  return (
    <Page
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      {children}
    </Page>
  )
}

/** The draft's file is not a workflow (Claude, or my editor, broke it): fix it or throw it away. */
const BrokenDraft = ({ id, file }: { readonly id: string; readonly file: string }) => {
  const t = useT(WorkflowsMessages)
  const discard = useAtomSet(discardBenchAtom, { mode: "promiseExit" })
  return (
    <Notice title={t("editor.brokenTitle")}>
      <Banner
        tone="danger"
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(listRoute())
            }}
          >
            {t("bench.discard")}
          </Button>
        }
      >
        {t("bench.brokenDescription")} <code className="font-mono text-mono-sm">{file}</code>
      </Banner>
    </Notice>
  )
}

/** A file of the project that is not a workflow: where it is, and what is wrong with it. */
const BrokenFile = ({ entry }: { readonly entry: WorkflowEntry }) => {
  const t = useT(WorkflowsMessages)
  return (
    <Notice title={entry.name}>
      <Banner tone="danger">
        <strong>{t("editor.brokenTitle")}</strong>{" "}
        <code className="font-mono text-mono-sm">{entry.file}</code>
      </Banner>
      <IssueList
        className="mt-4"
        issues={entry.issues.map((issue) => <TextView key={issue.code} text={issueText(issue)} />)}
      />
    </Notice>
  )
}

/**
 * The editor of a workflow, at three addresses of one frame:
 *
 * - `/p/workflows/new` (`?template=<id>`): a new one, empty or from a template;
 * - `/p/workflows/w/:name`: a workflow of the project, as its file says it; its draft instead,
 *   when one is open on it;
 * - `/p/workflows/b/:id`: a draft.
 *
 * The first two make nothing as they open: my first change, my first try or my first message to
 * Claude makes the draft, under the id it was shown with, and the page then has the draft's own
 * address, the editor staying as it is. `?claude=1`: Claude unfolded beside it.
 */
export const EditorPage = ({ params }: PageProps) => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("editor") },
  })
  const t = useT(WorkflowsMessages)
  const name = params.name ?? null
  const { id, start, onMade } = useDraftPage(params.id ?? null, benchRoute)
  // Made here: its file is followed once the page has its address, the editor staying as it is.
  const [made, setMade] = useState<string | null>(null)
  const result = useAtomValue(start === null ? benchAtom(id) : noBenchAtom)
  const workflows = useAtomValue(workflowsAtom)
  const catalog = useAtomValue(catalogAtom)
  const claude = useQuery().get("claude") === "1"
  const watched = AsyncResult.isSuccess(result) ? result.value : null

  // The drafts this page saw go: the list may still name one a moment later.
  const gone = useRef(new Set<string>())
  const isGone = watched?._tag === "Gone"
  if (isGone) gone.current.add(id)
  // Kept or thrown away from here: the page goes elsewhere in a moment.
  const leaving = useRef<string | null>(null)
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(workflowRoute(savedAs), { replace: true })
  }, [savedAs])

  const entry =
    name === null || !AsyncResult.isSuccess(workflows)
      ? undefined
      : workflows.value.find((one) => one.name === name)
  const draft = entry?.draft ?? null
  const elsewhere = draft !== null && draft !== id && !gone.current.has(draft) ? draft : null
  useEffect(() => {
    if (elsewhere !== null) navigate(benchRoute(elsewhere), { replace: true })
  }, [elsewhere])

  if (isGone) return savedAs === null && leaving.current !== id ? <DraftGone /> : <Loading />
  if (elsewhere !== null) return <Loading />
  if (name !== null) {
    if (AsyncResult.isFailure(workflows)) {
      return (
        <ErrorState
          size="page"
          title={t("list.errorTitle")}
          message={<TextView text={causeTextOf(workflows.cause)} />}
        />
      )
    }
    if (AsyncResult.isInitial(workflows)) return <Loading />
    if (entry === undefined) return <NotFound name={name} />
    if (entry.document === null) return <BrokenFile entry={entry} />
  }
  if (watched === null && start === null && made !== id) {
    if (AsyncResult.isInitial(result)) return <Loading />
    const error = AsyncResult.isFailure(result)
      ? Option.getOrUndefined(Cause.findErrorOption(result.cause))
      : undefined
    if (error instanceof Refused) return leaving.current === id ? <Loading /> : <DraftGone />
    return (
      <ErrorState
        size="page"
        title={t("bench.errorTitle")}
        message={
          AsyncResult.isFailure(result) ? <TextView text={causeTextOf(result.cause)} /> : null
        }
      />
    )
  }
  if (!AsyncResult.isSuccess(catalog)) return <Loading />
  const bench = watched?._tag === "Bench" ? watched : null
  if (bench !== null && bench.entry.document === null) {
    return <BrokenDraft id={id} file={bench.entry.file} />
  }
  const { from, initial } = startOf(name, start?.get("template") ?? null, entry)
  return (
    <Editor
      key={id}
      id={id}
      bench={bench}
      saved={entry ?? null}
      initial={bench?.entry.document ?? initial}
      from={from}
      claude={claude}
      catalog={catalog.value satisfies CatalogSnapshot}
      onMade={(actual) => {
        // A draft was open on this workflow already: that one.
        if (actual !== id) {
          navigate(benchRoute(actual), { replace: true })
          return
        }
        setMade(id)
        onMade()
      }}
      onLeaving={(going) => {
        leaving.current = going ? id : null
        if (going) gone.current.add(id)
        else gone.current.delete(id)
      }}
    />
  )
}

/** What the draft will be made from, and what the editor shows until it is. */
const startOf = (
  name: string | null,
  template: string | null,
  entry: WorkflowEntry | undefined,
): { readonly from: From; readonly initial: WorkflowDocument } => {
  if (name !== null) {
    return {
      from: { _tag: "Workflow", name },
      initial: entry?.document ?? EMPTY_DOCUMENT,
    }
  }
  const found = template === null ? undefined : templateOf(template)
  return found === undefined
    ? { from: { _tag: "Nothing" }, initial: EMPTY_DOCUMENT }
    : { from: { _tag: "Template", id: found.id }, initial: found.document }
}
