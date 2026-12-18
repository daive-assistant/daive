import type { Preferences } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  FormActionBar,
  GroupLabel,
  InlineStatus,
  type InlineStatusState,
  Input,
  PreferenceCard,
  PreferenceRow,
  Switch,
} from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useEffect, useId, useState } from "react"
import { setPreferencesAtom } from "../../settings/index.ts"
import { AutomationsWebMessages } from "../messages.ts"
import {
  automationsPatch,
  invalidLimitsOf,
  LIMITS,
  type LimitKey,
  limitsDirty,
  limitsOf,
  type TypedLimits,
  typedLimitsOf,
} from "../model/limits.ts"

/** The pause of every automation, applied at once: saved, or why not. */
export const usePause = (preferences: Preferences | null) => {
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const [state, setState] = useState<InlineStatusState>("idle")
  const [pending, setPending] = useState<boolean | null>(null)
  const set = async (paused: boolean): Promise<boolean> => {
    if (preferences === null) return false
    setPending(paused)
    setState("saving")
    const exit = await save({ payload: { patch: automationsPatch(preferences, { paused }) } })
    setPending(null)
    setState(
      Exit.isSuccess(exit)
        ? "saved"
        : { error: <TextView text={AutomationsWebMessages.text("limits.failed")} /> },
    )
    return Exit.isSuccess(exit)
  }
  return {
    paused: pending ?? preferences?.automations.paused ?? false,
    pending: pending !== null,
    state,
    set,
  }
}

const TITLES = {
  perRuleDay: "limits.perRuleDay",
  atOnce: "limits.atOnce",
  perRun: "limits.perRun",
  depth: "limits.depth",
  quotaYieldAt: "limits.quotaYieldAt",
} as const satisfies Record<LimitKey, string>

const HELPS = {
  perRuleDay: "limits.perRuleDayHelp",
  atOnce: "limits.atOnceHelp",
  perRun: "limits.perRunHelp",
  depth: "limits.depthHelp",
  quotaYieldAt: "limits.quotaYieldAtHelp",
} as const satisfies Record<LimitKey, string>

const UNITS = {
  perRuleDay: "limits.starts",
  atOnce: "limits.runs",
  perRun: "limits.starts",
  depth: "limits.inARow",
  quotaYieldAt: "limits.percent",
} as const satisfies Record<LimitKey, string>

/** The caps, typed in one form and saved together with the bar under it. */
const Caps = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(AutomationsWebMessages)
  const id = useId()
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const saved = typedLimitsOf(preferences.automations)
  const [typed, setTyped] = useState<TypedLimits>(saved)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // Saved elsewhere (another tab): the fields follow while I have not changed them.
  const savedKey = JSON.stringify(saved)
  const [base, setBase] = useState(savedKey)
  useEffect(() => {
    if (savedKey === base) return
    setTyped((now) => (JSON.stringify(now) === base ? (JSON.parse(savedKey) as TypedLimits) : now))
    setBase(savedKey)
  }, [savedKey, base])
  const dirty = limitsDirty(typed, preferences.automations)
  const invalid = new Set(invalidLimitsOf(typed))
  const values = limitsOf(typed)
  const submit = async () => {
    if (values === null) return
    setPending(true)
    const exit = await save({ payload: { patch: automationsPatch(preferences, values) } })
    setPending(false)
    setFailed(Exit.isFailure(exit))
  }
  const invalidText = (key: LimitKey) => {
    const bounds = LIMITS.find((limit) => limit.key === key)?.bounds
    return bounds === undefined ? "" : t("limits.invalid", { min: bounds.min, max: bounds.max })
  }
  const firstInvalid = LIMITS.find((limit) => invalid.has(limit.key))
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <PreferenceCard>
        {LIMITS.map(({ key }) => {
          const fieldId = `${id}-${key}`
          const wrong = invalid.has(key)
          return (
            <PreferenceRow
              key={key}
              title={<label htmlFor={fieldId}>{t(TITLES[key])}</label>}
              description={
                <span id={`${fieldId}-help`}>
                  {wrong ? <span className="text-danger">{invalidText(key)}</span> : t(HELPS[key])}
                </span>
              }
              control={
                <Input
                  id={fieldId}
                  inputMode="numeric"
                  value={typed[key]}
                  onChange={(event) => setTyped({ ...typed, [key]: event.target.value })}
                  invalid={wrong}
                  aria-describedby={`${fieldId}-help`}
                  trailing={<span className="text-small text-tertiary">{t(UNITS[key])}</span>}
                  className="w-36"
                />
              }
            />
          )
        })}
      </PreferenceCard>
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setTyped(saved)
          setFailed(false)
        }}
        disabledReason={firstInvalid === undefined ? undefined : invalidText(firstInvalid.key)}
        error={failed ? t("limits.failed") : undefined}
      />
    </form>
  )
}

/**
 * The limits of the automations, once my preferences are read: the pause, applied at once, then
 * the caps that hold a rule back from starting alone.
 */
export const AutomationLimits = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(AutomationsWebMessages)
  const pause = usePause(preferences)
  const pauseId = useId()
  const capsId = useId()
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2" aria-labelledby={pauseId}>
        <GroupLabel as="h2" id={pauseId} hint={t("limits.pauseHint")}>
          {t("limits.pauseTitle")}
        </GroupLabel>
        <PreferenceCard>
          <PreferenceRow
            title={t("limits.paused")}
            description={t("limits.pausedHelp")}
            control={
              <>
                <InlineStatus state={pause.state} />
                <Switch
                  checked={pause.paused}
                  onChange={(on) => void pause.set(on)}
                  label={t("limits.paused")}
                  labelHidden
                />
              </>
            }
          />
        </PreferenceCard>
      </section>
      <section className="flex flex-col gap-2" aria-labelledby={capsId}>
        <GroupLabel as="h2" id={capsId} hint={t("limits.capsHint")}>
          {t("limits.capsTitle")}
        </GroupLabel>
        <Caps preferences={preferences} />
      </section>
    </div>
  )
}
