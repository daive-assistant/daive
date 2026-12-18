import {
  type DrawnOutput,
  isResultUrl,
  type RunResult,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Badge, Button, CopyButton } from "@daive/sdk/ui"
import { type CodeOf, Markdown } from "@daive/sdk/ui/content"
import { hrefOf, OutputView } from "@daive/sdk/web"
import {
  Brain,
  ChevronRight,
  CircleStop,
  Flag,
  Info,
  Play,
  Quote,
  Sparkles,
  TriangleAlert,
} from "lucide-react"
import type { ReactNode } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import { promptParts } from "../../model/conversationModel.ts"
import { useFold } from "./folds.tsx"

/**
 * A block laid out and painted only near sight, so that a long conversation scrolls smoothly;
 * sized meanwhile as it was last drawn.
 */
export const LAZY_BLOCK = "[content-visibility:auto] [contain-intrinsic-size:auto_6rem]"

/** What I wrote: a light violet bubble on the right, in Markdown; Copy on its left on hover. */
export const UserMessage = ({ text }: { readonly text: string }) => {
  const t = useT(SessionsWebMessages)
  return (
    <div className={`group flex items-start justify-end gap-1.5 ${LAZY_BLOCK}`}>
      <CopyButton
        value={text}
        label={t("copy")}
        className="mt-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
      />
      <div className="max-w-[85%] min-w-0 rounded-2xl rounded-br-md bg-selected px-3.5 py-2 break-words text-primary ring-1 ring-working-line/60 ring-inset [&>*>:first-child]:mt-0 [&>*>:last-child]:mb-0">
        <Markdown source={text} variant="conversation" />
      </div>
    </div>
  )
}

/** The mark of Claude beside an answer, where the conversation is wide enough (`@xl`). */
export const ClaudeMark = () => (
  <span
    aria-hidden
    className="mt-0.5 hidden size-6 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-brand-from to-brand-to text-primary-fg @xl:flex"
  >
    <Sparkles className="size-3" />
  </span>
)

/**
 * What the action that opened the session sent as its first message, the card of a message
 * from elsewhere: a bordered box, its header strip saying where it comes from with a link
 * to the run, its text folded past 240 px. What others wrote shows apart, quoted, as data Claude
 * read, never as the action's words or mine.
 */
export const ActionPrompt = ({
  text,
  run,
}: {
  readonly text: string
  /** The run that sent it. */
  readonly run: string | null
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <section
      aria-label={t("promptFromAction")}
      className={`group overflow-hidden rounded-lg border border-default bg-raised ${LAZY_BLOCK}`}
    >
      <header className="flex items-center gap-2 border-b border-subtle bg-sunken/50 px-3 py-1.5 text-small text-secondary">
        <Play aria-hidden className="size-3.5 shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate font-medium">{t("promptFromAction")}</span>
        <CopyButton
          value={text}
          label={t("copy")}
          className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        />
        {run === null ? null : (
          <a
            href={hrefOf(`/runs/${run}`)}
            className="shrink-0 font-medium text-accent underline-offset-2 hover:underline"
          >
            {t("promptSeeRun")}
          </a>
        )}
      </header>
      <div className="flex flex-col gap-2.5 px-3 py-2.5">
        {promptParts(text).map((part, index) =>
          part.from === "action" ? (
            <Markdown key={index} source={part.text} variant="compact" fold={{ maxHeight: 240 }} />
          ) : (
            <figure
              key={index}
              className="flex flex-col gap-1.5 rounded-lg border-l-2 border-strong bg-sunken px-3 py-2"
            >
              <figcaption className="flex items-center gap-1.5 text-caption text-tertiary">
                <Quote aria-hidden className="size-3.5 shrink-0" />
                {t("promptOthers")}
              </figcaption>
              <p className="max-h-60 overflow-y-auto text-small break-words whitespace-pre-wrap text-secondary">
                {part.text}
              </p>
            </figure>
          ),
        )}
      </div>
    </section>
  )
}

/** The blinking end of a text Claude is still writing, after its last block. */
const WRITING_CURSOR =
  "[&>*:last-child]:after:ml-0.5 [&>*:last-child]:after:inline-block [&>*:last-child]:after:h-4 [&>*:last-child]:after:w-1.5 [&>*:last-child]:after:translate-y-0.5 [&>*:last-child]:after:bg-secondary [&>*:last-child]:after:content-[''] motion-safe:[&>*:last-child]:after:animate-pulse"

/**
 * What Claude wrote: Markdown, flush in the answer's column (text-sm leading-relaxed). While it is
 * written (`streaming`), its finished blocks keep their nodes and a cursor ends it.
 */
export const AssistantMessage = ({
  text,
  codeAction,
  streaming = false,
  cut = false,
}: {
  readonly text: string
  /** What else its code blocks let me do (run them in my shell). */
  readonly codeAction?: ((code: CodeOf) => ReactNode) | undefined
  readonly streaming?: boolean
  /** I stopped it while it was written: what it wrote stays, greyed, without the cursor. */
  readonly cut?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <div className="group relative">
      <Markdown
        source={text}
        variant="conversation"
        codeAction={codeAction}
        streaming={streaming}
        className={cut ? "[&>div]:text-secondary" : streaming ? WRITING_CURSOR : undefined}
      />
      {/* Beside the text while the conversation has room for it, over its corner in a tile. */}
      <span className="absolute top-0 right-0 rounded-md bg-raised opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 @[800px]:-right-8 @[800px]:bg-transparent">
        <CopyButton value={text} label={t("copy")} />
      </span>
    </div>
  )
}

/**
 * Claude's thinking: a folded grey line, its open state kept with the conversation; while
 * live, "Thinking" and a violet brain that pulses.
 */
export const Thinking = ({
  text,
  live = false,
  foldKey,
}: {
  readonly text: string
  readonly live?: boolean
  /** Where its open state is kept: the same while written and once landed. */
  readonly foldKey: string
}) => {
  const t = useT(SessionsWebMessages)
  const [open, toggle] = useFold(foldKey, false)
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-fit items-center gap-1.5 rounded-sm text-small text-secondary transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
        <Brain
          aria-hidden
          className={`size-3.5 ${live ? "text-working-dot motion-safe:animate-pulse" : ""}`}
        />
        {live ? t("thinkingLive") : t("thinking")}
      </button>
      {open ? (
        <div className="mt-1.5 ml-1.5 border-l-2 border-default pl-3 text-secondary">
          <Markdown source={text} variant="compact" streaming={live} />
        </div>
      ) : null}
    </div>
  )
}

/**
 * The end of an answer: one quiet line "$0.08 · 42 s · 6 tools", its title saying what
 * it is; the error of a failed answer above it, in a red box.
 */
export const EndLine = ({
  error,
  costUsd,
  durationMs,
  tools,
  stoppedAt = null,
}: {
  readonly error: string | null
  readonly costUsd: number | null
  readonly durationMs: number | null
  readonly tools: number
  /** When I stopped it: the line says so first, in the warning tone. */
  readonly stoppedAt?: number | null
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const parts = [
    costUsd === null ? null : f.usd(costUsd),
    durationMs === null ? null : f.duration(durationMs),
    tools === 0 ? null : t("tools", { count: tools }),
  ].filter((part) => part !== null)
  return (
    <div className="flex flex-col gap-2">
      {error === null ? null : (
        <p className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-small text-danger">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words whitespace-pre-wrap">{error}</span>
        </p>
      )}
      {stoppedAt === null ? null : (
        <p className="flex items-center gap-1.5 text-small text-warning">
          <CircleStop aria-hidden className="size-3.5 shrink-0" />
          {t("endStopped", { time: f.time(stoppedAt) })}
        </p>
      )}
      {parts.length === 0 ? null : (
        <p
          className="truncate text-small text-tertiary tabular-nums"
          title={costUsd === null ? `${t("endHint")}\n${t("costUnknownHint")}` : t("endHint")}
        >
          {parts.join(" · ")}
        </p>
      )}
    </div>
  )
}

/** A sentence of Daive in the conversation: centered, quiet; an error in a red box. */
export const Notice = ({
  level,
  text,
}: {
  readonly level: "info" | "error"
  readonly text: Text
}) =>
  level === "error" ? (
    <p className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-small text-danger">
      <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">
        <TextView text={text} />
      </span>
    </p>
  ) : (
    <p className="flex items-center justify-center gap-1.5 text-center text-small text-tertiary">
      <Info aria-hidden className="size-3.5 shrink-0" />
      <TextView text={text} />
    </p>
  )

const VERDICT_TONES = { ok: "success", blocked: "waiting", failed: "danger" } as const

/** The words of Claude's verdict, the same as on a run's page. */
const VERDICT_KEYS = {
  ok: "verdictOk",
  blocked: "verdictBlocked",
  failed: "verdictFailed",
} as const

/** What the session declared at the end of its answer (an agent's verdict). */
export const ResultCard = ({
  verdict,
  data,
  drawn,
}: {
  readonly verdict: RunResult | null
  readonly data: Readonly<Record<string, Value>>
  /** How the session's spec draws its data; without it, as names and values. */
  readonly drawn?: DrawnOutput | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const fields = Object.entries(data)
  return (
    <section className="overflow-hidden rounded-lg border border-default bg-raised">
      <header className="flex items-center gap-2 border-b border-subtle bg-sunken/50 px-3 py-1.5 text-small">
        <Flag aria-hidden className="size-3.5 text-accent" />
        <span className="font-medium text-secondary">{t("resultTitle")}</span>
        {verdict === null ? null : (
          <Badge tone={VERDICT_TONES[verdict.verdict]}>{t(VERDICT_KEYS[verdict.verdict])}</Badge>
        )}
      </header>
      <div className="flex flex-col gap-2 px-3 py-2.5 text-body">
        {verdict === null ? null : <p className="text-primary">{verdict.summary}</p>}
        {verdict?.url == null || !isResultUrl(verdict.url) ? null : (
          <Button variant="link" href={verdict.url} target="_blank" className="w-fit text-small">
            {verdict.url}
          </Button>
        )}
        {drawn !== undefined && (verdict === null || verdict.verdict === "ok") ? (
          <div data-testid="session-output" className="border-t border-subtle pt-2">
            <OutputView drawn={drawn} outputs={data} />
          </div>
        ) : fields.length === 0 ? null : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
            {fields.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-secondary">{key}</dt>
                <dd className="min-w-0 truncate font-mono text-primary">
                  {typeof value === "string" ? value : JSON.stringify(value)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  )
}
