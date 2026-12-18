import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { navigate, usePath } from "@daive/sdk/web"
import { useAtom, useAtomValue } from "@effect/atom-react"
import { ArrowLeft } from "lucide-react"
import { useEffect } from "react"
import {
  backToDeskOf,
  DeskWebMessages,
  deskReturnAtom,
  waitingCountAtom,
} from "../features/desk/index.ts"

/**
 * The pill "← Desk · 5 left", bottom left of the page `Shift+Enter` opened from the desk: it leads
 * back to the desk as it was (the line, the one open, the scroll), as the browser's Back does.
 * Leaving the page for another forgets it.
 */
export const BackToDesk = () => {
  const t = useT(DeskWebMessages)
  const path = usePath()
  const [kept, setKept] = useAtom(deskReturnAtom)
  const count = useAtomValue(waitingCountAtom) ?? 0
  const state = backToDeskOf(kept, path)
  useEffect(() => {
    if (state === "drop") setKept(null)
  }, [state, setKept])
  if (state !== "pill") return null
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-20">
      <Button
        variant="secondary"
        size="sm"
        icon={ArrowLeft}
        className="pointer-events-auto shadow-md"
        onClick={() => navigate("/")}
      >
        {t("backToDesk", { count })}
      </Button>
    </div>
  )
}
