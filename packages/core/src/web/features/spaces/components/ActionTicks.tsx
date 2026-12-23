import { type Launchable, subjectKey } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Button, Checkbox, SearchField } from "@daive/sdk/ui"
import { useSubjectLook } from "@daive/sdk/web"
import { useState } from "react"
import { SpacesWebMessages } from "../messages.ts"

/** Above this many actions, a field finds one. */
const SEARCHED_FROM = 8

/**
 * My actions, each ticked when Buddy may start it alone: as I saw it (`freed`, by `subjectKey`,
 * the digest it had). One that changed since is not ticked, and says so. `suggested`: those Claude
 * proposes, said beside them and never ticked for me.
 */
export const ActionTicks = ({
  launchables,
  freed,
  suggested,
  busy = false,
  onSet,
}: {
  readonly launchables: ReadonlyArray<Launchable>
  readonly freed: ReadonlyMap<string, string>
  readonly suggested?: ReadonlyArray<string>
  readonly busy?: boolean
  readonly onSet: (launchable: Launchable, on: boolean) => void
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const lookOf = useSubjectLook()
  const [words, setWords] = useState("")
  // Those I ticked first, in the order they had as it opened: ticking one moves nothing.
  const [first] = useState(() => new Set(freed.keys()))
  const rank = (one: Launchable) => {
    const key = subjectKey(one.subject)
    return first.has(key) || suggested?.includes(key) === true ? 0 : 1
  }
  const shown = launchables
    .filter((one) => text(one.label).toLowerCase().includes(words.trim().toLowerCase()))
    .toSorted((a, b) => rank(a) - rank(b))
  if (launchables.length === 0) {
    return <p className="text-small text-tertiary">{t("freedom.noActions")}</p>
  }
  return (
    <div className="flex flex-col gap-2">
      {launchables.length > SEARCHED_FROM ? (
        <SearchField
          size="sm"
          value={words}
          onChange={setWords}
          placeholder={t("freedom.search")}
        />
      ) : null}
      <ul className="-mx-1.5 flex max-h-[40vh] flex-col gap-0.5 overflow-y-auto">
        {shown.map((one) => {
          const key = subjectKey(one.subject)
          const digest = freed.get(key)
          const changed = digest !== undefined && digest !== one.digest
          const Icon = lookOf(one.subject).icon
          return (
            <li
              key={key}
              className="flex items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-hover"
            >
              <Checkbox
                className="min-w-0 flex-1"
                checked={digest === one.digest}
                disabled={busy}
                onChange={(on) => onSet(one, on)}
                label={
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    <span className="truncate">
                      <TextView text={one.label} />
                    </span>
                  </span>
                }
                description={
                  changed ? <span className="text-waiting">{t("freedom.changed")}</span> : undefined
                }
              />
              {suggested?.includes(key) === true ? (
                <Badge tone="info">{t("freedom.suggested")}</Badge>
              ) : null}
              {changed ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSet(one, true)}>
                  {t("freedom.again")}
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
