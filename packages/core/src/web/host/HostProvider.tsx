import { toast } from "@daive/sdk/ui"
import { type Host, HostContext } from "@daive/sdk/web"
import type { ReactNode } from "react"
import {
  ActionsMenu,
  LaunchHost,
  launch,
  NextStepButton,
  TargetChip,
  TargetLinks,
} from "../features/catalog/index.ts"
import { ActivityBadge, RecentRuns, WhatRanHere } from "../features/runs/index.ts"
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
 * sessions feature's; the actions, targets and the launch dialog the catalog's; what ran on a
 * target the runs'.
 */
const host: Host = {
  ActionsMenu,
  NextStepButton,
  TargetChip,
  TargetLinks,
  WhatRanHere,
  ActivityBadge,
  RecentRuns,
  launch,
  SessionLink,
  SessionConversation,
  SessionTile,
  CloseSessionDialog: HostCloseSessionDialog,
  toast: (input) => {
    toast(toastOf(input))
  },
  registerShortcut,
}

/** The host, and the one launch dialog of the app beside what it wraps. */
export const HostProvider = ({ children }: { readonly children: ReactNode }) => (
  <HostContext value={host}>
    {children}
    <LaunchHost />
  </HostContext>
)
