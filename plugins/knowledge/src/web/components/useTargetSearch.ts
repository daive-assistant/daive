import type { TargetRef } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { useSlots } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { useCallback, useContext } from "react"
import { PLUGIN_ID } from "../../shared/index.ts"
import { type FoundTarget, findTargets } from "../data/targets.ts"

/** The search in my tools: what each plugin's palette finds, of the kinds asked for. */
export const useTargetSearch = (): ((
  typed: string,
  kinds: ReadonlySet<string>,
  signal: AbortSignal,
) => Promise<ReadonlyArray<FoundTarget>>) => {
  const registry = useContext(RegistryContext)
  const { palette } = useSlots()
  const text = useText()
  return useCallback(
    (typed, kinds, signal) =>
      findTargets(
        registry,
        // Its own palette finds what the base holds already.
        palette.filter((one) => one.plugin !== PLUGIN_ID).map((one) => one.value),
        typed,
        kinds,
        text,
        signal,
      ),
    [registry, palette, text],
  )
}

/** A thing of my tools as the value of a list of choices, and back. */
const TARGET = "target:"
export const valueOfTarget = ({ kind, id }: TargetRef): string =>
  `${TARGET}${JSON.stringify([kind, id])}`
export const targetOfValue = (value: string): TargetRef | null => {
  if (!value.startsWith(TARGET)) return null
  const [kind, id]: readonly [string, string] = JSON.parse(value.slice(TARGET.length))
  return { kind, id }
}
