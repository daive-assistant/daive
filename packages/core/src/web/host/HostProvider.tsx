import { toast } from "@daive/sdk/ui"
import { type AppHost, HostContext } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { type ReactNode, useContext, useMemo } from "react"
import {
  ActionsMenu,
  LaunchButton,
  LaunchHost,
  launch,
  launchNow,
  NextStepButton,
  TargetChip,
  TargetLinks,
} from "../features/catalog/index.ts"
import { SessionClash } from "../features/radar/index.ts"
import {
  ActivityBadge,
  RecentRuns,
  RunTile,
  RunWaits,
  WhatRanHere,
} from "../features/runs/index.ts"
import {
  HostCloseSessionDialog,
  makeAppComposer,
  SessionConversation,
  SessionGlimpse,
  SessionLink,
  SessionRequest,
  SessionTile,
} from "../features/sessions/index.ts"
import { registerShortcut } from "../shortcuts/registry.ts"
import { toastOf } from "./toastOf.tsx"

/**
 * The core UI the SDK declares and plugins use (`Host`), built from the features' components:
 * each feature owns its component, this file only gathers them. The session components are the
 * sessions feature's; the actions, targets and the launch dialog the catalog's; what ran on a
 * target, a run's tile and its cards the runs'; a session's clash the radar's; the composers the sessions', on
 * the app's registry of atoms.
 */
const host: Omit<AppHost, "composer"> = {
  ActionsMenu,
  NextStepButton,
  TargetChip,
  TargetLinks,
  WhatRanHere,
  ActivityBadge,
  RecentRuns,
  launch,
  launchNow,
  LaunchButton,
  SessionLink,
  SessionConversation,
  SessionTile,
  SessionRequest,
  SessionGlimpse,
  RunTile,
  RunWaits,
  SessionClash,
  CloseSessionDialog: HostCloseSessionDialog,
  toast: (input) => {
    toast(toastOf(input))
  },
  registerShortcut,
}

/** The host, and the one launch dialog of the app beside what it wraps. */
export const HostProvider = ({ children }: { readonly children: ReactNode }) => {
  const registry = useContext(RegistryContext)
  const value = useMemo(
    (): AppHost => ({ ...host, composer: makeAppComposer(registry) }),
    [registry],
  )
  return (
    <HostContext value={value}>
      {children}
      <LaunchHost />
    </HostContext>
  )
}
