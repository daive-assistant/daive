import {
  Refused,
  type SpaceDraftEntry,
  type SpaceDraftState,
  spaceRoute,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, ErrorState, PageHeader, PageNotFound, Skeleton } from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  hrefOf,
  navigate,
  type PageProps,
  useDraftPage,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SpaceWizard } from "../components/SpaceWizard.tsx"
import { useSpaceDock } from "../components/useSpaceDock.ts"
import { discardSpaceDraftAtom, spaceDraftAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { draftRoute, FOCUS } from "../model/mode.ts"

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<SpaceDraftState, unknown>> = Atom.make(
  AsyncResult.initial<SpaceDraftState, unknown>(),
)

const Loading = () => (
  <div aria-busy className="flex h-full flex-col gap-4 p-8">
    <Skeleton className="h-10 w-72 rounded-xl" />
    <Skeleton className="flex-1 rounded-xl" />
  </div>
)

/** A draft whose file does not read (Claude is half way, or it is broken): why, Claude beside it. */
const Broken = ({ id, entry }: { readonly id: string; readonly entry: SpaceDraftEntry }) => {
  const t = useT(SpacesWebMessages)
  const dock = useSpaceDock(id, true)
  const discard = useAtomSet(discardSpaceDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<ReactNode>(null)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={t("newSpace")}
          documentTitle={t("newSpace")}
          size="detail"
          sticky={false}
          breadcrumb={[{ label: t("spaces"), href: hrefOf(FOCUS) }]}
        />
      }
    >
      <ErrorState
        title={t("wizard.broken")}
        message={
          failure ?? (entry.problem === null ? undefined : <TextView text={entry.problem} />)
        }
        secondary={
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(FOCUS)
              else setFailure(<TextView text={causeTextOf(exit.cause)} />)
            }}
          >
            {t("wizard.discard")}
          </Button>
        }
      />
    </DockedPage>
  )
}

/**
 * `/focus/new` (`?claude=1`) and `/focus/drafts/:id`: a new space, step by step. Opening it writes
 * nothing: my first change, or my first message to Claude, makes the draft, which then has its own
 * address.
 */
const NewSpacePage = ({ params }: PageProps) => {
  const t = useT(SpacesWebMessages)
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) => draftRoute(one, claude))
  const result = useAtomValue(start === null ? spaceDraftAtom(id) : notMade)
  // What my last write left, until the file says it, or says something newer.
  const [written, setWritten] = useState<{
    readonly id: string
    readonly entry: SpaceDraftEntry
    readonly before: string | null
  } | null>(null)
  const last = written !== null && written.id === id ? written : null
  const watched = AsyncResult.isSuccess(result) ? result.value : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(spaceRoute(savedAs), { replace: true })
  }, [savedAs])
  const gone = (
    <PageNotFound
      title={t("wizard.gone")}
      description={t("wizard.goneWhy")}
      back={{ label: t("allSpaces"), href: hrefOf(FOCUS) }}
    />
  )
  if (watched?._tag === "Gone") return savedAs === null ? gone : <Loading />
  if (watched === null && start === null && last === null) {
    if (!AsyncResult.isFailure(result)) return <Loading />
    // A draft that does not exist is refused; any other failure says why.
    return Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused ? (
      gone
    ) : (
      <ErrorState
        size="page"
        title={t("failed")}
        message={<TextView text={causeTextOf(result.cause)} />}
      />
    )
  }
  const followed = watched?.entry ?? null
  const entry =
    last !== null && (followed === null || followed.digest === last.before) ? last.entry : followed
  if (entry !== null && entry.document === null) return <Broken id={id} entry={entry} />
  return (
    <SpaceWizard
      key={id}
      id={id}
      entry={entry}
      claude={claude}
      onWritten={(next) => setWritten({ id, entry: next, before: followed?.digest ?? null })}
      onMade={onMade}
    />
  )
}

export default NewSpacePage
