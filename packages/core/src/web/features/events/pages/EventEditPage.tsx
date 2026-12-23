import { type CustomEventEntry, customEventName, pageField } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, PageHeader, toast } from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  hrefOf,
  navigate,
  type PageProps,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Copy, Trash2 } from "lucide-react"
import { useState } from "react"
import { StartOnIt, useRulesOn } from "../components/EventBits.tsx"
import { EventForm } from "../components/EventForm.tsx"
import {
  BrokenEvent,
  EventLoading,
  EventNotFound,
  EventsFailed,
  useEventBreadcrumb,
} from "../components/EventStates.tsx"
import { useEventDock } from "../components/useEventDock.ts"
import { deleteEventAtom, myEventsAtom, savedEventAtom } from "../data/events.ts"
import { EventsWebMessages } from "../messages.ts"
import { LIST, newRoute } from "../model/addresses.ts"
import { draftOfSaved } from "../model/draft.ts"

/** Why it could not be deleted, as the dialog says it. */
class DeleteFailed extends Error {}

/** « Delete », which asks first and says what becomes of what uses it. */
const DeleteButton = ({ entry }: { readonly entry: CustomEventEntry }) => {
  const t = useT(EventsWebMessages)
  const text = useText()
  const remove = useAtomSet(deleteEventAtom, { mode: "promiseExit" })
  const count = useRulesOn(customEventName(entry.name)).length
  const [asking, setAsking] = useState(false)
  const label = entry.document?.label || entry.name
  return (
    <>
      <Button variant="ghost" icon={Trash2} onClick={() => setAsking(true)}>
        {t("delete.action")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("delete.title", { label })}
        body={t("delete.body", { count })}
        confirmLabel={t("delete.action")}
        describeError={(cause) => (cause instanceof DeleteFailed ? cause.message : String(cause))}
        onConfirm={async () => {
          const exit = await remove({ payload: { name: entry.name } })
          if (Exit.isFailure(exit)) throw new DeleteFailed(text(causeTextOf(exit.cause)))
          toast({ tone: "success", icon: Trash2, title: t("delete.done", { label }) })
          navigate(LIST)
        }}
      />
    </>
  )
}

/** A file of my events' folder that is not one: why, with Claude beside it to fix it. */
const Broken = ({ entry }: { readonly entry: CustomEventEntry }) => {
  const t = useT(EventsWebMessages)
  const breadcrumb = useEventBreadcrumb()
  const dock = useEventDock({ _tag: "Event", name: entry.name }, false)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={entry.name}
          documentTitle={entry.name}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          description={t("editor.broken")}
        />
      }
    >
      <BrokenEvent
        issues={entry.issues}
        file={entry.file}
        action={<DeleteButton entry={entry} />}
        failure={null}
      />
    </DockedPage>
  )
}

/** `/events/mine/:name`: an event of mine; `?claude=1` unfolds Claude beside it. */
const EventEditPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("events.editor"),
      event: pageField.reference(name),
    },
  })
  const t = useT(EventsWebMessages)
  const claude = useQuery().get("claude") === "1"
  const events = useAtomValue(myEventsAtom)
  const saved = useAtomValue(savedEventAtom)
  const all = Option.getOrNull(AsyncResult.value(events))
  if (all === null) {
    return AsyncResult.isFailure(events) ? <EventsFailed cause={events.cause} /> : <EventLoading />
  }
  const entry = all.find((one) => one.name === name)
  if (entry === undefined) {
    return saved === name && events.waiting ? (
      <EventLoading />
    ) : (
      <EventNotFound why="editor.missing" />
    )
  }
  if (entry.document === null) return <Broken entry={entry} />
  return (
    <EventForm
      key={name}
      initial={draftOfSaved(entry.document, name, entry.digest)}
      entry={entry}
      taken={new Set(all.map((one) => one.name).filter((one) => one !== name))}
      claude={claude}
      actions={
        <>
          <DeleteButton entry={entry} />
          <StartOnIt name={customEventName(name)} />
          <Button
            variant="secondary"
            icon={Copy}
            href={hrefOf(newRoute({ from: customEventName(name) }))}
          >
            {t("list.duplicate")}
          </Button>
        </>
      }
    />
  )
}

export default EventEditPage
