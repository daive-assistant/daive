import type { CueInfo } from "@daive/sdk/contracts"

/**
 * The cues of the current page first, then the others, each in the order the sandbox lists
 * them. `concerns` says whether a cue's route pattern, under its plugin's pages, is the page shown.
 */
export const cuesByPage = (
  cues: ReadonlyArray<CueInfo>,
  concerns: (cue: CueInfo, route: string) => boolean,
): { readonly here: ReadonlyArray<CueInfo>; readonly others: ReadonlyArray<CueInfo> } => {
  const isHere = (cue: CueInfo) => (cue.routes ?? []).some((route) => concerns(cue, route))
  return { here: cues.filter(isHere), others: cues.filter((cue) => !isHere(cue)) }
}
