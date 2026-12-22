import { InputName } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, CodeField, Field, IconButton, Input } from "@daive/sdk/ui"
import { Schema } from "effect"
import { Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { CODE_SECONDS, type CodeStep, type Given } from "../../shared/document.ts"
import type { Known } from "../../shared/refs.ts"
import { TextWithValues } from "./GivenField.tsx"

interface CodeProps {
  readonly step: CodeStep
  readonly onChange: (step: CodeStep) => void
}

/** The code of a step, and how long it may run. */
export const CodeOf = ({ step, onChange }: CodeProps) => {
  const t = useT(WorkflowsMessages)
  return (
    <>
      <Field label={t("bench.code")} help={t("bench.codeHelp")}>
        {(ids) => (
          <CodeField
            id={ids.id}
            aria-describedby={ids.describedBy}
            language="ts"
            inputs={Object.keys(step.inputs ?? {})}
            minLines={10}
            value={step.code.join("\n")}
            onChange={(code) => onChange({ ...step, code: code.split("\n") })}
          />
        )}
      </Field>
      <Field label={t("bench.codeTimeout")} help={t("bench.codeTimeoutHelp")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            type="number"
            min={1}
            max={CODE_SECONDS}
            value={step.timeout ?? ""}
            onChange={(event) => {
              const { timeout: _timeout, ...rest } = step
              const seconds = Math.round(Number(event.target.value))
              onChange(
                event.target.value === "" || !Number.isFinite(seconds)
                  ? rest
                  : { ...rest, timeout: Math.min(CODE_SECONDS, Math.max(1, seconds)) },
              )
            }}
          />
        )}
      </Field>
    </>
  )
}

const isName = Schema.is(InputName)

/** A name no value has yet: `value`, `value_2`. */
const freeName = (taken: ReadonlyArray<string>): string => {
  if (!taken.includes("value")) return "value"
  for (let n = 2; ; n++) if (!taken.includes(`value_${n}`)) return `value_${n}`
}

/** What the code gets: values I name, each a text or what a step before gave. */
export const CodeInputs = ({
  step,
  known,
  onChange,
}: CodeProps & { readonly known: ReadonlyArray<Known> }) => {
  const t = useT(WorkflowsMessages)
  const entries = Object.entries(step.inputs ?? {})
  const set = (next: ReadonlyArray<readonly [string, Given]>) => {
    const { inputs: _inputs, ...rest } = step
    onChange(next.length === 0 ? rest : { ...rest, inputs: Object.fromEntries(next) })
  }
  const names = entries.map(([name]) => name)
  return (
    <div className="flex flex-col gap-4">
      {entries.map(([name, given], index) => (
        <div key={index} className="flex flex-col gap-2">
          <div className="flex items-start gap-1">
            <NameInput
              name={name}
              taken={names}
              onChange={(next) =>
                set(entries.map((one, at) => (at === index ? [next, one[1]] : one)))
              }
            />
            <IconButton
              icon={Trash2}
              size="sm"
              label={t("bench.codeRemove", { name })}
              onClick={() => set(entries.filter((_, at) => at !== index))}
            />
          </div>
          <TextWithValues
            label={t("bench.codeValue", { name })}
            value={typeof given === "string" ? given : JSON.stringify(given)}
            known={known}
            onChange={(value) =>
              set(entries.map((one, at) => (at === index ? [one[0], value] : one)))
            }
          />
        </div>
      ))}
      <span>
        <Button
          variant="ghost"
          size="sm"
          icon={Plus}
          onClick={() => set([...entries, [freeName(names), ""]])}
        >
          {t("bench.codeAdd")}
        </Button>
      </span>
    </div>
  )
}

/** A value's name, taken once it is one and free: what does not read yet stays as I type it. */
const NameInput = ({
  name,
  taken,
  onChange,
}: {
  readonly name: string
  readonly taken: ReadonlyArray<string>
  readonly onChange: (name: string) => void
}) => {
  const t = useT(WorkflowsMessages)
  const [typed, setTyped] = useState<string | null>(null)
  const wrong = typed !== null && typed !== name && (!isName(typed) || taken.includes(typed))
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <Input
        className="font-mono"
        aria-label={t("bench.codeName")}
        aria-invalid={wrong}
        value={typed ?? name}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => {
          if (typed !== null && typed !== name && !wrong) onChange(typed)
          if (!wrong) setTyped(null)
        }}
      />
      {wrong ? <p className="text-small text-danger">{t("bench.codeNameWrong")}</p> : null}
    </div>
  )
}
