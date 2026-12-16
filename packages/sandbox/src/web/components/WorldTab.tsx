import type { CueInfo } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  type FieldDescriptor,
  InlineNotice,
  ListSkeleton,
  SchemaFields,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf, matchPath, pluginRoute, routeOf, usePath } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { CircleCheck, Sparkles, Zap } from "lucide-react"
import { useId, useState } from "react"
import { cuesAtom, happenAtom } from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import {
  argsFromForm,
  argsFromJson,
  type CueFormIssue,
  type CueFormValues,
  controlOfArg,
  initialValues,
  UNSET,
} from "../model/cueForm.ts"
import { cuesByPage } from "../model/cues.ts"

/**
 * "World": what can happen in the made-up world, the cues of the page shown first, each with the
 * form of its arguments and "Happen".
 */
export const WorldTab = () => {
  const t = useT(DevtoolsWebMessages)
  const cues = useAtomValue(cuesAtom)
  const refresh = useAtomRefresh(cuesAtom)
  const route = routeOf(usePath())
  return (
    <AsyncContent
      state={loadableOf(cues)}
      skeleton={<ListSkeleton rows={3} />}
      isEmpty={(all) => all.length === 0}
      empty={
        <EmptyState
          size="section"
          icon={Sparkles}
          title={t("cuesEmpty")}
          description={t("cuesEmptyHelp")}
        />
      }
      errorTitle={t("cuesFailed")}
      onRetry={refresh}
    >
      {(all) => {
        const { here, others } = cuesByPage(
          all,
          (cue, pattern) => matchPath(pluginRoute(cue.plugin, pattern), route) !== null,
        )
        return (
          <div className="flex flex-col gap-6">
            {here.length === 0 ? null : <CueSection title={t("cuesHere")} cues={here} />}
            <CueSection title={here.length === 0 ? t("cuesAll") : t("cuesOthers")} cues={others} />
          </div>
        )
      }}
    </AsyncContent>
  )
}

const CueSection = ({
  title,
  cues,
}: {
  readonly title: string
  readonly cues: ReadonlyArray<CueInfo>
}) => {
  const id = useId()
  if (cues.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-semibold text-primary text-small">
        {title}
      </h3>
      <ul className="flex flex-col gap-2">
        {cues.map((cue) => (
          <li key={cue.id}>
            <CueCard cue={cue} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One cue: its id, what it does, its arguments, "Happen" and what came of it. */
const CueCard = ({ cue }: { readonly cue: CueInfo }) => {
  const t = useT(DevtoolsWebMessages)
  const happen = useAtomSet(happenAtom, { mode: "promiseExit" })
  const args = cue.args ?? []
  const [values, setValues] = useState<CueFormValues>(() => initialValues(args))
  const [json, setJson] = useState("")
  const [issues, setIssues] = useState<Readonly<Record<string, CueFormIssue>>>({})
  const [pending, setPending] = useState(false)
  const [outcome, setOutcome] = useState<
    { readonly ok: true } | { readonly ok: false; readonly text: Text } | null
  >(null)
  const free = cue.takesArgs && cue.args === undefined

  const submit = async () => {
    let sent: unknown
    if (free) {
      const read = argsFromJson(json)
      if (!read.ok) {
        setIssues({ json: "notJson" })
        return
      }
      sent = read.args
    } else if (cue.takesArgs) {
      const read = argsFromForm(args, values)
      if (!read.ok) {
        setIssues(read.issues)
        return
      }
      sent = read.args
    }
    setIssues({})
    setPending(true)
    setOutcome(null)
    const exit = await happen({
      payload: sent === undefined ? { cue: cue.id } : { cue: cue.id, args: sent },
    })
    setPending(false)
    const failure = failureTextOf(exit)
    setOutcome(
      Exit.isSuccess(exit) || failure === null ? { ok: true } : { ok: false, text: failure },
    )
  }

  const fields: ReadonlyArray<FieldDescriptor> = args.map((arg) => {
    const base = {
      name: arg.name,
      label: arg.name,
      required: arg.required,
      ...(arg.description === undefined ? {} : { help: arg.description }),
    }
    switch (controlOfArg(arg)) {
      case "number":
        return { ...base, kind: "number", ...(arg.kind === "integer" ? { step: 1 } : {}) }
      case "toggle":
        return { ...base, kind: "toggle" }
      case "select":
        return {
          ...base,
          kind: "select",
          options: [
            ...(arg.required ? [] : [{ value: UNSET, label: t("unset") }]),
            ...(arg.kind === "boolean"
              ? [
                  { value: "true", label: t("yes") },
                  { value: "false", label: t("no") },
                ]
              : (arg.choices ?? []).map((choice, index) => ({
                  value: String(index),
                  label: String(choice),
                }))),
          ],
        }
      case "json":
        return { ...base, kind: "multiline", rows: 2 }
      default:
        return { ...base, kind: "text" }
    }
  })

  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-default bg-surface p-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-mono-sm text-primary">{cue.id}</p>
          <p className="text-secondary text-small">
            <TextView text={cue.description} />
          </p>
        </div>
        <Button
          type="submit"
          size="sm"
          icon={Zap}
          pending={pending}
          aria-label={t("happenCue", { cue: cue.id })}
        >
          {t("happen")}
        </Button>
      </div>
      {free ? (
        <SchemaFields
          fields={[
            {
              name: "json",
              label: t("argsJson"),
              help: t("argsJsonHelp"),
              required: false,
              kind: "multiline",
              rows: 2,
            },
          ]}
          values={{ json }}
          onChange={(_, value) => setJson(typeof value === "string" ? value : "")}
          issues={issues.json === undefined ? {} : { json: t(issues.json) }}
        />
      ) : fields.length === 0 ? null : (
        <SchemaFields
          fields={fields}
          values={values}
          onChange={(name, value) => setValues((previous) => ({ ...previous, [name]: value }))}
          issues={Object.fromEntries(
            Object.entries(issues).map(([name, issue]) => [name, t(issue)]),
          )}
        />
      )}
      {outcome === null ? null : outcome.ok ? (
        <p role="status" className="flex items-center gap-1.5 text-secondary text-small">
          <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
          {t("happened", { cue: cue.id })}
        </p>
      ) : (
        <div role="alert">
          <InlineNotice tone="danger">
            <TextView text={outcome.text} />
          </InlineNotice>
        </div>
      )}
    </form>
  )
}
