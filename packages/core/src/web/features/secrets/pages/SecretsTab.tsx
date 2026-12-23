import { MY_SECRETS, pageField } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Banner, Card, EmptyState, GroupLabel, ListSkeleton } from "@daive/sdk/ui"
import { loadableOf, usePageContext, usePluginName, VaultButton, vaultAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { KeyRound } from "lucide-react"
import type { ReactNode } from "react"
import { SettingsFrame } from "../../settings/index.ts"
import { BridgeRow } from "../components/BridgeRow.tsx"
import { SecretRow } from "../components/SecretRow.tsx"
import { VaultStateCard } from "../components/VaultStateCard.tsx"
import { SecretsWebMessages } from "../messages.ts"
import { byOwner } from "../model/vault.ts"

/** A titled list of rows in a card. */
const Rows = ({
  title,
  help,
  count,
  children,
}: {
  readonly title: string
  readonly help?: string
  readonly count: number
  readonly children: ReactNode
}) => (
  <section className="flex min-w-0 flex-col gap-2">
    <GroupLabel count={count}>{title}</GroupLabel>
    {help === undefined ? null : <p className="text-small text-secondary">{help}</p>}
    <Card padding="none">
      <ul className="flex min-w-0 flex-col divide-y divide-subtle">{children}</ul>
    </Card>
  </section>
)

/**
 * `/settings/secrets`: whether the vault is open, what waits for me, then my secrets by name, the
 * scripts I let use them and my bridges. To read: every change is on the vault's own page.
 */
const SecretsTab = () => {
  const t = useT(SecretsWebMessages)
  const f = useFormatters()
  const pluginName = usePluginName()
  const state = loadableOf(useAtomValue(vaultAtom))
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.secrets") },
  })
  const ownerName = (owner: string) => (owner === MY_SECRETS ? t("mine") : pluginName(owner))
  return (
    <SettingsFrame title={t("title")} description={t("intro")} current="/settings/secrets">
      <AsyncContent state={state} skeleton={<ListSkeleton rows={4} />} errorTitle={t("error")}>
        {(vault) => (
          <div className="flex min-w-0 flex-col gap-8">
            <VaultStateCard vault={vault} />
            {vault.pending.length + vault.asked.length === 0 ? null : (
              <Banner
                tone="waiting"
                icon={KeyRound}
                actions={<VaultButton size="sm">{t("review")}</VaultButton>}
              >
                <p className="font-medium">{t("waiting")}</p>
                <ul className="flex flex-col gap-0.5 break-words">
                  {vault.pending.map(({ owner, name, origin }) => (
                    <li key={`${owner}/${name}/${origin}`}>
                      {t("waiting.destination", { owner: ownerName(owner), name, origin })}
                    </li>
                  ))}
                  {vault.asked.map(({ user, secrets }) => (
                    <li key={user}>{t("waiting.use", { user, names: f.list(secrets) })}</li>
                  ))}
                </ul>
              </Banner>
            )}
            {vault.lock !== "open" ? null : vault.secrets.length === 0 ? (
              <EmptyState
                icon={KeyRound}
                size="section"
                title={t("empty")}
                description={t("emptyHelp")}
                primary={<VaultButton>{t("add")}</VaultButton>}
              />
            ) : (
              byOwner(vault.secrets, pluginName).map(([owner, secrets]) => (
                <Rows key={owner} title={ownerName(owner)} count={secrets.length}>
                  {secrets.map((secret) => (
                    <SecretRow key={secret.name} secret={secret} bridges={vault.bridges} />
                  ))}
                </Rows>
              ))
            )}
            {vault.uses.length === 0 ? null : (
              <Rows title={t("uses")} help={t("usesHelp")} count={vault.uses.length}>
                {vault.uses.map(({ user, secrets, writes }) => (
                  <li key={user} className="flex min-w-0 flex-col gap-0.5 px-4 py-3">
                    <code className="min-w-0 font-mono text-mono break-all text-primary">
                      {user}
                    </code>
                    <p className="text-small text-secondary">
                      {f.list(secrets)}
                      {" · "}
                      {writes.length === 0 ? t("noWrites") : t("writes", { count: writes.length })}
                    </p>
                  </li>
                ))}
              </Rows>
            )}
            {vault.bridges.length === 0 ? null : (
              <Rows title={t("bridges")} help={t("bridgesHelp")} count={vault.bridges.length}>
                {vault.bridges.map((bridge) => (
                  <BridgeRow key={bridge.id} bridge={bridge} />
                ))}
              </Rows>
            )}
          </div>
        )}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default SecretsTab
