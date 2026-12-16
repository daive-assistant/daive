import { toast } from "@daive/sdk/ui"
import { type Host, HostContext } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { registerShortcut } from "../shortcuts/registry.ts"
import { toastOf } from "./toastOf.tsx"

/** What a session component of the host shows until the sessions feature gives it: nothing. */
const NotYet = () => null

/**
 * The core UI the SDK declares and plugins use (`Host`), built from the features' components:
 * each feature owns its component, this file only gathers them. The session components are the
 * sessions feature's; until it is mounted here, they render nothing.
 */
const host: Host = {
  SessionLink: NotYet,
  SessionConversation: NotYet,
  SessionTile: NotYet,
  CloseSessionDialog: NotYet,
  toast: (input) => {
    toast(toastOf(input))
  },
  registerShortcut,
}

export const HostProvider = ({ children }: { readonly children: ReactNode }) => (
  <HostContext value={host}>{children}</HostContext>
)
