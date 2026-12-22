import type { MyScript } from "@daive/plugin-scripts/shared"
import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import { type InputSpec, literal, type TargetRef, type Value } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Field,
  type FieldDescriptor,
  Input,
  LogView,
  SchemaFields,
  Spinner,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  inputFieldsOf,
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
import { useEffect, useMemo, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import {
  describedParameter,
  mustGive,
  targetKindsOf,
  targetParameterOf,
} from "../../shared/modelView.ts"
import { parsedTargetsAtom } from "../data/atoms.ts"

/** The script's inputs as Claude is told of them: by their name, with the words it reads. */
const fieldsOf = (
  script: MyScript,
  parameters: ReadonlyArray<InputSpec>,
): ReadonlyArray<FieldDescriptor> =>
  inputFieldsOf(
    script.inputs.map((input) => {
      const shown = parameters.find((one) => one.name === input.name) ?? input
      return {
        ...shown,
        label: literal(shown.name),
        help: literal(describedParameter(shown)),
        required: mustGive(shown),
      }
    }),
  )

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
  const fields = useMemo(() => fieldsOf(script, parameters), [script, parameters])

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
      <SchemaFields
        fields={fields}
        values={values}
        onChange={(name, value) =>
          setValues(({ [name]: _gone, ...rest }) =>
            value == null || value === "" ? rest : { ...rest, [name]: value as Value },
          )
        }
      />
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
