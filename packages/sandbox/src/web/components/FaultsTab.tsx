import {
  faultKeyOf,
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
  InlineNotice,
  ListSkeleton,
  SegmentedControl,
  StatusBadge,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { TriangleAlert, Unplug } from "lucide-react"
import { useState } from "react"
import { clearFaultAtom, faultsAtom, setFaultAtom } from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import { socketCutUntil, type TurnChoice, turnChoiceOf } from "../model/faults.ts"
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
 * "Faults": the socket cut for a few seconds; every scripted turn failing or hitting the quota.
 * Each holds until removed, but the cut socket.
 */
export const FaultsTab = () => {
  const t = useT(DevtoolsWebMessages)
  const faults = useAtomValue(faultsAtom)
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
            <Socket held={held} actions={actions} />
            <Turns held={held} actions={actions} />
          </div>
        )}
      </AsyncContent>
    </div>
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
