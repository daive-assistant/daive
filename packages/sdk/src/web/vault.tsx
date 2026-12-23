import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { ExternalLink } from "lucide-react"
import type { ReactNode } from "react"
import { NO_VAULT, type VaultState, vaultLinkOf } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Button, type ButtonProps } from "../ui/index.ts"
import { DaiveClient } from "./client.ts"
import { SdkWebMessages } from "./messages.ts"
import { watchAtom } from "./watch.ts"

/** The vault as the web may know it (`WatchVault`): names and addresses, never a value. */
export const vaultAtom = watchAtom(DaiveClient, "WatchVault", undefined).pipe(Atom.keepAlive)

/** The vault now; without any secret while it is not read. */
export const useVault = (): VaultState => {
  const vault = useAtomValue(vaultAtom)
  return AsyncResult.isSuccess(vault) ? vault.value : NO_VAULT
}

/** Whether a bridge opens (`TestBridge`): it reads no value. */
export const testBridgeAtom = DaiveClient.mutation("TestBridge")

/** Puts on the vault's page what a script asks to use (`RequestSecretUse`): it approves nothing. */
export const requestSecretUseAtom = DaiveClient.mutation("RequestSecretUse")

export interface VaultButtonProps
  extends Pick<ButtonProps, "variant" | "size" | "icon" | "id" | "aria-describedby"> {
  /** The secret its page opens on, to add or to change; `to` is where it goes. */
  readonly about?: {
    readonly owner: string
    readonly name: string
    readonly to?: string | undefined
  }
  readonly children: ReactNode
}

/**
 * Opens the vault's own page in a tab. Whatever widens an access is done there, with my
 * passphrase: that page holds no code of a plugin, and no secret is ever typed in Daive's.
 */
export const VaultButton = ({ about, children, ...look }: VaultButtonProps) => {
  const t = useT(SdkWebMessages)
  const { page } = useVault()
  return page === null ? (
    <Button {...look} disabledReason={t("noVault")}>
      {children}
    </Button>
  ) : (
    <Button
      {...look}
      iconEnd={ExternalLink}
      href={vaultLinkOf(page, about)}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </Button>
  )
}
