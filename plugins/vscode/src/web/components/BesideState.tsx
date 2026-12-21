import type { Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, CopyChip, EmptyState, ErrorState, Skeleton } from "@daive/sdk/ui"
import { Code, Power } from "lucide-react"
import { useEffect, useState } from "react"
import { VsCodeMessages } from "../../messages.ts"
import type { Beside } from "../../shared/index.ts"

/** How long a start may take before the side says that the first one is longer. */
const SLOW_AFTER_MS = 10_000

/** The commands Daive shows, never runs: it installs nothing. */
export const INSTALL_MAC = "brew install code-server"
export const INSTALL_LINUX = "curl -fsSL https://code-server.dev/install.sh | sh"
export const UPGRADE = "brew upgrade code-server"

/** The command that installs code-server on this machine, as its guide gives it. */
const installCommand = (): string =>
  typeof navigator !== "undefined" && /Linux/.test(navigator.userAgent)
    ? INSTALL_LINUX
    : INSTALL_MAC

/**
 * The shape of VS Code while it is not there yet: a bar of tabs, the explorer, the lines. `label`
 * says what happens, aloud always, on the screen when `shown`.
 */
export const EditorSkeleton = ({
  label,
  shown,
  after,
}: {
  readonly label: string
  readonly shown: boolean
  readonly after?: string | null
}) => (
  <div aria-busy className="absolute inset-0 flex min-h-0 flex-col gap-3 p-3">
    <span className={shown ? "text-small text-secondary" : "sr-only"}>{label}</span>
    {after === null || after === undefined ? null : (
      <span className="text-small text-tertiary">{after}</span>
    )}
    <Skeleton className="h-6 w-2/3" />
    <div className="flex min-h-0 flex-1 gap-3">
      <Skeleton className="h-full w-1/5" />
      <Skeleton className="h-full flex-1" />
    </div>
  </div>
)

/** `Starting VS Code`, then, after 10 s, that the first start takes longer. */
const Starting = ({ since }: { readonly since: number }) => {
  const t = useT(VsCodeMessages)
  const [slow, setSlow] = useState(() => Date.now() - since >= SLOW_AFTER_MS)
  useEffect(() => {
    if (slow) return
    const timer = setTimeout(() => setSlow(true), Math.max(0, since + SLOW_AFTER_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [since, slow])
  return (
    <EditorSkeleton label={t("beside.starting")} shown after={slow ? t("beside.slow") : null} />
  )
}

/** Screen 4: code-server is not on this machine. What it is, the command to copy, my own window. */
export const BesideMissing = ({
  onWindow,
  onCheck,
}: {
  readonly onWindow: () => void
  readonly onCheck: () => void
}) => {
  const t = useT(VsCodeMessages)
  const command = installCommand()
  return (
    <EmptyState
      size="section"
      icon={Code}
      title={t("beside.missing")}
      description={
        <span className="flex flex-col items-center gap-3">
          {t("beside.missingHelp")}
          <CopyChip value={command} label={t("beside.copy")} />
        </span>
      }
      primary={
        <Button variant="primary" onClick={onWindow}>
          {t("beside.openInMine")}
        </Button>
      }
      secondary={
        <Button variant="ghost" onClick={onCheck}>
          {t("settings.checkAgain")}
        </Button>
      }
    />
  )
}

/**
 * Every state of VS Code beside the conversation that is not its frame: starting, missing, too old,
 * failed, stopped while I look, or refused (a folder gone). `null` when the frame shows.
 */
export const BesideState = ({
  beside,
  refusal,
  stoppedHere,
  onStart,
  onWindow,
  onCheck,
}: {
  readonly beside: Beside | null
  /** Why opening this folder was refused, when it was. */
  readonly refusal: Text | null
  /** It stopped while this side showed it. */
  readonly stoppedHere: boolean
  readonly onStart: () => void
  readonly onWindow: () => void
  readonly onCheck: () => void
}) => {
  const t = useT(VsCodeMessages)
  const text = useText()
  if (beside === null) return <EditorSkeleton label={t("beside.starting")} shown={false} />
  if (refusal !== null && (beside._tag === "Ready" || beside._tag === "Stopped")) {
    return (
      <ErrorState
        title={t("open.failed")}
        message={text(refusal)}
        onRetry={onStart}
        secondary={
          <Button variant="ghost" onClick={onWindow}>
            {t("beside.openInMine")}
          </Button>
        }
      />
    )
  }
  switch (beside._tag) {
    case "Missing":
      return <BesideMissing onWindow={onWindow} onCheck={onCheck} />
    case "TooOld":
      return (
        <EmptyState
          size="section"
          icon={Code}
          title={t("beside.tooOld", { found: beside.found, needed: beside.needed })}
          description={<CopyChip value={UPGRADE} label={t("beside.copy")} />}
          primary={
            <Button variant="primary" onClick={onWindow}>
              {t("beside.openInMine")}
            </Button>
          }
          secondary={
            <Button variant="ghost" onClick={onCheck}>
              {t("settings.checkAgain")}
            </Button>
          }
        />
      )
    case "Failed":
      return (
        <ErrorState
          title={t("beside.failed")}
          message={text(beside.message)}
          {...(beside.detail === null ? {} : { detail: beside.detail })}
          onRetry={onStart}
          secondary={
            <Button variant="ghost" onClick={onWindow}>
              {t("beside.openInMine")}
            </Button>
          }
        />
      )
    case "Starting":
      return <Starting since={beside.since} />
    case "Stopped":
      if (stoppedHere && !beside.idle) {
        return (
          <EmptyState
            size="section"
            icon={Power}
            title={t("beside.stopped")}
            primary={
              <Button variant="primary" onClick={onStart}>
                {t("beside.startAgain")}
              </Button>
            }
          />
        )
      }
      return <EditorSkeleton label={t("beside.starting")} shown={false} />
    case "Ready":
      return null
  }
}
