import { pageField } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Card, CopyChip, PageHeader } from "@daive/sdk/ui"
import {
  DockedPage,
  eventKindsAtom,
  hrefOf,
  type PageProps,
  TypeOutline,
  usePageContext,
  usePluginName,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Copy } from "lucide-react"
import {
  EventColumns,
  EventIcon,
  LastRecorded,
  StartOnIt,
  UsedBy,
} from "../components/EventBits.tsx"
import {
  EventLoading,
  EventNotFound,
  EventsFailed,
  useEventBreadcrumb,
} from "../components/EventStates.tsx"
import { EventsWebMessages } from "../messages.ts"
import { newRoute } from "../model/addresses.ts"

/** `/events/from/:name`: an event Daive or a plugin records, to read; nobody else records it. */
const GivenEventPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("events.given"), event: pageField.reference(name) },
  })
  const t = useT(EventsWebMessages)
  const text = useText()
  const pluginName = usePluginName()
  const breadcrumb = useEventBreadcrumb()
  const kinds = useAtomValue(eventKindsAtom)
  if (AsyncResult.isInitial(kinds)) return <EventLoading />
  if (AsyncResult.isFailure(kinds)) return <EventsFailed cause={kinds.cause} />
  const kind = kinds.value.find((one) => one.name === name)
  if (kind === undefined) return <EventNotFound why="given.missing" />
  const title = text(kind.label)
  return (
    <DockedPage
      dock={null}
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          leading={<EventIcon mine={false} size={36} />}
          chips={<CopyChip value={name} label={t("given.copyName")} />}
          description={t("given.from", { plugin: pluginName(kind.owner) })}
          actions={
            <>
              <Button variant="ghost" icon={Copy} href={hrefOf(newRoute({ from: name }))}>
                {t("given.duplicate")}
              </Button>
              <StartOnIt name={name} />
            </>
          }
        />
      }
    >
      <EventColumns
        aside={
          <>
            <UsedBy name={name} />
            <LastRecorded name={name} />
          </>
        }
      >
        {kind.description === "" ? null : (
          <p className="max-w-prose text-body text-secondary">{kind.description}</p>
        )}
        <Card>
          <div className="flex min-w-0 flex-col gap-4">
            <h2 className="text-heading font-semibold text-primary">{t("given.data")}</h2>
            {Object.keys(kind.data.record).length === 0 ? (
              <p className="text-small text-secondary">{t("list.noField")}</p>
            ) : (
              <TypeOutline type={kind.data} />
            )}
          </div>
        </Card>
      </EventColumns>
    </DockedPage>
  )
}

export default GivenEventPage
