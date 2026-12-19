import type { LatePolicy } from "../../contracts/index.ts"
import { useT } from "../../i18n/react.tsx"
import { Select } from "../../ui/index.ts"
import { SdkWebMessages } from "../messages.ts"
import { LATE_CHOICES, type LateChoice, lateChoiceOf, latePolicyOf } from "./whenModel.ts"

/** A policy the field does not offer, kept as it is: a plugin's own `within`. */
const CUSTOM = "custom"

export interface LateFieldProps {
  readonly value: LatePolicy
  readonly onChange: (next: LatePolicy) => void
  readonly id?: string | undefined
  readonly "aria-describedby"?: string | undefined
}

/** "If missed": what to do with a time Daive could not keep, its machine asleep or Daive off. */
export const LateField = ({ value, onChange, id, ...rest }: LateFieldProps) => {
  const t = useT(SdkWebMessages)
  const chosen = lateChoiceOf(value)
  const options = [
    ...LATE_CHOICES.map((choice) => ({ value: choice as string, label: t(`late.${choice}`) })),
    ...(chosen === null
      ? [{ value: CUSTOM, label: t("late.custom", { minutes: value.within ?? 0 }) }]
      : []),
  ]
  return (
    <Select<string>
      id={id}
      aria-label={t("late.label")}
      aria-describedby={rest["aria-describedby"]}
      className="w-80"
      value={chosen ?? CUSTOM}
      options={options}
      onChange={(choice) => {
        if (choice !== CUSTOM) onChange(latePolicyOf(choice as LateChoice))
      }}
    />
  )
}

/** The words of a policy, as the field says it. */
export const useLateWords = (): ((policy: LatePolicy) => string) => {
  const t = useT(SdkWebMessages)
  return (policy) => {
    const chosen = lateChoiceOf(policy)
    return chosen === null ? t("late.custom", { minutes: policy.within ?? 0 }) : t(`late.${chosen}`)
  }
}
