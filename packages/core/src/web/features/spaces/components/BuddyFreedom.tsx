import {
  ALONE_PER_DAY,
  type Launchable,
  launchableFromSession,
  SPACE_LIMITS,
  type Space,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Popover, Select, Switch, toast } from "@daive/sdk/ui"
import { catalogValueAtom, failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { ShieldCheck, ShieldQuestion } from "lucide-react"
import { useState } from "react"
import { letAloneAtom, setBuddyAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { ActionTicks } from "./ActionTicks.tsx"

/** What I may pick as the cap of a day; the space's own is always among them. */
const CAPS: ReadonlyArray<number> = [1, 3, 5, ALONE_PER_DAY, 20, SPACE_LIMITS.alonePerDay]

/**
 * What Buddy may start without asking me, action by action, as I see each now; how many a day; and
 * whether news wakes it. Nothing is free at first.
 */
export const BuddyFreedom = ({ space }: { readonly space: Space }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const letAlone = useAtomSet(letAloneAtom, { mode: "promiseExit" })
  const setBuddy = useAtomSet(setBuddyAtom, { mode: "promiseExit" })
  const [busy, setBusy] = useState(false)
  const told = (failure: Text | null) => {
    if (failure !== null) toast({ tone: "danger", title: text(failure) })
  }
  const freed = new Map(space.alone.map((one) => [subjectKey(one.subject), one.digest] as const))
  // What Buddy can start, and what I let it start before, so that I can take it back.
  const launchables = (catalog?.launchables ?? []).filter(
    (one) =>
      launchableFromSession(one, catalog?.actionKinds ?? []) || freed.has(subjectKey(one.subject)),
  )
  const free = launchables.filter((one) => freed.get(subjectKey(one.subject)) === one.digest).length
  const set = async (launchable: Launchable, on: boolean) => {
    setBusy(true)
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
    setBusy(false)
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
          <p className="text-small text-secondary">{t("freedom.tools")}</p>
        </div>
        <ActionTicks
          launchables={launchables}
          freed={freed}
          busy={busy}
          onSet={(one, on) => void set(one, on)}
        />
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
