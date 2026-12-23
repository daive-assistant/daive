import type { VaultState } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Card } from "@daive/sdk/ui"
import { failureTextOf, VaultButton } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import type { Exit } from "effect"
import { LockKeyhole, LockKeyholeOpen } from "lucide-react"
import { useState } from "react"
import { lockVaultAtom } from "../data/vault.ts"
import { SecretsWebMessages } from "../messages.ts"

const OPENS = { new: "choose", locked: "unlock", open: "openPage", absent: "openPage" } as const

/** Whether the vault is open, and what I can do about it. Locking only takes away: no passphrase. */
export const VaultStateCard = ({ vault }: { readonly vault: VaultState }) => {
  const t = useT(SecretsWebMessages)
  const lock = useAtomSet(lockVaultAtom, { mode: "promiseExit" })
  const [last, setLast] = useState<Exit.Exit<unknown, unknown> | null>(null)
  const failure = last === null ? null : failureTextOf(last)
  const Icon = vault.lock === "open" ? LockKeyholeOpen : LockKeyhole
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Icon aria-hidden className="size-5 shrink-0 text-secondary" />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <p className="font-medium text-primary">{t(`state.${vault.lock}`)}</p>
          <p className="text-small text-secondary">{t(`state.${vault.lock}Help`)}</p>
          {failure === null ? null : (
            <p role="alert" className="text-small text-danger">
              <TextView text={failure} />
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {vault.lock === "open" ? (
            <Button onClick={() => void lock({ payload: undefined }).then(setLast)}>
              {t("lock")}
            </Button>
          ) : null}
          <VaultButton variant={vault.lock === "open" ? "secondary" : "primary"}>
            {t(OPENS[vault.lock])}
          </VaultButton>
        </div>
      </div>
    </Card>
  )
}
