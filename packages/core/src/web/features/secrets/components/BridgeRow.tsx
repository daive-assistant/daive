import type { VaultBridge } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { failureTextOf, testBridgeAtom, usePluginName } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { type ReactNode, useState } from "react"
import { SecretsWebMessages } from "../messages.ts"

/** A bridge of mine: what I call it, the plugin it comes from, whether it opens. */
export const BridgeRow = ({ bridge }: { readonly bridge: VaultBridge }) => {
  const t = useT(SecretsWebMessages)
  const pluginName = usePluginName()
  const run = useAtomSet(testBridgeAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [said, setSaid] = useState<ReactNode>(null)
  const test = async () => {
    setPending(true)
    const exit = await run({ payload: { id: bridge.id } })
    setPending(false)
    const failure = failureTextOf(exit)
    // A problem shows by itself: it is the bridge's, which the vault follows.
    if (failure !== null) setSaid(<TextView text={failure} />)
    else setSaid(Exit.isSuccess(exit) && exit.value === null ? t("works") : null)
  }
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="min-w-0 text-body text-primary">
          {bridge.label}{" "}
          <span className="text-small text-tertiary">
            {pluginName(bridge.type.split("/")[0] ?? "")}
          </span>
        </p>
        <p role="status" className="text-small text-secondary empty:hidden">
          {bridge.problem === null ? said : null}
        </p>
        {bridge.problem === null ? null : (
          <p className="text-small text-danger">{t(`problem.${bridge.problem}`)}</p>
        )}
      </div>
      <Button size="sm" pending={pending} onClick={() => void test()}>
        {t("test")}
      </Button>
    </li>
  )
}
