import type { CueInfo, FakeWrite } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Disclosure,
  EmptyState,
  type FieldDescriptor,
  InlineNotice,
  ListSkeleton,
  SchemaFields,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf, matchPath, pluginRoute, routeOf, usePath } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { CircleCheck, Send, Sparkles, Zap } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { cuesAtom, fakeWritesAtom, happenAtom, WRITES_KEYS } from "../data/sandbox.ts"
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

/** How often the fake writes are read again while "World" is shown, besides after each cue. */
const WRITES_POLL_MS = 4000

/**
 * "World": what can happen in the made-up world, the cues of the page shown first, each with the
 * form of its arguments and "Happen"; below, the writes the fake remotes took, the latest first.
 */
export const WorldTab = () => (
  <div className="flex flex-col gap-6">
    <Cues />
    <FakeWrites />
  </div>
)

/** The cues, those of the page shown first. */
const Cues = () => {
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
      reactivityKeys: WRITES_KEYS,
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

/** The writes the fake remotes took, the latest first: read again after each cue and on a poll. */
const FakeWrites = () => {
  const t = useT(DevtoolsWebMessages)
  const writes = useAtomValue(fakeWritesAtom)
  const refresh = useAtomRefresh(fakeWritesAtom)
  const id = useId()
  useEffect(() => {
    const timer = setInterval(refresh, WRITES_POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div>
        <h3 id={id} className="font-semibold text-primary text-small">
          {t("writes")}
        </h3>
        <p className="text-secondary text-small">{t("writesHelp")}</p>
      </div>
      <AsyncContent
        state={loadableOf(writes)}
        skeleton={<ListSkeleton rows={2} />}
        isEmpty={(all) => all.length === 0}
        empty={<EmptyState size="inline" icon={Send} title={t("writesEmpty")} />}
        errorTitle={t("writesFailed")}
        onRetry={refresh}
      >
        {(all) => (
          <ul aria-labelledby={id} className="flex flex-col gap-2">
            {all.map((write, index) => (
              <li key={`${String(write.at)}-${String(index)}`}>
                <FakeWriteRow write={write} />
              </li>
            ))}
          </ul>
        )}
      </AsyncContent>
    </section>
  )
}

/** One fake write: its plugin, kind and row, when it was taken, and what was sent. */
const FakeWriteRow = ({ write }: { readonly write: FakeWrite }) => {
  const t = useT(DevtoolsWebMessages)
  const f = useFormatters()
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-default bg-surface p-3">
      <p className="flex items-baseline gap-2 text-small">
        <span className="min-w-0 flex-1 truncate font-mono text-mono-sm text-primary">
          {write.plugin} · {write.kind}
          {write.entity === undefined ? "" : ` · ${write.entity.kind}:${write.entity.id}`}
        </span>
        <time
          dateTime={new Date(write.at).toISOString()}
          title={f.dateTime(write.at)}
          className="shrink-0 text-tertiary"
        >
          {f.clock(write.at)}
        </time>
      </p>
      <Disclosure title={t("writeBody")}>
        <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-sunken p-2 font-mono text-mono-sm text-primary">
          {JSON.stringify(write.body, null, 2)}
        </pre>
      </Disclosure>
    </div>
  )
}
