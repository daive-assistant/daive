import type { Value } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { FormActionBar, Input, PreferenceCard, PreferenceRow } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useEffect, useId, useState } from "react"
import { setPreferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"

/**
 * A whole number of my preferences, saved with the bar under the form: how long a request waits
 * for me before it parks.
 */
export const WholeNumber = ({
  saved: savedValue,
  parse,
  patchOf,
  title,
  help,
  invalidText,
  unit,
}: {
  readonly saved: number
  readonly parse: (typed: string) => number | null
  readonly patchOf: (value: number) => Readonly<Record<string, Value>>
  readonly title: string
  readonly help: string
  readonly invalidText: string
  readonly unit: string
}) => {
  const t = useT(SettingsWebMessages)
  const id = useId()
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const saved = String(savedValue)
  const [typed, setTyped] = useState(saved)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // Saved elsewhere (another tab): the field follows while I have not changed it.
  const [base, setBase] = useState(saved)
  useEffect(() => {
    if (saved === base) return
    if (typed === base) setTyped(saved)
    setBase(saved)
  }, [saved, base, typed])
  const value = parse(typed)
  const dirty = typed.trim() !== saved
  const invalid = dirty && value === null
  const submit = async () => {
    if (value === null) return
    setPending(true)
    const exit = await save({ payload: { patch: patchOf(value) } })
    setPending(false)
    setFailed(Exit.isFailure(exit))
    if (Exit.isSuccess(exit)) setTyped(String(value))
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <PreferenceCard>
        <PreferenceRow
          title={<label htmlFor={id}>{title}</label>}
          description={
            <span id={`${id}-help`}>
              {invalid ? <span className="text-danger">{invalidText}</span> : help}
            </span>
          }
          control={
            <Input
              id={id}
              inputMode="numeric"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              invalid={invalid}
              aria-describedby={`${id}-help`}
              trailing={<span className="text-small text-tertiary">{unit}</span>}
              className="w-32"
            />
          }
        />
      </PreferenceCard>
      {/* Only while the number typed is not saved (the selects above save as they change). */}
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setTyped(saved)
          setFailed(false)
        }}
        disabledReason={invalid ? invalidText : undefined}
        error={failed ? t("preferenceFailed") : undefined}
      />
    </form>
  )
}
