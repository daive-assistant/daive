import {
  customEventName,
  type DaiveEvent,
  type FieldType,
  isRecordType,
  type RecordType,
  sampleValueOf,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  CodeBlock,
  KindIcon,
  PreviewCard,
  RelativeTime,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  automationsAtom,
  causeTextOf,
  eventTypeWordOf,
  hrefOf,
  useEventTypeWords,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { History, Link2, Radio, Zap } from "lucide-react"
import { type ReactNode, useState } from "react"
import { newRuleRouteOn } from "../../automations/index.ts"
import { lastEventsAtom } from "../data/events.ts"
import { EventsWebMessages } from "../messages.ts"
import { rulesOn } from "../model/list.ts"

/** The icon of an event: mine, or one Daive or a plugin records. */
export const EventIcon = ({
  mine,
  size = 32,
}: {
  readonly mine: boolean
  readonly size?: 24 | 32 | 36 | undefined
}) => <KindIcon icon={Radio} tint={mine ? "violet" : "sky"} size={size} label="" />

const GLANCE = 5

/** The first fields of an event with their types, and how many are left out. */
export const FieldsGlance = ({ data }: { readonly data: RecordType }) => {
  const t = useT(EventsWebMessages)
  const words = useEventTypeWords()
  const fields = Object.entries(data.record)
  if (fields.length === 0) {
    return <span className="text-caption text-tertiary">{t("list.noField")}</span>
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {fields.slice(0, GLANCE).map(([name, type]) => (
        <span
          key={name}
          className="inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-md bg-sunken px-1.5 py-0.5"
        >
          <code className="truncate font-mono text-mono-sm text-primary">{name}</code>
          <span className="shrink-0 text-caption text-tertiary">
            {words(eventTypeWordOf(type))}
          </span>
        </span>
      ))}
      {fields.length <= GLANCE ? null : (
        <span className="px-1 text-caption text-tertiary">
          {t("list.more", { count: fields.length - GLANCE })}
        </span>
      )}
    </span>
  )
}

/** The automations that start on the event `name` (whole), mine and the plugins'. */
export const useRulesOn = (name: string) => {
  const automations = useAtomValue(automationsAtom)
  return AsyncResult.isSuccess(automations) ? rulesOn(automations.value.rules, name) : []
}

/** « Start an action on it »: a new automation, the event already picked. */
export const StartOnIt = ({ name }: { readonly name: string }) => {
  const t = useT(EventsWebMessages)
  return (
    <Button variant="secondary" icon={Zap} href={hrefOf(newRuleRouteOn(name))}>
      {t("uses.start")}
    </Button>
  )
}

/** The automations that start on it, each a link to where I edit it. */
export const UsedBy = ({ name }: { readonly name: string }) => {
  const t = useT(EventsWebMessages)
  const rules = useRulesOn(name)
  return (
    <PreviewCard title={t("uses.title")} icon={Link2}>
      {rules.length === 0 ? (
        <p className="text-small text-secondary">{t("uses.none")}</p>
      ) : (
        <ul className="-mx-2 flex flex-col" data-testid="event-uses">
          {rules.map((rule) => {
            const href =
              rule.owner === "core"
                ? `/automations/${encodeURIComponent(rule.id)}`
                : (rule.editor ?? "/automations")
            return (
              <li key={`${rule.owner}/${rule.id}`}>
                <a
                  href={hrefOf(href)}
                  className="flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <KindIcon icon={Zap} tint="violet" size={24} label="" />
                  <span className="min-w-0 flex-1 truncate text-small font-medium text-primary">
                    {rule.name.trim() || rule.id}
                  </span>
                  {rule.enabled ? null : (
                    <span className="shrink-0 text-caption text-tertiary">{t("uses.off")}</span>
                  )}
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </PreviewCard>
  )
}

const Recorded = ({ event }: { readonly event: DaiveEvent }) => {
  const t = useT(EventsWebMessages)
  const { source } = event
  const label = source.label ?? t("last.see")
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-baseline justify-between gap-2 text-caption text-tertiary">
        <RelativeTime at={event.at} />
        {source.href === undefined ? null : (
          <a href={hrefOf(source.href)} className="min-w-0 truncate text-link hover:underline">
            {label}
          </a>
        )}
      </span>
      {Object.keys(event.data).length === 0 ? null : (
        <code className="font-mono text-mono-sm break-words text-secondary">
          {Object.entries(event.data)
            .map(([name, value]) => `${name}: ${JSON.stringify(value)}`)
            .join(", ")}
        </code>
      )}
    </li>
  )
}

/** The last times it was recorded, with what each said and where it came from. */
export const LastRecorded = ({ name }: { readonly name: string }) => {
  const t = useT(EventsWebMessages)
  const view = useAtomValue(lastEventsAtom(name))
  return (
    <PreviewCard title={t("last.title")} icon={History}>
      {AsyncResult.isFailure(view) ? (
        <p className="text-small text-danger">
          <TextView text={causeTextOf(view.cause)} />
        </p>
      ) : !AsyncResult.isSuccess(view) ? null : view.value.events.length === 0 ? (
        <p className="text-small text-secondary">{t("last.none")}</p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="event-last">
          {view.value.events.map((event) => (
            <Recorded key={event.id} event={event} />
          ))}
        </ul>
      )}
    </PreviewCard>
  )
}

const WAYS = ["script", "workflow", "claude"] as const

/** The ways to record it, the call written with an example of its data. */
export const HowToRecord = ({
  name,
  data,
}: {
  readonly name: string
  readonly data: FieldType
}) => {
  const t = useT(EventsWebMessages)
  const [way, setWay] = useState<(typeof WAYS)[number]>("script")
  if (name === "") return null
  const sample =
    isRecordType(data) && Object.keys(data.record).length > 0
      ? `, ${JSON.stringify(sampleValueOf(data), null, 2)}`
      : ""
  return (
    <PreviewCard title={t("record.title")} icon={Radio}>
      <div className="flex min-w-0 flex-col gap-3" data-testid="event-record">
        <SegmentedControl
          size="sm"
          aria-label={t("record.from")}
          value={way}
          onChange={setWay}
          options={WAYS.map((one) => ({ value: one, label: t(`record.${one}`) }))}
        />
        <p className="text-small text-secondary">
          {t(`record.${way}Help`, { name: customEventName(name) })}
        </p>
        {way !== "script" ? null : (
          <CodeBlock
            language="ts"
            code={`import { recordEvent } from "daive:core"\n\nawait recordEvent("${name}"${sample})`}
          />
        )}
      </div>
    </PreviewCard>
  )
}

/** What I edit or read, and beside it (under it when there is no room) how it is used. */
export const EventColumns = ({
  children,
  aside,
}: {
  readonly children: ReactNode
  readonly aside: ReactNode
}) => (
  <div className="grid min-w-0 items-start gap-6 @[900px]:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
    <div className="flex min-w-0 flex-col gap-5">{children}</div>
    <aside className="flex min-w-0 flex-col gap-5 @[900px]:sticky @[900px]:top-0">{aside}</aside>
  </div>
)
