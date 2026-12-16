import { toast } from "@daive/sdk/ui"
import { type Host, HostContext } from "@daive/sdk/web"
import type { ReactNode } from "react"
import {
  HostCloseSessionDialog,
  SessionConversation,
  SessionLink,
  SessionTile,
} from "../features/sessions/index.ts"
import { registerShortcut } from "../shortcuts/registry.ts"
import { toastOf } from "./toastOf.tsx"

/**
 * The core UI the SDK declares and plugins use (`Host`), built from the features' components:
 * each feature owns its component, this file only gathers them. The session components are the
 * sessions feature's.
 */
const host: Host = {
  SessionLink,
  SessionConversation,
  SessionTile,
  CloseSessionDialog: HostCloseSessionDialog,
  toast: (input) => {
    toast(toastOf(input))
  },
  registerShortcut,
}

export const HostProvider = ({ children }: { readonly children: ReactNode }) => (
  <HostContext value={host}>{children}</HostContext>
)
