import { newDraftId, pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, ErrorState, ListSkeleton, Page, PageHeader } from "@daive/sdk/ui"
import { causeTextOf, DockedPage, hrefOf, usePageContext, useQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { FileWarning, Trash2 } from "lucide-react"
import { type ReactNode, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { type Home, type OntologyDraft, type OntologyState, PLUGIN_ID } from "../../shared/index.ts"
import { NoOntology } from "../components/BasePage.tsx"
import { FileIssues } from "../components/FileIssues.tsx"
import { DiscardDraft, OntologyEditor } from "../components/OntologyEditor.tsx"
import { useAuthorDock } from "../components/useAuthorDock.ts"
import { draftAtom, draftIdAtom, homeAtom } from "../data/knowledge.ts"
import { HOME_ROUTE } from "../model/addresses.ts"
import { draftOf, firstOntology } from "../model/ontology.ts"

const freshId = (): string => newDraftId(Date.now(), Math.random())

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<OntologyDraft, unknown>> = Atom.make(
  AsyncResult.initial<OntologyDraft, unknown>(),
)

/** The home page's words, for the ontology and what is suggested, and the draft under way. */
const stateAtom = Atom.make((get) => AsyncResult.all([get(homeAtom), get(draftIdAtom)] as const))

const useHeader = (): ReactNode => {
  const t = useT(KnowledgeMessages)
  return (
    <PageHeader
      size="detail"
      sticky={false}
      title={t("ontology.title")}
      documentTitle={t("ontology.title")}
      breadcrumb={[{ label: t("title"), href: hrefOf(HOME_ROUTE) }]}
    />
  )
}

const Plain = ({ children }: { readonly children: ReactNode }) => (
  <Page header={useHeader()}>{children}</Page>
)

/** A draft whose file does not read (Claude is half way, or it is broken): why, Claude beside it. */
const BrokenDraft = ({ id, state }: { readonly id: string; readonly state: OntologyState }) => {
  const t = useT(KnowledgeMessages)
  const dock = useAuthorDock(id, true)
  const [discarding, setDiscarding] = useState(false)
  return (
    <DockedPage dock={dock} header={useHeader()}>
      <EmptyState
        icon={FileWarning}
        size="section"
        title={t("ontology.brokenDraft")}
        description={
          <span className="flex flex-col items-center gap-2">
            <FileIssues state={state} />
          </span>
        }
        primary={
          <Button variant="danger" icon={Trash2} onClick={() => setDiscarding(true)}>
            {t("ontology.discard")}
          </Button>
        }
      />
      <DiscardDraft
        id={id}
        open={discarding}
        onOpenChange={setDiscarding}
        onDone={() => undefined}
      />
    </DockedPage>
  )
}

/** The editor on the draft `id`, on disk (`isThere`) or not made yet. */
const Editing = ({
  id,
  isThere,
  home,
  claude,
}: {
  readonly id: string
  readonly isThere: boolean
  readonly home: Home
  readonly claude: boolean
}) => {
  const t = useT(KnowledgeMessages)
  const result = useAtomValue(isThere ? draftAtom(id) : notMade)
  const [first] = useState(() => firstOntology(Math.random()))
  // What my last write left, until the file says it, or says something newer.
  const [written, setWritten] = useState<{
    readonly state: OntologyState
    readonly before: string | null
  } | null>(null)
  if (AsyncResult.isFailure(result)) {
    return (
      <Plain>
        <ErrorState
          title={t("ontology.draftUnread")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      </Plain>
    )
  }
  const watched = AsyncResult.isSuccess(result) ? result.value : null
  // Gone, or not read yet: what comes next is a moment away.
  if (watched?._tag === "Gone" || (isThere && watched === null && written === null)) {
    return (
      <Plain>
        <ListSkeleton rows={6} />
      </Plain>
    )
  }
  const followed = watched?.state ?? null
  const entry =
    written !== null && (followed === null || followed.digest === written.before)
      ? written.state
      : followed
  if (entry !== null && entry.document === null) return <BrokenDraft id={id} state={entry} />
  return (
    <OntologyEditor
      id={id}
      entry={entry}
      initial={
        entry !== null && entry.document !== null
          ? draftOf(entry.document, entry.digest)
          : draftOf(home.ontology.document ?? first, null)
      }
      home={home}
      from={watched === null ? home.ontology.digest : watched.from}
      claude={claude}
      onWritten={(state) => setWritten({ state, before: followed?.digest ?? null })}
    />
  )
}

/**
 * `/ontology` (`?claude=1`): the types that matter and how they relate. Opening it writes nothing:
 * my first change, or my first message to Claude, makes the draft, the only one there is.
 */
export const OntologyPage = () => {
  const t = useT(KnowledgeMessages)
  const claude = useQuery().get("claude") === "1"
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("ontology") },
  })
  const result = useAtomValue(stateAtom)
  // The id my next draft will have: another one once it was made, then saved or thrown away.
  const [next, setNext] = useState(() => ({ id: freshId(), used: false }))
  if (AsyncResult.isFailure(result)) {
    return (
      <Plain>
        <ErrorState
          title={t("error.home")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      </Plain>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return (
      <Plain>
        <ListSkeleton rows={6} />
      </Plain>
    )
  }
  const [home, draft] = result.value
  if (draft === next.id && !next.used) setNext({ ...next, used: true })
  if (draft === null && next.used) setNext({ id: freshId(), used: false })
  // The file does not read: only a draft of before may be gone on with.
  if (draft === null && home.ontology.document === null && home.ontology.issues.length > 0) {
    return (
      <Plain>
        <NoOntology home={home} />
      </Plain>
    )
  }
  const id = draft ?? next.id
  return <Editing key={id} id={id} isThere={draft !== null} home={home} claude={claude} />
}
