import type { PluginRead } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { PluginReads } from "../../settings/index.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { Locked, Row } from "./Row.tsx"

/** Who may use a secret: said on the page of the secrets, allowed in the vault. */
export const SecretsRow = () => {
  const t = useT(PermissionsWebMessages)
  return (
    <Row
      title={t("secrets")}
      description={t("secrets.help")}
      control={
        <Button size="sm" variant="secondary" href={hrefOf("/settings/secrets")}>
          {t("secrets.open")}
        </Button>
      }
    />
  )
}

/** What a plugin reads of my sessions: its manifest says it, and turning it off ends it. */
export const ReadsRow = ({
  title,
  reads,
}: {
  readonly title: string
  readonly reads: ReadonlyArray<PluginRead>
}) => {
  const t = useT(PermissionsWebMessages)
  return (
    <Row
      title={title}
      description={<PluginReads reads={reads} />}
      control={<Locked>{t("declared")}</Locked>}
    />
  )
}
