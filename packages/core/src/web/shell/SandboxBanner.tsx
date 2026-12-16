import { useT } from "@daive/sdk/i18n/react"
import { MiddleTruncate } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FlaskConical } from "lucide-react"
import { ShellMessages } from "../messages.ts"
import { appInfoAtom } from "./appInfo.ts"

/**
 * In sandbox mode, a line at the very top of every page: "Sandbox: nothing leaves this machine",
 * then its home, cut in its middle. Nothing otherwise.
 */
export const SandboxBanner = () => {
  const t = useT(ShellMessages)
  const info = useAtomValue(appInfoAtom)
  if (!AsyncResult.isSuccess(info) || info.value.mode !== "sandbox") return null
  return (
    <div
      role="note"
      className="flex h-7 shrink-0 items-center justify-center gap-2 bg-waiting-soft px-4 text-small text-primary"
    >
      <FlaskConical aria-hidden className="size-3.5 shrink-0" />
      <span className="shrink-0">{t("sandbox")}</span>
      <span aria-hidden className="shrink-0 text-tertiary">
        ·
      </span>
      {/* The temporary folder's own name, at its end, is what tells two sandboxes apart. */}
      <MiddleTruncate text={info.value.home} className="min-w-0" />
    </div>
  )
}
