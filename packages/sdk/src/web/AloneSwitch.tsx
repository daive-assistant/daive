import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Predicate } from "effect"
import { Hand, Zap } from "lucide-react"
import { useId, useState } from "react"
import { type RuleMode, type RuleView, ruleKeyOf, seenOf, type Text } from "../contracts/index.ts"
import { TextView, useT } from "../i18n/react.tsx"
import { RadioGroup, Skeleton, Spinner, toast } from "../ui/index.ts"
import { ruleViewAtom } from "./automations.ts"
import { causeTextOf, DaiveClient } from "./client.ts"
import { SdkWebMessages } from "./messages.ts"
import { SightChanges } from "./SightChanges.tsx"
import { SightView } from "./SightView.tsx"

/** My yes to a rule starting alone, on what I saw: only `AloneSwitch` sends it. */
const allowAloneAtom = DaiveClient.mutation("AllowAlone")
/** The rule asks me first again. */
const askFirstAtom = DaiveClient.mutation("AskFirst")

/**
 * How a rule starts now, as its choice shows it: alone only while it does; a dry run, neither card
 * (choosing one is going live so).
 */
const startOf = (rule: RuleView): RuleMode =>
  rule.standing === "alone" ? "alone" : rule.standing === "shadow" ? "shadow" : "ask"

/** The name of a rule as shown: its id when it has none. */
const nameOf = (rule: RuleView): string => (rule.name.trim() === "" ? rule.id : rule.name)

/** While the rule is read: two cards and three lines, of their height. */
const Loading = () => (
  <div aria-hidden className="flex flex-col gap-3">
    <div className="grid grid-cols-2 gap-2">
      <Skeleton className="h-20 rounded-xl" />
      <Skeleton className="h-20 rounded-xl" />
    </div>
    <Skeleton className="h-3.5 w-4/5" />
    <Skeleton className="h-3.5 w-3/5" />
    <Skeleton className="h-3.5 w-2/5" />
  </div>
)

export interface AloneSwitchProps {
  /** Who saved the rule: a plugin's id, or `core` for one of mine. */
  readonly owner: string
  /** Its id in its owner. */
  readonly rule: string
}

/**
 * Whether the rule `rule` of `owner` starts alone, said by me on a plugin's page: two cards (Asks
 * me first, Alone), what would start alone drawn whole (`SightView`), and, when what I allowed
 * changed since, what changed (`SightChanges`). My yes carries the fingerprint of the very sight it
 * draws (`seenOf`), checked by the core: a plugin never says it, nor sends it itself. Nothing while
 * the plugin has not saved its rule; Alone cannot be chosen while its action is not known to Daive.
 * Arrows choose, as in any group of choices.
 */
export const AloneSwitch = ({ owner, rule }: AloneSwitchProps) => {
  const t = useT(SdkWebMessages)
  const titleId = useId()
  const view = useAtomValue(ruleViewAtom(ruleKeyOf({ owner, id: rule })))
  const allow = useAtomSet(allowAloneAtom, { mode: "promiseExit" })
  const ask = useAtomSet(askFirstAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<RuleMode | null>(null)
  const [refused, setRefused] = useState<Text | null>(null)
  const [told, setTold] = useState("")
  if (view === undefined) return <Loading />
  if (view === null) return null
  const sight = view.sight
  const chosen = pending ?? startOf(view)
  const choose = async (next: RuleMode) => {
    if (next === startOf(view) || pending !== null) return
    if (next === "alone" && sight === null) return
    setPending(next)
    setRefused(null)
    const exit =
      next === "alone" && sight !== null
        ? await allow({ payload: { owner, rule, seen: seenOf(sight) } })
        : await ask({ payload: { owner, rule } })
    setPending(null)
    if (Exit.isSuccess(exit)) {
      setTold(t(next === "alone" ? "alone.confirmed" : "alone.asksFirst", { rule: nameOf(view) }))
      return
    }
    // Refused: what I saw is read again, the choice comes back, and why is said under the cards.
    if (Predicate.isTagged(Cause.squash(exit.cause), "Refused")) setRefused(causeTextOf(exit.cause))
    else toast({ tone: "danger", title: t("alone.failed") })
  }
  const spinning = (mode: RuleMode) =>
    pending === mode ? <Spinner size={14} className="text-secondary" /> : undefined
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-3">
      <h3 id={titleId} className="text-body font-medium text-primary">
        {t("alone.title")}
      </h3>
      <RadioGroup<RuleMode>
        aria-labelledby={titleId}
        variant="cards"
        columns={2}
        value={chosen}
        disabled={pending !== null}
        onChange={(next) => void choose(next)}
        options={[
          {
            value: "ask",
            label: t("alone.ask"),
            description: t("alone.askHelp"),
            icon: Hand,
            aside: spinning("ask"),
          },
          {
            value: "alone",
            label: t("alone.alone"),
            description: t("alone.aloneHelp"),
            icon: Zap,
            aside: spinning("alone"),
            ...(sight === null ? { disabledReason: t("changes.actionGone") } : {}),
          },
        ]}
      />
      {refused === null ? null : (
        <p role="alert" className="text-small text-danger">
          <TextView text={refused} />
        </p>
      )}
      {view.allowed !== null && view.standing === "changed" ? (
        <SightChanges allowed={view.allowed} sight={sight} />
      ) : null}
      {sight === null ? null : <SightView sight={sight} />}
      <p aria-live="polite" className="sr-only">
        {told}
      </p>
    </section>
  )
}
