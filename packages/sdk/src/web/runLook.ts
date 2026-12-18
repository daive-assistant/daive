import { type RunResult, type Text, verdictText } from "../contracts/index.ts"
import type { Tone } from "../ui/index.ts"

/**
 * How a declared verdict shows: tone and words (`core.run`), the same on every page and in every
 * plugin. A run's status shows by its state (`runMarkOf`, `WORK_LOOK`). Pure.
 */
export const VERDICT_LOOK: Readonly<
  Record<RunResult["verdict"], { readonly tone: Tone; readonly label: Text }>
> = {
  ok: { tone: "success", label: verdictText("ok") },
  blocked: { tone: "waiting", label: verdictText("blocked") },
  failed: { tone: "danger", label: verdictText("failed") },
}
