import type { MyScript } from "@daive/plugin-scripts/shared"
import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import {
  type InputSpec,
  isListType,
  isRecordType,
  type TargetRef,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Field,
  Input,
  LogView,
  Select,
  Spinner,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  LaunchButton,
  OutputFields,
  RunWaits,
  runAtom,
  runMarkOf,
  StateMark,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Ban, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import {
  describedParameter,
  mustGive,
  targetKindsOf,
  targetParameterOf,
} from "../../shared/modelView.ts"
import { parsedTargetsAtom } from "../data/atoms.ts"
import { typeLabelOf } from "../model/tools.ts"

const UNSET = "\u0000unset"

/** One value, its control by its type: text, a number, a switch, a choice, else JSON. */
const ValueField = ({
  input,
  value,
  onChange,
}: {
  readonly input: InputSpec
  readonly value: Value | undefined
  readonly onChange: (value: Value | undefined) => void
}) => {
  const t = useT(ToolsMessages)
  const [invalid, setInvalid] = useState(false)
  const { type } = input
  const must = mustGive(input)
  const typed = (text: string) => onChange(text === "" ? undefined : text)
  return (
    <Field
      label={<code className="font-mono text-mono-sm text-primary">{input.name}</code>}
      labelAside={
        <code className="font-mono text-mono-sm text-code-type">{typeLabelOf(type)}</code>
      }
      help={describedParameter(input)}
      error={invalid ? t("try.jsonInvalid") : undefined}
      required={must}
    >
      {(ids) => {
        if (isListType(type) || isRecordType(type)) {
          return (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              autosize={{ minRows: 2, maxRows: 8 }}
              defaultValue={value === undefined ? "" : JSON.stringify(value)}
              invalid={invalid}
              onChange={(event) => {
                const text = event.target.value.trim()
                try {
                  onChange(text === "" ? undefined : (JSON.parse(text) as Value))
                  setInvalid(false)
                } catch {
                  onChange(undefined)
                  setInvalid(true)
                }
              }}
            />
          )
        }
        if (typeof type === "object" && "choice" in type) {
          return (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={typeof value === "string" ? value : UNSET}
              options={[
                { value: UNSET, label: t("try.unset") },
                ...type.choice.map((one) => ({ value: one, label: one })),
              ]}
              onChange={(next) => onChange(next === UNSET ? undefined : next)}
            />
          )
        }
        if (type === "boolean") {
          return (
            <Switch
              id={ids.id}
              label={input.name}
              labelHidden
              checked={value === true}
              onChange={onChange}
            />
          )
        }
        if (type === "number") {
          return (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              type="number"
              value={typeof value === "number" ? String(value) : ""}
              onChange={(event) =>
                onChange(event.target.value === "" ? undefined : Number(event.target.value))
              }
            />
          )
        }
        if (type === "text" || type === "markdown") {
          return (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              autosize={{ minRows: 2, maxRows: 8 }}
              value={typeof value === "string" ? value : ""}
              onChange={(event) => typed(event.target.value)}
            />
          )
        }
        return (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => typed(event.target.value)}
          />
        )
      }}
    </Field>
  )
}

/** How a try goes: what it asks me, then how it ended, with what it gave back. */
const TryRun = ({ id, script }: { readonly id: string; readonly script: MyScript }) => {
  const t = useT(ToolsMessages)
  const run = useAtomValue(runAtom(id))
  if (AsyncResult.isFailure(run)) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        <span className="font-medium">{t("try.lost")}</span>{" "}
        <TextView text={causeTextOf(run.cause)} />
      </Banner>
    )
  }
  const value = AsyncResult.isSuccess(run) ? run.value : null
  if (value === null) {
    return (
      <p className="flex items-center gap-2 text-small text-secondary">
        <Spinner size={14} />
        {t("try.running")}
      </p>
    )
  }
  const failed = value.status === "failed" || value.status === "interrupted"
  return (
    <div className="flex flex-col gap-3" data-testid="tools-try-run">
      <div className="flex items-center justify-between gap-2">
        <StateMark {...runMarkOf(value)} />
        <Button variant="ghost" size="sm" icon={ArrowUpRight} href={hrefOf(`/runs/${id}`)}>
          {t("try.openRun")}
        </Button>
      </div>
      <RunWaits run={id} compact />
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          <span className="font-medium">
            {t(value.status === "failed" ? "try.failed" : "try.interrupted")}
          </span>
          {value.error === null ? null : (
            <span className="block break-words whitespace-pre-wrap">
              <TextView text={value.error} />
            </span>
          )}
        </Banner>
      ) : value.status === "cancelled" ? (
        <Banner tone="neutral" icon={Ban}>
          {t("try.stopped")}
        </Banner>
      ) : value.status === "succeeded" ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-caption font-medium tracking-wide text-tertiary uppercase">
            {t("try.answer")}
          </h3>
          {script.outputs.length === 0 ? (
            <LogView text="" empty={t("try.noOutput")} />
          ) : (
            <OutputFields specs={script.outputs} outputs={value.outputs} />
          )}
        </div>
      ) : null}
    </div>
  )
}

/** The first values: each input's default. */
const firstValues = (script: MyScript): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    script.inputs.flatMap((input) =>
      (input.default ?? null) === null ? [] : [[input.name, input.default as Value]],
    ),
  )

/**
 * « Try it »: the values as Claude would give them, then a real run of the script, launched by me
 * through the core's own launch; what it asks and what it gives back show here.
 */
export const TryPanel = ({
  script,
  parameters,
}: {
  readonly script: MyScript
  readonly parameters: ReadonlyArray<InputSpec>
}) => {
  const t = useT(ToolsMessages)
  const [values, setValues] = useState(() => firstValues(script))
  const [typed, setTyped] = useState("")
  const [reference, setReference] = useState("")
  const [run, setRun] = useState<string | null>(null)

  // Looked for once I stop typing.
  useEffect(() => {
    const timer = setTimeout(() => setReference(typed.trim()), 300)
    return () => clearTimeout(timer)
  }, [typed])

  const target = targetParameterOf(script)
  const kinds = targetKindsOf(script)
  const parsed = useAtomValue(parsedTargetsAtom(target === null ? "" : reference))
  const found = AsyncResult.isSuccess(parsed)
    ? parsed.value.filter(({ ref }) => kinds.includes("*") || kinds.includes(ref.kind))
    : []
  const looking =
    typed.trim() !== "" && (reference !== typed.trim() || AsyncResult.isInitial(parsed))
  const [one] = found
  const chosen: TargetRef | null =
    typed.trim() === "" || looking || found.length !== 1 ? null : (one?.ref ?? null)
  const spec = parameters.find((input) => input.name === target)
  const needsTarget = spec !== undefined && mustGive(spec)
  const missing = needsTarget && chosen === null
  const unknown = typed.trim() !== "" && !looking && chosen === null

  return (
    <div className="flex flex-col gap-4" data-testid="tools-try">
      <p className="text-small text-secondary">{t("try.help")}</p>
      {target === null && script.inputs.length === 0 ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          {target === null ? null : (
            <Field
              label={<code className="font-mono text-mono-sm text-primary">{target}</code>}
              labelAside={
                <code className="font-mono text-mono-sm text-code-type">{kinds.join(" | ")}</code>
              }
              help={
                looking
                  ? t("try.looking")
                  : chosen !== null && one !== undefined
                    ? `${one.label}${one.title === undefined ? "" : ` · ${one.title}`}`
                    : t("try.targetHelp")
              }
              error={unknown ? t("try.targetNone") : undefined}
              required={needsTarget}
            >
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={typed}
                  invalid={unknown}
                  onChange={(event) => setTyped(event.target.value)}
                />
              )}
            </Field>
          )}
          {script.inputs.map((input) => (
            <ValueField
              key={input.name}
              input={parameters.find((shown) => shown.name === input.name) ?? input}
              value={values[input.name]}
              onChange={(value) =>
                setValues(({ [input.name]: _gone, ...rest }) =>
                  value === undefined ? rest : { ...rest, [input.name]: value },
                )
              }
            />
          ))}
        </div>
      )}
      <div>
        {missing ? (
          <Button variant="secondary" disabledReason={t("try.targetNeeded")}>
            {t("try.run")}
          </Button>
        ) : (
          <LaunchButton
            label={ToolsMessages.text("try.run")}
            input={{
              targets: chosen === null ? [] : [chosen],
              subject: { kind: SCRIPT_KIND, name: script.name },
              prefill: { inputs: values },
              after: "stay",
              onLaunched: setRun,
            }}
          />
        )}
      </div>
      {run === null ? null : <TryRun key={run} id={run} script={script} />}
    </div>
  )
}
