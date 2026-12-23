import { useT } from "@daive/sdk/i18n/react"
import { Banner, Button } from "@daive/sdk/ui"
import { VaultButton } from "@daive/sdk/web"
import { LockKeyhole } from "lucide-react"
import { SlackMessages } from "../../messages.ts"
import { SlackPlugin } from "../../shared/index.ts"
import { hostOf, type Obstacle, type TokenName } from "../model/tokens.ts"

/** What keeps Slack from being read, in the words of the spec, with its way out. */
export const ObstacleBanner = ({
  obstacle,
  url,
  manifest,
}: {
  readonly obstacle: Obstacle
  readonly url: string
  /** The way to the manifest that has every scope: on this page, or on the one that connects. */
  readonly manifest: { readonly onClick: () => void } | { readonly href: string }
}) => {
  const t = useT(SlackMessages)
  const about = (name: TokenName) => ({ owner: SlackPlugin.id, name, to: url })
  switch (obstacle._tag) {
    case "Locked":
      return (
        <Banner
          tone="waiting"
          icon={LockKeyhole}
          actions={<VaultButton size="sm">{t("tokens.openVault")}</VaultButton>}
        >
          {t("state.locked")}
        </Banner>
      )
    case "NotAccepted":
      return (
        <Banner
          tone="waiting"
          actions={
            <VaultButton size="sm" about={about(obstacle.token)}>
              {t("tokens.accept")}
            </VaultButton>
          }
        >
          {t("state.accept", { host: hostOf(url) })}
        </Banner>
      )
    case "ScopeMissing":
      return (
        <Banner
          tone="warning"
          actions={
            <Button size="sm" {...manifest}>
              {t("state.showManifest")}
            </Button>
          }
        >
          {t("scope.missing", { scope: obstacle.scopes.join(", ") })}
        </Banner>
      )
    case "NotLive":
      return (
        <Banner
          tone="waiting"
          actions={
            <VaultButton size="sm" about={about("appToken")}>
              {t("tokens.add")}
            </VaultButton>
          }
        >
          {t("state.notLive")}
        </Banner>
      )
  }
}
