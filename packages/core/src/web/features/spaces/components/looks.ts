import type { StageInfo } from "@daive/sdk/contracts"
import type { Tone } from "@daive/sdk/ui"

/** The tone of a stage, as its kind says it. */
export const STAGE_TONES: Readonly<Record<StageInfo["tone"], Tone>> = {
  ok: "success",
  warn: "warning",
  danger: "danger",
  neutral: "neutral",
}
