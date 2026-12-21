import { CLOCK_DUE_EVENT, type EventKind, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, EventPicker, IssueList } from "@daive/sdk/ui"
import { EventConditions, useEventGroups, useEventWords } from "@daive/sdk/web"
import { Clock, TriangleAlert } from "lucide-react"
import { AutomationsWebMessages } from "../messages.ts"
import { type Editing, withEventNames, withEventWhere, withoutEvent } from "../model/editor.ts"

/**
 * "When": the kinds of event it fires on, picked among every kind Daive knows, then the
 * conditions each holds its data to.
 */
export const EventsSection = ({
  editing,
  setEditing,
  kinds,
  failed,
  issues,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  /** The kinds Daive knows; `null` while they are read. */
  readonly kinds: ReadonlyArray<EventKind> | null
  readonly failed: boolean
  /** The issues shown at the section. */
  readonly issues: ReadonlyArray<Text>
}) => {
  const t = useT(AutomationsWebMessages)
  // A due time is never offered: only a scheduled rule matches one. A rule saved on it still reads.
  const groups = useEventGroups(
    kinds === null ? null : kinds.filter((kind) => kind.name !== CLOCK_DUE_EVENT),
  )
  const wordsOf = useEventWords(kinds)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          {t("events.failed")}
        </Banner>
      ) : null}
      <EventPicker
        aria-label={t("events.picker")}
        groups={groups}
        selected={editing.events.map((event) => event.name)}
        onChange={(names) => setEditing(withEventNames(editing, names))}
        loading={kinds === null && !failed}
        invalid={issues.length > 0}
      />
      {editing.events.length === 0 || kinds === null ? null : (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-col">
            <h4 className="text-small font-semibold text-primary">{t("events.conditions")}</h4>
            <p className="text-small text-secondary">{t("events.conditionsHelp")}</p>
          </div>
          <ul className="flex min-w-0 flex-col gap-2">
            {editing.events.map((event) => (
              <EventConditions
                key={event.name}
                name={event.name}
                words={wordsOf(event.name)}
                where={event.where}
                onChange={(where) => setEditing(withEventWhere(editing, event.name, where))}
                onRemove={() => setEditing(withoutEvent(editing, event.name))}
              />
            ))}
          </ul>
        </div>
      )}
      <IssueList issues={issues.map((issue, index) => <TextView key={index} text={issue} />)} />
      <p className="flex items-start gap-1.5 text-small text-tertiary">
        <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("events.since")}
      </p>
    </div>
  )
}
