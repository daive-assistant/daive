import { useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Diff, diffHunks } from "@daive/sdk/ui"
import { FileWarning } from "lucide-react"
import { useMemo, useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { SCRIPT_PROGRAM } from "../../../shared/script.ts"
import type { Draft } from "../../model/draft.ts"

/**
 * The folder changed under my changes (an editor saved it, `git pull` brought another version):
 * whose version? "Take the version on disk" (it can be undone in the code), "Keep mine" (the next
 * save replaces theirs), and the differences of the code, from mine to theirs, to decide.
 */
export const ConflictBanner = ({
  mine,
  theirs,
  onTakeTheirs,
  onKeepMine,
}: {
  readonly mine: Draft
  readonly theirs: Draft
  readonly onTakeTheirs: () => void
  readonly onKeepMine: () => void
}) => {
  const t = useT(ScriptMessages)
  const [showDiff, setShowDiff] = useState(false)
  const codeDiffers = mine.code !== theirs.code
  const definitionDiffers = JSON.stringify(mine.file) !== JSON.stringify(theirs.file)
  const hunks = useMemo(
    () => (showDiff && codeDiffers ? diffHunks(mine.code, theirs.code, { context: 2 }) : []),
    [showDiff, codeDiffers, mine.code, theirs.code],
  )
  return (
    <div className="flex flex-col gap-2">
      <Banner
        tone="waiting"
        icon={FileWarning}
        actions={
          <>
            {codeDiffers ? (
              <Button variant="ghost" size="sm" onClick={() => setShowDiff(!showDiff)}>
                {showDiff ? t("conflict.hideDiff") : t("conflict.showDiff")}
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" onClick={onKeepMine}>
              {t("conflict.mine")}
            </Button>
            <Button variant="primary" size="sm" onClick={onTakeTheirs}>
              {t("conflict.theirs")}
            </Button>
          </>
        }
      >
        <span className="flex flex-col">
          <span className="font-medium text-primary">{t("conflict.title")}</span>
          <span>
            {t("conflict.body")}
            {definitionDiffers ? ` ${t("conflict.definition")}` : null}
          </span>
        </span>
      </Banner>
      {showDiff && hunks.length > 0 ? (
        <Diff
          hunks={hunks}
          path={`${SCRIPT_PROGRAM} · ${t("conflict.mineFile")} → ${t("conflict.theirsFile")}`}
          language="ts"
          className="max-h-64 overflow-auto"
        />
      ) : null}
    </div>
  )
}
