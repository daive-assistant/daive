import { useT } from "@daive/sdk/i18n/react"
import { Banner } from "@daive/sdk/ui"
import { useVault, VaultButton } from "@daive/sdk/web"
import { KeyRound } from "lucide-react"
import { SecretsWebMessages } from "../messages.ts"
import { bandOf } from "../model/vault.ts"

/** Over every page while the vault waits for my passphrase, or while secrets are left in clear. */
export const VaultBand = () => {
  const t = useT(SecretsWebMessages)
  const band = bandOf(useVault())
  return band === null ? null : (
    <Banner
      tone="waiting"
      icon={KeyRound}
      variant="page"
      className="page-corner-4"
      actions={<VaultButton size="sm">{t(band === "locked" ? "unlock" : "openPage")}</VaultButton>}
    >
      {t(band === "locked" ? "band.locked" : "band.plain")}
    </Banner>
  )
}
