import type { VaultSecret, VaultState } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Badge, RelativeTime } from "@daive/sdk/ui"
import { VaultButton } from "@daive/sdk/web"
import { SecretsWebMessages } from "../messages.ts"

/** A secret by its name: where it may go, where it comes from, who may use it. */
export const SecretRow = ({
  secret,
  bridges,
}: {
  readonly secret: VaultSecret
  readonly bridges: VaultState["bridges"]
}) => {
  const t = useT(SecretsWebMessages)
  const bridge = bridges.find((one) => one.id === secret.from?.bridge)
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <code className="min-w-0 font-mono text-mono break-all text-primary">{secret.name}</code>
          {secret.claude ? <Badge>{t("claude")}</Badge> : null}
          {secret.ask ? <Badge>{t("ask")}</Badge> : null}
        </p>
        <p className="min-w-0 text-small break-words text-secondary">
          {secret.destinations.length === 0 ? t("nowhere") : secret.destinations.join(", ")}
          {bridge === undefined ? null : ` · ${t("from", { bridge: bridge.label })}`}
        </p>
        {secret.problem === null ? null : (
          <p className="text-small text-danger">{t(`problem.${secret.problem}`)}</p>
        )}
      </div>
      <span className="shrink-0 text-small text-tertiary">
        <RelativeTime at={secret.updatedAt} />
      </span>
      <VaultButton size="sm" about={{ owner: secret.owner, name: secret.name }}>
        {t("edit")}
      </VaultButton>
    </li>
  )
}
