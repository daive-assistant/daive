import { Pause, Play, RotateCcw } from "lucide-react"
import { useEffect, useState } from "react"
import { Markdown } from "../../src/ui/content/index.ts"
import { Button, Section, SegmentedControl } from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"
import { WRITING_ANSWER, WRITING_EVERY_MS, WRITING_STEP } from "./pieces.samples.ts"

/** The pieces the app and the plugins share, at two widths. */
export const PiecesSection = () => {
  const t = useT(MoreGalleryMessages)
  const [width, setWidth] = useState<"360" | "900">("900")
  return (
    <Section
      title={t("piecesTitle")}
      actions={
        <SegmentedControl
          aria-label={t("piecesWidth")}
          size="sm"
          value={width}
          onChange={setWidth}
          options={[
            { value: "360", label: t("piecesNarrow") },
            { value: "900", label: t("piecesWide") },
          ]}
        />
      }
    >
      <div className="flex max-w-full flex-col gap-4" style={{ width: Number(width) }}>
        <Writing />
      </div>
    </Section>
  )
}

/**
 * An answer that writes itself: a finished paragraph can be selected and copied, and a closed
 * code block run, while the rest is written.
 */
const Writing = () => {
  const t = useT(MoreGalleryMessages)
  const [length, setLength] = useState(0)
  const [paused, setPaused] = useState(false)
  const writing = length < WRITING_ANSWER.length
  useEffect(() => {
    if (paused || !writing) return
    const timer = setInterval(
      () => setLength((at) => Math.min(WRITING_ANSWER.length, at + WRITING_STEP)),
      WRITING_EVERY_MS,
    )
    return () => clearInterval(timer)
  }, [paused, writing])
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-caption text-tertiary">{t("piecesWriting")}</span>
        <Button
          size="sm"
          variant="ghost"
          icon={paused ? Play : Pause}
          disabled={!writing}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? t("piecesResume") : t("piecesPause")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={RotateCcw}
          onClick={() => {
            setLength(0)
            setPaused(false)
          }}
        >
          {t("piecesReplay")}
        </Button>
      </div>
      {/* A new instance per replay: one that wrote stays cut in blocks. */}
      <Markdown
        key={length === 0 ? "start" : "written"}
        source={WRITING_ANSWER.slice(0, length)}
        streaming={writing}
        codeAction={runAction}
      />
    </div>
  )
}

/** What a finished code block lets me do here: nothing, shown. */
const runAction = () => <RunButton />

const RunButton = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <Button size="sm" variant="ghost" icon={Play}>
      {t("piecesRun")}
    </Button>
  )
}
