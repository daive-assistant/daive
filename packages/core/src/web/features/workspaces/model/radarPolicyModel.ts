import type { RadarPolicy } from "@daive/sdk/contracts"

/** The patterns typed one per line: trimmed, the blank lines dropped. */
export const ignoreOfText = (text: string): ReadonlyArray<string> =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")

/** The patterns as the field shows them, one per line. */
export const textOfIgnore = (ignore: ReadonlyArray<string>): string => ignore.join("\n")

/** What the radar fields of the form hold: the switch, and the patterns as typed. */
export interface RadarDraft {
  readonly watch: boolean
  readonly ignore: string
}

export const radarDraftOf = (policy: RadarPolicy): RadarDraft => ({
  watch: policy.watch,
  ignore: textOfIgnore(policy.ignore),
})

/** The policy a draft saves. */
export const radarPolicyOf = (draft: RadarDraft): RadarPolicy => ({
  watch: draft.watch,
  ignore: ignoreOfText(draft.ignore),
})

/** Whether two drafts save the same policy. */
export const sameRadarDraft = (a: RadarDraft, b: RadarDraft): boolean =>
  a.watch === b.watch &&
  JSON.stringify(ignoreOfText(a.ignore)) === JSON.stringify(ignoreOfText(b.ignore))
