import type { SecretStatus } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { RelativeTime } from "@daive/sdk/ui"
import { VaultButton } from "@daive/sdk/web"
import { KeyRound } from "lucide-react"
import { SettingsWebMessages } from "../messages.ts"

export interface SecretStatusFieldProps {
  readonly plugin: string
  readonly name: string
  readonly status: SecretStatus
  /** The address it is sent to, to suggest it on the vault's page. */
  readonly to: string | undefined
  readonly id?: string | undefined
  readonly "aria-describedby"?: string | undefined
}

/** What the button does, by what the vault says of the secret. */
const GESTURES = { set: "secretChange", unset: "secretAdd", closed: "secretUnlock" } as const

/**
 * A secret of a plugin, by its status alone: it is typed on the vault's own page, another
 * program's, so that neither this page nor the server ever holds it.
 */
export const SecretStatusField = ({
  plugin,
  name,
  status,
  to,
  id,
  ...aria
}: SecretStatusFieldProps) => {
  const t = useT(SettingsWebMessages)
  const { state, waiting, problem, updatedAt } = status
  const attention = waiting !== null || problem !== null
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-md border border-subtle bg-sunken px-2.5 text-body text-primary">
          <KeyRound
            aria-hidden
            className={`size-4 shrink-0 ${
              state !== "set"
                ? "text-tertiary"
                : attention
                  ? "text-waiting-dot"
                  : "text-success-dot"
            }`}
          />
          <span className="truncate">
            {t(state === "set" ? "secretSet" : state === "unset" ? "secretUnset" : "secretClosed")}
          </span>
          {updatedAt === null ? null : (
            <span className="ml-auto shrink-0 text-small text-tertiary">
              <RelativeTime at={updatedAt} />
            </span>
          )}
        </div>
        <VaultButton
          id={id}
          aria-describedby={aria["aria-describedby"]}
          about={{ owner: plugin, name, to }}
        >
          {t(waiting === null ? GESTURES[state] : "secretReview")}
        </VaultButton>
      </div>
      {waiting === null ? null : (
        <p className="text-small text-waiting">{t("secretWaiting", { origin: waiting })}</p>
      )}
      {problem === null ? null : (
        <p className="text-small text-danger">{t(`secretProblem.${problem}`)}</p>
      )}
    </div>
  )
}
