import type { VaultBridge, VaultSecret } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  ListSkeleton,
  Page,
  PageHeader,
  useNow,
} from "@daive/sdk/ui"
import { failureTextOf, loadableOf, testBridgeAtom, VaultButton, vaultAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { Cable, LockKeyhole } from "lucide-react"
import { type ReactNode, useState } from "react"
import { VaultMessages } from "../messages.ts"

/**
 * `/p/vault`: my bridges, whether each opens, and the secrets that come from it, by name. Adding,
 * changing or removing one is done on the vault's own page, with my passphrase.
 */
export const BridgesPage = () => {
  const t = useT(VaultMessages)
  const vault = loadableOf(useAtomValue(vaultAtom))
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          actions={
            <VaultButton variant="primary" size="sm">
              {t("add")}
            </VaultButton>
          }
        />
      }
    >
      <AsyncContent state={vault} skeleton={<ListSkeleton rows={3} />} errorTitle={t("error")}>
        {({ lock, bridges, secrets }) =>
          lock !== "open" ? (
            <EmptyState
              icon={LockKeyhole}
              title={t("closed")}
              description={t("closedHelp")}
              primary={<VaultButton>{t("openVault")}</VaultButton>}
            />
          ) : bridges.length === 0 ? (
            <EmptyState
              icon={Cable}
              title={t("empty")}
              description={t("emptyHelp")}
              primary={<VaultButton>{t("add")}</VaultButton>}
            />
          ) : (
            <div className="flex min-w-0 flex-col gap-4">
              <p className="text-small text-secondary">{t("intro")}</p>
              {bridges.map((bridge) => (
                <BridgeCard
                  key={bridge.id}
                  bridge={bridge}
                  secrets={secrets.filter((one) => one.from?.bridge === bridge.id)}
                />
              ))}
            </div>
          )
        }
      </AsyncContent>
    </Page>
  )
}

const BridgeCard = ({
  bridge,
  secrets,
}: {
  readonly bridge: VaultBridge
  readonly secrets: ReadonlyArray<VaultSecret>
}) => {
  const t = useT(VaultMessages)
  const f = useFormatters()
  const now = useNow()
  const run = useAtomSet(testBridgeAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [said, setSaid] = useState<ReactNode>(null)
  const test = async () => {
    setPending(true)
    const exit = await run({ payload: { id: bridge.id } })
    setPending(false)
    const failure = failureTextOf(exit)
    // A problem of the bridge shows by itself: the vault follows it.
    if (failure !== null) setSaid(<TextView text={failure} />)
    else setSaid(Exit.isSuccess(exit) && exit.value === null ? t("works") : null)
  }
  const state =
    bridge.answeredAt === null
      ? t("notRead")
      : t("answered", { when: f.relativeTime(bridge.answeredAt, now) })
  return (
    <Card className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2">
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <h2 className="font-medium text-body text-primary">{bridge.label}</h2>
          <p className="text-small break-all text-secondary">
            {Object.values(bridge.settings).join(" · ")}
          </p>
          <p role="status" className="text-small">
            {bridge.problem === null ? (
              <span className="text-secondary">{said ?? state}</span>
            ) : (
              <span className="text-danger">{t(`problem.${bridge.problem}`)}</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" pending={pending} onClick={() => void test()}>
            {t("test")}
          </Button>
          <VaultButton size="sm">{t("manage")}</VaultButton>
        </div>
      </div>
      <p className="text-small text-secondary">{t("secrets", { count: secrets.length })}</p>
      {secrets.length === 0 ? null : (
        <ul className="flex min-w-0 flex-col divide-y divide-subtle">
          {secrets.map((secret) => (
            <li
              key={`${secret.owner}/${secret.name}`}
              className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2"
            >
              <code className="font-mono text-mono-sm break-all text-primary">{secret.name}</code>
              <span className="min-w-0 flex-1 text-small break-all text-secondary">
                {secret.from?.reference}
              </span>
              {secret.problem === null ? null : (
                <span className="text-small text-danger">{t(`problem.${secret.problem}`)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
