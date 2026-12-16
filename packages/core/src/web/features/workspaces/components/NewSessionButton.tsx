import type { Workspace } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, toast } from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { Plus } from "lucide-react"
import { useState } from "react"
import { createSessionAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { failureOf } from "./refusal.tsx"

/**
 * "New session": a session in the workspace's own folder, made at once; its page opens. A refusal
 * of the server shows as a toast.
 */
export const NewSessionButton = ({
  workspace,
  size,
  variant = "primary",
}: {
  readonly workspace: Workspace
  readonly size?: "sm" | "md"
  readonly variant?: "primary" | "secondary"
}) => {
  const t = useT(WorkspacesWebMessages)
  const create = useAtomSet(createSessionAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const start = async () => {
    setPending(true)
    const exit = await create({ payload: { workspace: workspace.id } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      navigate(`/sessions/${encodeURIComponent(exit.value.id)}`)
      return
    }
    const failure = failureOf(exit)
    if (failure !== null) toast({ tone: "danger", title: <TextView text={failure} /> })
  }
  return (
    <Button
      variant={variant}
      icon={Plus}
      size={size}
      pending={pending}
      disabledReason={workspace.available ? undefined : t("newSessionUnavailable")}
      onClick={() => void start()}
    >
      {t("newSession")}
    </Button>
  )
}
