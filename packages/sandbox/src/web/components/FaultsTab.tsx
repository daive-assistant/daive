import {
  faultKeyOf,
  remoteFaultOf,
  type SandboxFault,
  type SandboxFaultInput,
  type SandboxFaultKey,
  SOCKET_CUT_SECONDS,
} from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  Field,
  InlineNotice,
  Input,
  ListSkeleton,
  SegmentedControl,
  Select,
  StatusBadge,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { CircleCheck, Server, TriangleAlert, Unplug } from "lucide-react"
import { useState } from "react"
import { clearFaultAtom, faultsAtom, sandboxInfoAtom, setFaultAtom } from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import {
  draftOf,
  faultOfDraft,
  REMOTE_ANSWERS,
  type RemoteAnswer,
  type RemoteDraft,
  socketCutUntil,
  type TurnChoice,
  turnChoiceOf,
} from "../model/faults.ts"
import { Section } from "./Section.tsx"

/** Sets and removes faults, and keeps what the sandbox refused, to show it. */
const useFaultActions = () => {
  const set = useAtomSet(setFaultAtom, { mode: "promiseExit" })
  const clear = useAtomSet(clearFaultAtom, { mode: "promiseExit" })
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const run = async (key: string, call: () => Promise<Parameters<typeof failureTextOf>[0]>) => {
    setPending(key)
    setRefusal(null)
    const exit = await call()
    setPending(null)
    setRefusal(failureTextOf(exit))
  }
  return {
    refusal,
    pending,
    set: (key: string, fault: SandboxFaultInput) => run(key, () => set({ payload: { fault } })),
    clear: (key: string, fault: SandboxFaultKey) => run(key, () => clear({ payload: { fault } })),
  }
}

type Actions = ReturnType<typeof useFaultActions>

/**
 * "Faults": each fake remote slowed down, answering an error or unreachable; the socket cut for a
 * few seconds; every scripted turn failing or hitting the quota. Each holds until removed, but the
 * cut socket.
 */
export const FaultsTab = () => {
  const t = useT(DevtoolsWebMessages)
  const faults = useAtomValue(faultsAtom)
  const info = useAtomValue(sandboxInfoAtom)
  const refreshInfo = useAtomRefresh(sandboxInfoAtom)
  const actions = useFaultActions()
  return (
    <div className="flex flex-col gap-6">
      <p className="text-secondary text-small">{t("faultsIntro")}</p>
      {actions.refusal === null ? null : (
        <div role="alert">
          <InlineNotice tone="danger">
            <TextView text={actions.refusal} />
          </InlineNotice>
        </div>
      )}
      <AsyncContent
        state={loadableOf(faults)}
        skeleton={<ListSkeleton rows={2} />}
        errorTitle={t("faultsFailed")}
      >
        {(held) => (
          <div className="flex flex-col gap-6">
            {held.length === 0 ? null : (
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  pending={actions.pending === "all"}
                  onClick={() =>
                    void (async () => {
                      for (const fault of held) {
                        await actions.clear("all", faultKeyOf(fault))
                      }
                    })()
                  }
                >
                  {t("clearAll")}
                </Button>
              </div>
            )}
            <AsyncContent
              state={loadableOf(info)}
              skeleton={<ListSkeleton rows={2} />}
              errorTitle={t("sandboxFailed")}
              onRetry={refreshInfo}
            >
              {(sandbox) => (
                <Remotes plugins={Object.keys(sandbox.remotes)} held={held} actions={actions} />
              )}
            </AsyncContent>
            <Socket held={held} actions={actions} />
            <Turns held={held} actions={actions} />
          </div>
        )}
      </AsyncContent>
    </div>
  )
}

/** Each plugin's fake remote: slowed down, answering an error, or unreachable. */
const Remotes = ({
  plugins,
  held,
  actions,
}: {
  readonly plugins: ReadonlyArray<string>
  readonly held: ReadonlyArray<SandboxFault>
  readonly actions: Actions
}) => {
  const t = useT(DevtoolsWebMessages)
  return (
    <Section title={t("remotes")} help={t("remotesHelp")}>
      {plugins.length === 0 ? (
        <EmptyState size="inline" icon={Server} title={t("remotesEmpty")} />
      ) : (
        <ul className="flex flex-col gap-2">
          {plugins.map((plugin) => {
            const fault = remoteFaultOf(held, plugin)
            // A new row each time the fault changes: it shows what holds.
            return (
              <li key={`${plugin}:${JSON.stringify(fault ?? null)}`}>
                <RemoteRow
                  plugin={plugin}
                  initial={draftOf(fault)}
                  faulty={fault !== undefined}
                  actions={actions}
                />
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

/** A number typed in a field, `null` when it is empty. */
const numberOf = (value: string): number | null => (value === "" ? null : Number(value))

/** A fake remote: its state in words, its latency, its answer, "Apply", "Remove". */
const RemoteRow = ({
  plugin,
  initial,
  faulty,
  actions,
}: {
  readonly plugin: string
  readonly initial: RemoteDraft
  readonly faulty: boolean
  readonly actions: Actions
}) => {
  const t = useT(DevtoolsWebMessages)
  const [draft, setDraft] = useState(initial)
  const key = `remote:${plugin}`
  const answers: Readonly<Record<RemoteAnswer, string>> = {
    normal: t("answerNormal"),
    "500": t("answer500"),
    "401": t("answer401"),
    "429": t("answer429"),
    unreachable: t("answerUnreachable"),
  }
  const apply = () => {
    const fault = faultOfDraft(plugin, draft)
    void (fault === null ? actions.clear(key, { _tag: "Remote", plugin }) : actions.set(key, fault))
  }
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border border-default bg-surface p-3"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-mono-sm text-primary">
          {plugin}
        </span>
        {faulty ? (
          <StatusBadge tone="danger" icon={TriangleAlert} label={t("faulty")} />
        ) : (
          <StatusBadge tone="neutral" icon={CircleCheck} label={t("healthy")} />
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("latency")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-label={t("latencyOf", { plugin })}
              aria-describedby={ids.describedBy}
              type="number"
              min={0}
              max={60_000}
              step={100}
              size="sm"
              value={draft.latencyMs === null ? "" : String(draft.latencyMs)}
              trailing={<span className="text-tertiary text-small">ms</span>}
              onChange={(event) => {
                const latencyMs = numberOf(event.target.value)
                setDraft((previous) => ({ ...previous, latencyMs }))
              }}
            />
          )}
        </Field>
        <Field label={t("answer")}>
          {(ids) => (
            <Select<RemoteAnswer>
              id={ids.id}
              aria-label={t("answerOf", { plugin })}
              aria-describedby={ids.describedBy}
              size="sm"
              value={draft.answer}
              options={REMOTE_ANSWERS.map((answer) => ({ value: answer, label: answers[answer] }))}
              onChange={(answer) => setDraft((previous) => ({ ...previous, answer }))}
            />
          )}
        </Field>
      </div>
      {draft.answer === "429" ? (
        <Field label={t("retryAfter")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-label={t("retryAfterOf", { plugin })}
              aria-describedby={ids.describedBy}
              type="number"
              min={0}
              max={3600}
              size="sm"
              value={draft.retryAfterSeconds === null ? "" : String(draft.retryAfterSeconds)}
              onChange={(event) => {
                const retryAfterSeconds = numberOf(event.target.value)
                setDraft((previous) => ({ ...previous, retryAfterSeconds }))
              }}
            />
          )}
        </Field>
      ) : null}
      <div className="flex justify-end gap-2">
        {faulty ? (
          <Button
            size="sm"
            variant="ghost"
            pending={actions.pending === `${key}:clear`}
            aria-label={t("removeFrom", { plugin })}
            onClick={() => void actions.clear(`${key}:clear`, { _tag: "Remote", plugin })}
          >
            {t("remove")}
          </Button>
        ) : null}
        <Button
          type="submit"
          size="sm"
          variant="primary"
          pending={actions.pending === key}
          aria-label={t("applyTo", { plugin })}
        >
          {t("apply")}
        </Button>
      </div>
    </form>
  )
}

/** The web's sockets cut for a few seconds: the reconnection banner shows, then goes. */
const Socket = ({
  held,
  actions,
}: {
  readonly held: ReadonlyArray<SandboxFault>
  readonly actions: Actions
}) => {
  const t = useT(DevtoolsWebMessages)
  const f = useFormatters()
  const until = socketCutUntil(held)
  return (
    <Section title={t("socket")} help={t("socketHelp")}>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={Unplug}
          pending={actions.pending === "socket"}
          onClick={() =>
            void actions.set("socket", { _tag: "Socket", seconds: SOCKET_CUT_SECONDS.default })
          }
        >
          {t("cutFor", { seconds: SOCKET_CUT_SECONDS.default })}
        </Button>
        {until === null ? null : (
          <StatusBadge
            tone="danger"
            icon={TriangleAlert}
            label={t("cutUntil", { time: f.time(until) })}
          />
        )}
      </div>
    </Section>
  )
}

/** Every scripted turn that starts: as its conversation says, failing, or hitting the quota. */
const Turns = ({
  held,
  actions,
}: {
  readonly held: ReadonlyArray<SandboxFault>
  readonly actions: Actions
}) => {
  const t = useT(DevtoolsWebMessages)
  return (
    <Section title={t("turns")} help={t("turnsHelp")}>
      <SegmentedControl<TurnChoice>
        aria-label={t("turns")}
        value={turnChoiceOf(held)}
        options={[
          { value: "normal", label: t("turnNormal") },
          { value: "fail", label: t("turnFail") },
          { value: "quota", label: t("turnQuota") },
        ]}
        onChange={(outcome) =>
          void (outcome === "normal"
            ? actions.clear("turn", { _tag: "Turn" })
            : actions.set("turn", { _tag: "Turn", outcome }))
        }
      />
    </Section>
  )
}
