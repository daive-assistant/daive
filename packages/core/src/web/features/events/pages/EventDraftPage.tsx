import {
  CUSTOM_OWNER,
  type CustomEventDraftState,
  type CustomEventEntry,
  type EventKind,
  pageField,
  Refused,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, PageHeader } from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  eventKindsAtom,
  navigate,
  type PageProps,
  useDraftPage,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { EventForm } from "../components/EventForm.tsx"
import {
  BrokenEvent,
  EventLoading,
  EventNotFound,
  EventsFailed,
  useEventBreadcrumb,
} from "../components/EventStates.tsx"
import { useEventDock } from "../components/useEventDock.ts"
import { discardEventDraftAtom, eventDraftFileAtom, myEventsAtom } from "../data/events.ts"
import { EventsWebMessages } from "../messages.ts"
import { draftRoute, LIST, mineRoute } from "../model/addresses.ts"
import { draftOfFile, draftOfNew, duplicateOf } from "../model/draft.ts"

const NO_KIND: ReadonlyArray<EventKind> = []

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<CustomEventDraftState, unknown>> = Atom.make(
  AsyncResult.initial<CustomEventDraftState, unknown>(),
)

/** A draft whose file does not read (Claude is half way, or it is broken): why, Claude beside it. */
const BrokenDraft = ({ id, entry }: { readonly id: string; readonly entry: CustomEventEntry }) => {
  const t = useT(EventsWebMessages)
  const breadcrumb = useEventBreadcrumb()
  const dock = useEventDock({ _tag: "Draft", id }, true)
  const discard = useAtomSet(discardEventDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<ReactNode>(null)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={t("editor.newTitle")}
          documentTitle={t("editor.newTitle")}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          description={t("editor.brokenDraft")}
        />
      }
    >
      <BrokenEvent
        issues={entry.issues}
        file={entry.file}
        failure={failure}
        action={
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(LIST)
              else setFailure(<TextView text={causeTextOf(exit.cause)} />)
            }}
          >
            {t("editor.discardDraft")}
          </Button>
        }
      />
    </DockedPage>
  )
}

/**
 * `/events/new` (`?from=<whole name>`, `?claude=1`) and `/events/drafts/:id`:
 * the editor of a new event. Opening it writes nothing: my first change, or my first message to
 * Claude, makes the draft, which then has its own address.
 */
const EventDraftPage = ({ params }: PageProps) => {
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) => draftRoute(one, claude))
  usePageContext({
    owner: "core",
    kind: "page",
    fields:
      start === null
        ? {
            page: pageField.technical("events.draft"),
            draft: pageField.technical(id),
          }
        : { page: pageField.technical("events.new") },
  })
  const t = useT(EventsWebMessages)
  const text = useText()
  const result = useAtomValue(start === null ? eventDraftFileAtom(id) : notMade)
  const mine = useAtomValue(myEventsAtom)
  const known = useAtomValue(eventKindsAtom)
  const kinds = AsyncResult.isSuccess(known) ? known.value : NO_KIND
  const from = start?.get("from") ?? null
  const taken = useMemo(
    () =>
      new Set(
        Option.getOrElse(AsyncResult.value(mine), () => []).map(
          (one: CustomEventEntry) => one.name,
        ),
      ),
    [mine],
  )
  const source = kinds.find((one) => one.name === from)
  const given = source === undefined ? "" : text(source.label)
  // Two of mine under one label could not be told apart where an event is picked.
  const label = kinds.some((one) => one.owner === CUSTOM_OWNER && text(one.label) === given)
    ? t("editor.copyLabel", { label: given })
    : given
  const fresh = useMemo(
    () => draftOfNew(source === undefined ? undefined : duplicateOf(source, label, taken)),
    [source, taken, label],
  )
  // What my last write left, until the file says it, or says something newer.
  const [written, setWritten] = useState<{
    readonly id: string
    readonly entry: CustomEventEntry
    readonly before: string | null
  } | null>(null)
  const last = written !== null && written.id === id ? written : null
  const watched: CustomEventDraftState | null = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isInitial(result) && last !== null
      ? { _tag: "Draft", id, entry: last.entry }
      : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(mineRoute(savedAs), { replace: true })
  }, [savedAs])
  if (watched?._tag === "Gone") {
    return savedAs === null ? <EventNotFound why="editor.goneTitle" /> : <EventLoading />
  }
  if (watched === null && start === null) {
    if (!AsyncResult.isFailure(result)) return <EventLoading />
    // A draft that does not exist is refused; any other failure says why.
    return Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused ? (
      <EventNotFound why="editor.goneTitle" />
    ) : (
      <EventsFailed cause={result.cause} />
    )
  }
  if (watched === null && from !== null) {
    // The copy waits for what it copies, and for my events' names: it takes a free one.
    if (AsyncResult.isInitial(known) || AsyncResult.isInitial(mine)) return <EventLoading />
    if (AsyncResult.isFailure(known)) return <EventsFailed cause={known.cause} />
    if (source === undefined) return <EventNotFound why="given.missing" />
  }
  const followed = watched?.entry ?? null
  const entry =
    followed !== null && last !== null && followed.digest === last.before ? last.entry : followed
  if (entry !== null && entry.document === null) return <BrokenDraft id={id} entry={entry} />
  return (
    <EventForm
      key={id}
      initial={
        entry !== null && entry.document !== null
          ? draftOfFile(entry.document, entry.digest)
          : fresh
      }
      entry={entry}
      taken={taken}
      claude={claude}
      file={{
        id,
        made: entry !== null,
        origin: from === null ? null : `copy:${from}`,
        onWritten: (next) =>
          setWritten({ id, entry: next, before: followed === null ? null : followed.digest }),
        onMade,
      }}
    />
  )
}

export default EventDraftPage
