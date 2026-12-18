import { MessageCircleQuestionMark, Pause, Play, RotateCcw, Square } from "lucide-react"
import { useEffect, useState } from "react"
import { literal, RunMessages, WorkState } from "../../src/contracts/index.ts"
import { Markdown } from "../../src/ui/content/index.ts"
import { Button, IconButton, Section, SegmentedControl } from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { StateMark } from "../../src/web/StateMark.tsx"
import { WorkRow } from "../../src/web/WorkRow.tsx"
import { runMarkOf, sessionMarkOf } from "../../src/web/workLook.ts"
import { MoreGalleryMessages } from "./messages.ts"
import { WORK_ROWS, WRITING_ANSWER, WRITING_EVERY_MS, WRITING_STEP } from "./pieces.samples.ts"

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
        <States />
        <Rows />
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

/** The seven states, then the same with a word or an icon of their own, still, and alone. */
const States = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesStates")}</span>
      <div className="flex flex-wrap items-center gap-4">
        {WorkState.literals.map((state) => (
          <StateMark key={state} state={state} />
        ))}
      </div>
      <span className="text-caption text-tertiary">{t("piecesOwnWord")}</span>
      <div className="flex flex-wrap items-center gap-4">
        <StateMark {...runMarkOf({ status: "preparing" })} />
        <StateMark {...runMarkOf({ status: "running", abandoning: true })} />
        <StateMark {...sessionMarkOf("new", null)} />
        <StateMark {...sessionMarkOf("parked", null)} />
        <StateMark {...sessionMarkOf("paused", null)} />
        <StateMark {...sessionMarkOf("waiting", { kind: "question", subject: "" })} />
        <StateMark
          state="needsMe"
          word={RunMessages.text("status.waiting")}
          icon={MessageCircleQuestionMark}
        />
        <StateMark {...runMarkOf({ status: "cancelled" })} />
      </div>
      <span className="text-caption text-tertiary">{t("piecesStill")}</span>
      <div className="flex flex-wrap items-center gap-4">
        <StateMark state="working" still />
        <StateMark state="working" still iconOnly />
      </div>
      <span className="text-caption text-tertiary">{t("piecesIconOnly")}</span>
      <div className="flex flex-wrap items-center gap-3">
        {WorkState.literals.map((state) => (
          <StateMark key={state} state={state} iconOnly />
        ))}
        {WorkState.literals.map((state) => (
          <StateMark key={`sm-${state}`} state={state} iconOnly size="sm" />
        ))}
      </div>
    </div>
  )
}

/** A row of each kind and state, a link or not, with what it may carry. */
const Rows = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-tertiary">{t("piecesRows")}</span>
      <div className="flex flex-col rounded-lg border border-default bg-raised p-1">
        {WORK_ROWS.map((row, index) => (
          <WorkRow
            key={row.kind}
            kind={row.kind}
            mark={{ state: row.state }}
            title={literal(row.title)}
            detail={"detail" in row ? literal(row.detail) : null}
            why={"why" in row ? literal(row.why) : null}
            progress={"progress" in row ? row.progress : null}
            startedAt={"startedAt" in row ? row.startedAt : null}
            endedAt={"endedAt" in row ? row.endedAt : null}
            href={index % 2 === 0 ? "#pieces" : null}
            actions={
              row.state === "working" || row.state === "needsMe" ? (
                <IconButton size="sm" variant="ghost" icon={Square} label={t("piecesStop")} />
              ) : undefined
            }
          />
        ))}
      </div>
    </div>
  )
}
