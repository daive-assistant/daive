import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { pluginsAtom } from "./core.ts"

/** A plugin's name as its manifest says it, `core` being Daive; its id before they are read. */
export const usePluginName = (): ((plugin: string) => string) => {
  const plugins = useAtomValue(pluginsAtom)
  return (plugin) => {
    if (plugin === "core") return "Daive"
    const found = AsyncResult.isSuccess(plugins)
      ? plugins.value.find((one) => one.manifest.id === plugin)
      : undefined
    return found?.manifest.name ?? plugin
  }
}
