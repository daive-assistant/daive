import {
  ALONE_PER_DAY,
  type Launchable,
  SPACE_LIMITS,
  type Space,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Checkbox, Popover, SearchField, Select, Switch, toast } from "@daive/sdk/ui"
import { catalogValueAtom, failureTextOf, useSubjectLook } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { ShieldCheck, ShieldQuestion } from "lucide-react"
import { useState } from "react"
import { letAloneAtom, setBuddyAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"

/** What I may pick as the cap of a day; the space's own is always among them. */
const CAPS: ReadonlyArray<number> = [1, 3, 5, ALONE_PER_DAY, 20, SPACE_LIMITS.alonePerDay]

/** Above this many actions, a field finds one. */
const SEARCHED_FROM = 8

/**
 * What Buddy may start without asking me, action by action, as I see each now; how many a day; and
 * whether news wakes it. Nothing is free at first.
 */
export const BuddyFreedom = ({ space }: { readonly space: Space }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const lookOf = useSubjectLook()
  const letAlone = useAtomSet(letAloneAtom, { mode: "promiseExit" })
  const setBuddy = useAtomSet(setBuddyAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState<string | null>(null)
  const [words, setWords] = useState("")
  const told = (failure: Text | null) => {
    if (failure !== null) toast({ tone: "danger", title: text(failure) })
  }
  const launchables = catalog?.launchables ?? []
  const freed = new Map(space.alone.map((one) => [subjectKey(one.subject), one.digest] as const))
  const free = launchables.filter((one) => freed.get(subjectKey(one.subject)) === one.digest).length
  const set = async (launchable: Launchable, on: boolean) => {
    setBusy(subjectKey(launchable.subject))
    told(
      failureTextOf(
        await letAlone({
          payload: {
            id: space.id,
            subject: launchable.subject,
            digest: on ? launchable.digest : null,
          },
        }),
      ),
    )
    setBusy(null)
  }
  const change = async (next: { readonly awake?: boolean; readonly alonePerDay?: number }) =>
    told(
      failureTextOf(
        await setBuddy({
          payload: {
            id: space.id,
            awake: next.awake ?? space.awake,
            alonePerDay: next.alonePerDay ?? space.alonePerDay,
          },
        }),
      ),
    )
  const caps = [...new Set([...CAPS, space.alonePerDay])].toSorted((a, b) => a - b)
  // Those I ticked first, in the order they had as it opened: ticking one moves nothing.
  const [first] = useState(() => new Set(freed.keys()))
  const shown = launchables
    .filter((one) => text(one.label).toLowerCase().includes(words.trim().toLowerCase()))
    .toSorted(
      (a, b) => Number(first.has(subjectKey(b.subject))) - Number(first.has(subjectKey(a.subject))),
    )
  return (
    <Popover
      align="end"
      aria-label={t("freedom")}
      className="w-96 max-w-[calc(100vw-2rem)]"
      trigger={
        <Button size="sm" variant="ghost" icon={free === 0 ? ShieldQuestion : ShieldCheck}>
          {free === 0 ? t("freedom.none") : t("freedom.count", { count: free })}
        </Button>
      }
    >
      <div className="flex flex-col gap-4 p-1">
        <div className="flex flex-col gap-1">
          <h3 className="text-body font-semibold text-primary">{t("freedom")}</h3>
          <p className="text-small text-secondary">{t("freedom.help")}</p>
        </div>
        {launchables.length === 0 ? (
          <p className="text-small text-tertiary">{t("freedom.noActions")}</p>
        ) : (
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
                      disabled={busy !== null}
                      onChange={(on) => void set(one, on)}
                      label={
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                          <span className="truncate">
                            <TextView text={one.label} />
                          </span>
                        </span>
                      }
                      description={
                        changed ? (
                          <span className="text-waiting">{t("freedom.changed")}</span>
                        ) : undefined
                      }
                    />
                    {changed ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void set(one, true)}
                      >
                        {t("freedom.again")}
                      </Button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-subtle pt-3">
          <span className="text-body text-primary">{t("freedom.perDay")}</span>
          <Select
            size="sm"
            aria-label={t("freedom.perDay")}
            value={String(space.alonePerDay)}
            onChange={(value) => void change({ alonePerDay: Number(value) })}
            options={caps.map((count) => ({
              value: String(count),
              label: t("freedom.perDayOf", { count }),
            }))}
          />
        </div>
        <Switch
          checked={space.awake}
          onChange={(awake) => void change({ awake })}
          label={t("freedom.awake")}
          description={t("freedom.awakeHelp")}
        />
      </div>
    </Popover>
  )
}
