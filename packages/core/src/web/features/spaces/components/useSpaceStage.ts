import { spaceRoute, type Text } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { toast } from "@daive/sdk/ui"
import { navigate, type ShortcutSpec, useShortcut } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { useCallback, useContext } from "react"
import { lastWaitingAtom, stageAtom, waitingBySpaceAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { showPlace } from "../model/places.ts"
import { nextWaiting } from "../model/waiting.ts"

/** The keys of a page of Focus: before the global ones, listed together in the `?` sheet. */
export const useFocusKey = (
  id: string,
  keys: ReadonlyArray<string>,
  label: Text,
  run: () => void,
) => {
  const spec: ShortcutSpec = {
    id: `focus.${id}`,
    keys,
    scope: "target",
    group: SpacesWebMessages.text("keys"),
    label,
    run,
  }
  useShortcut(spec, [run])
}

/** Goes to the next thing that waits for me, from the space shown on, and shows it there. */
export const useNextWaiting = (current: string | null) => {
  const registry = useContext(RegistryContext)
  const text = useText()
  return useCallback(() => {
    const next = nextWaiting(
      registry.get(waitingBySpaceAtom),
      current,
      registry.get(lastWaitingAtom),
    )
    if (next === null) {
      toast({ tone: "neutral", title: text(SpacesWebMessages.text("nothingWaits")) })
      return
    }
    registry.set(lastWaitingAtom, next.waiting.item.id)
    registry.update(stageAtom(next.space), (stage) => showPlace(stage, next.waiting.place))
    if (next.space !== current) navigate(spaceRoute(next.space))
  }, [registry, current, text])
}
