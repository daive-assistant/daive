import { useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { navigate, usePath, useShortcut } from "@daive/sdk/web"
import { useAtom } from "@effect/atom-react"
import { useEffect, useState } from "react"
import { modePathsAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { modeOf } from "../model/mode.ts"
import { ModeMark } from "./ModeMark.tsx"

/**
 * The mode I am in, as the round mark on top of the rail on the right in both modes: a click (or
 * `g f`) goes to the other one, where I was in it.
 */
export const ModeSwitch = () => {
  const t = useT(SpacesWebMessages)
  const path = usePath()
  const mode = modeOf(path)
  const other = mode === "focus" ? "build" : "focus"
  const [first] = useState(mode)
  const [moved, setMoved] = useState(false)
  const [paths, setPaths] = useAtom(modePathsAtom)
  useEffect(() => {
    setPaths((before) => (before[mode] === path ? before : { ...before, [mode]: path }))
  }, [mode, path, setPaths])
  useEffect(() => {
    if (mode !== first) setMoved(true)
  }, [mode, first])
  const go = () => navigate(paths[other])
  useShortcut(
    {
      id: "focus.mode",
      keys: ["g f"],
      scope: "global",
      group: SpacesWebMessages.text("keys"),
      label: SpacesWebMessages.text("keys.mode"),
      run: go,
    },
    [mode, paths],
  )
  const label = t("mode.switch", { mode: t(`mode.${mode}`), other: t(`mode.${other}`) })
  return (
    <Tooltip
      side="left"
      shortcut="g f"
      content={
        <span className="flex flex-col">
          <span className="font-medium">{label}</span>
          <span className="opacity-75">{t(`mode.${other}Hint`)}</span>
        </span>
      }
    >
      <button
        type="button"
        aria-label={label}
        onClick={go}
        className="size-11 shrink-0 rounded-full shadow-md ring-2 ring-canvas transition-transform duration-base ease-out hover:scale-110 focus-visible:outline-2 focus-visible:outline-focus active:scale-90"
      >
        <ModeMark mode={mode} moved={moved || mode !== first} />
      </button>
    </Tooltip>
  )
}
