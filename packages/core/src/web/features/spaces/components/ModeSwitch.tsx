import { useT } from "@daive/sdk/i18n/react"
import { SegmentedControl } from "@daive/sdk/ui"
import { navigate, usePath, useShortcut } from "@daive/sdk/web"
import { useAtom } from "@effect/atom-react"
import { Focus, Hammer } from "lucide-react"
import { useEffect } from "react"
import { modePathsAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { type Mode, modeOf } from "../model/mode.ts"

/**
 * Build or Focus, in the bar of both modes: each goes back where I was in it. `g f` switches.
 */
export const ModeSwitch = () => {
  const t = useT(SpacesWebMessages)
  const path = usePath()
  const mode = modeOf(path)
  const [paths, setPaths] = useAtom(modePathsAtom)
  useEffect(() => {
    setPaths((before) => (before[mode] === path ? before : { ...before, [mode]: path }))
  }, [mode, path, setPaths])
  const go = (to: Mode) => {
    if (to !== mode) navigate(paths[to])
  }
  useShortcut(
    {
      id: "focus.mode",
      keys: ["g f"],
      scope: "global",
      group: SpacesWebMessages.text("keys"),
      label: SpacesWebMessages.text("keys.mode"),
      run: () => go(mode === "focus" ? "build" : "focus"),
    },
    [mode, paths],
  )
  return (
    <SegmentedControl<Mode>
      aria-label={t("mode")}
      size="sm"
      value={mode}
      onChange={go}
      options={[
        { value: "build", label: t("mode.build"), icon: Hammer, hint: t("mode.buildHint") },
        { value: "focus", label: t("mode.focus"), icon: Focus, hint: t("mode.focusHint") },
      ]}
    />
  )
}
