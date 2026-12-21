import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  CopyChip,
  ErrorState,
  PreferenceCard,
  PreferenceRow,
  Skeleton,
} from "@daive/sdk/ui"
import { useHost } from "@daive/sdk/web"
import { RegistryContext, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CircleSlash,
  LoaderCircle,
  RefreshCw,
  Square,
} from "lucide-react"
import { type ReactNode, useContext } from "react"
import { VsCodeMessages } from "../../messages.ts"
import type { EditorsState } from "../../shared/index.ts"
import {
  addCompanion,
  checkEditorsAtom,
  copyMySettings,
  editorsAtom,
  stopBesideAtom,
} from "../data/editors.ts"
import { INSTALL_LINUX, INSTALL_MAC, UPGRADE } from "./BesideState.tsx"

/** The Daive extension in my editor: added, missing or out of date, with what makes it current. */
const CompanionLine = ({
  companion,
}: {
  readonly companion: "missing" | "old" | "current" | "unknown"
}) => {
  const t = useT(VsCodeMessages)
  const registry = useContext(RegistryContext)
  const host = useHost()
  if (companion === "unknown") return null
  if (companion === "current") {
    return (
      <span className="inline-flex items-center gap-1.5">
        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
        {t("companion.added")}
      </span>
    )
  }
  const missing = companion === "missing"
  const Icon = missing ? CircleAlert : RefreshCw
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Icon aria-hidden className="size-3.5 shrink-0 text-warning" />
      {t(missing ? "companion.missing" : "companion.old")}
      <Button variant="secondary" size="sm" onClick={() => addCompanion(registry, host)}>
        {t(missing ? "companion.add" : "companion.update")}
      </Button>
    </span>
  )
}

/** « My VS Code »: the editor found, or none and what was looked for, with « Check again ». */
const MineRow = ({ state }: { readonly state: EditorsState }) => {
  const t = useT(VsCodeMessages)
  const check = useAtomSet(checkEditorsAtom)
  const again = (
    <Button variant="secondary" size="sm" onClick={() => check({ payload: undefined })}>
      {t("settings.checkAgain")}
    </Button>
  )
  if (state.mine === null) {
    return (
      <PreferenceRow
        title={t("settings.mine")}
        description={
          <span className="inline-flex items-center gap-1.5">
            <CircleSlash aria-hidden className="size-3.5 shrink-0" />
            {t("settings.none")}
          </span>
        }
        note={
          <span className="text-secondary">
            {t("settings.lookedFor", { programs: state.looked.join(", ") })}
          </span>
        }
        control={again}
      />
    )
  }
  return (
    <PreferenceRow
      title={t("settings.mine")}
      description={
        <span className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-1.5">
            <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
            {t("settings.found", {
              name: state.mine.name,
              version: state.mine.version ?? "",
              program: state.mine.program,
            })}
          </span>
          <CompanionLine companion={state.mine.companion} />
        </span>
      }
      control={again}
    />
  )
}

/** A line of the « Beside » row: its icon (a status is never told by color alone), its words. */
const Line = ({
  icon: Icon,
  tone,
  children,
}: {
  readonly icon: typeof Circle
  readonly tone: string
  readonly children: ReactNode
}) => (
  <span className="inline-flex flex-wrap items-center gap-1.5">
    <Icon aria-hidden className={`size-3.5 shrink-0 ${tone}`} />
    {children}
  </span>
)

/** « Beside »: code-server, as it is now, with what stops it or installs it. */
const BesideRow = ({ state }: { readonly state: EditorsState }) => {
  const t = useT(VsCodeMessages)
  const text = useText()
  const stop = useAtomSet(stopBesideAtom)
  const { beside } = state
  const windows = state.windows.filter((window) => window.beside).length
  const linux = typeof navigator !== "undefined" && /Linux/.test(navigator.userAgent)
  const description = (() => {
    switch (beside._tag) {
      case "Missing":
        return (
          <Line icon={Circle} tone="text-tertiary">
            {t("settings.besideMissing")}
            <CopyChip value={linux ? INSTALL_LINUX : INSTALL_MAC} label={t("beside.copy")} />
          </Line>
        )
      case "TooOld":
        return (
          <Line icon={CircleAlert} tone="text-warning">
            {t("settings.besideTooOld", { found: beside.found, needed: beside.needed })}
            <CopyChip value={UPGRADE} label={t("beside.copy")} />
          </Line>
        )
      case "Starting":
        return (
          <Line icon={LoaderCircle} tone="animate-spin text-secondary motion-reduce:animate-none">
            {t("settings.besideStarting")}
          </Line>
        )
      case "Ready":
        return (
          <Line icon={CircleDot} tone="text-success">
            {t("settings.besideRunning", { since: beside.since, windows })}
          </Line>
        )
      case "Stopped":
        return (
          <Line icon={Square} tone="text-tertiary">
            {beside.at === null
              ? t("settings.besideStopped")
              : beside.idle
                ? t("settings.besideIdle", { at: beside.at })
                : t("settings.besideStoppedAt", { at: beside.at })}
          </Line>
        )
      case "Failed":
        return (
          <Line icon={CircleAlert} tone="text-danger">
            {t("settings.besideFailed")} · {text(beside.message)}
          </Line>
        )
    }
  })()
  return (
    <PreferenceRow
      title={t("settings.beside")}
      description={description}
      control={
        beside._tag === "Ready" ? (
          <Button variant="secondary" size="sm" onClick={() => stop({ payload: undefined })}>
            {t("settings.besideStop")}
          </Button>
        ) : undefined
      }
    />
  )
}

/** « My settings »: when they were copied from my VS Code, and copying them again. */
const MySettingsRow = ({ state }: { readonly state: EditorsState }) => {
  const t = useT(VsCodeMessages)
  const registry = useContext(RegistryContext)
  const host = useHost()
  const { copied } = state
  return (
    <PreferenceRow
      title={t("settings.mySettings")}
      description={
        copied === null ? (
          <span className="text-secondary">{t("settings.notCopied")}</span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
            {t("settings.copiedFrom", { name: copied.from, at: copied.at })}
          </span>
        )
      }
      control={
        state.mine === null ? undefined : (
          <Button variant="secondary" size="sm" onClick={() => copyMySettings(registry, host)}>
            {t("settings.useAgain")}
          </Button>
        )
      }
    />
  )
}

/** Outside production: where this Daive's rendezvous is, for an editor started by hand. */
const RendezvousRow = ({ rendezvous }: { readonly rendezvous: string }) => {
  const t = useT(VsCodeMessages)
  return (
    <PreferenceRow
      title={t("settings.rendezvous")}
      description={<span className="break-all font-mono text-small">{rendezvous}</span>}
    />
  )
}

/** Settings › Plugins › VS Code, under the setting `where`: the editors of this machine. */
export const EditorsSettings = () => {
  const t = useT(VsCodeMessages)
  const editors = useAtomValue(editorsAtom)
  const check = useAtomSet(checkEditorsAtom)
  if (AsyncResult.isSuccess(editors)) {
    return (
      <PreferenceCard>
        <MineRow state={editors.value} />
        <BesideRow state={editors.value} />
        <MySettingsRow state={editors.value} />
        {editors.value.rendezvous === null ? null : (
          <RendezvousRow rendezvous={editors.value.rendezvous} />
        )}
      </PreferenceCard>
    )
  }
  if (AsyncResult.isFailure(editors)) {
    return (
      <ErrorState
        size="section"
        title={t("settings.unreadable")}
        onRetry={() => check({ payload: undefined })}
      />
    )
  }
  return (
    <PreferenceCard>
      <div aria-busy className="flex flex-col gap-2 px-4 py-3.5">
        <span className="sr-only">{t("settings.loading")}</span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-64" />
      </div>
    </PreferenceCard>
  )
}
