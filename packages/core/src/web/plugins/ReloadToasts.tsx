import type { Plugin, PluginReload } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { type LucideIcon, type Tone, toast } from "@daive/sdk/ui"
import { navigate, pluginsAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Clock, RefreshCw, TriangleAlert, TriangleExclamationPoint } from "lucide-react"
import { useEffect, useRef } from "react"
import { ShellMessages } from "../messages.ts"

/** How long the toast of a plugin that reloaded stays; the others stay as long as any toast. */
const RELOADED_MS = 4_000

const LOOK: Readonly<
  Record<PluginReload["outcome"], { readonly tone: Tone; readonly icon: LucideIcon }>
> = {
  reloaded: { tone: "success", icon: RefreshCw },
  kept: { tone: "warning", icon: TriangleAlert },
  held: { tone: "info", icon: Clock },
  failed: { tone: "danger", icon: TriangleExclamationPoint },
}

/**
 * A toast for each swap of a plugin, once for the app: it follows `pluginsAtom` and tells a
 * plugin whose `reload.at` changed after the first list it saw, so that nothing is told for the
 * swaps before the page opened. One toast per plugin (`reload:<id>`), the last replacing the one
 * before; all but a reload lead to the Plugins page, where the whole error and Restart now are.
 */
export const ReloadToasts = () => {
  const t = useT(ShellMessages)
  const plugins = useAtomValue(pluginsAtom)
  /** When each plugin's last swap began, as last seen; `null` before the first list. */
  const seen = useRef<ReadonlyMap<string, number | null> | null>(null)
  const list: ReadonlyArray<Plugin> | null = AsyncResult.isSuccess(plugins) ? plugins.value : null
  useEffect(() => {
    if (list === null) return
    const before = seen.current
    seen.current = new Map(list.map((plugin) => [plugin.manifest.id, plugin.reload?.at ?? null]))
    if (before === null) return
    for (const plugin of list) {
      const reload = plugin.reload
      if (reload === undefined || reload === null) continue
      if (before.get(plugin.manifest.id) === reload.at) continue
      const name = plugin.manifest.name
      const look = LOOK[reload.outcome]
      const first = reload.busy[0]?.label ?? ""
      const title =
        reload.outcome === "reloaded"
          ? t("toastReloaded", { name })
          : reload.outcome === "kept"
            ? t("toastKept", { name })
            : reload.outcome === "held"
              ? t("toastHeld", { name, first })
              : t("toastFailed", { name })
      toast({
        key: `reload:${plugin.manifest.id}`,
        tone: look.tone,
        icon: look.icon,
        title,
        ...(reload.outcome === "reloaded"
          ? { durationMs: RELOADED_MS }
          : { action: { label: t("show"), onClick: () => navigate("/plugins") } }),
      })
    }
  }, [list, t])
  return null
}
