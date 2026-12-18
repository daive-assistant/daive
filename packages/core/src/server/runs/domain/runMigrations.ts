import { type Grant, ME_GRANT, ROOT } from "@daive/sdk/contracts"

/** What a run of version 1 says of who launched it, as far as its grant needs. */
interface V1Run {
  readonly attended?: unknown
  readonly parent?: unknown
  readonly launchedBy?: unknown
}

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)

/**
 * The grant of a run kept before grants were: closed whenever the file alone does not say I was
 * behind it. `maxMode: "auto"` for `rule` and `nobody`: my mode of then is not known, and a
 * session's opening mode is capped by my mode of now anyway. A step becomes `rule`.
 */
export const legacyRunGrant = (run: V1Run): Grant => {
  if (run.attended === false) return { ...ROOT, behind: "nobody", maxMode: "auto", gesture: false }
  const by = isRecord(run.launchedBy) ? run.launchedBy : {}
  const mine = by._tag === "Me" || (by._tag === "Rule" && by.released === true)
  if (mine) return { ...ME_GRANT, gesture: run.parent === null }
  return { ...ROOT, behind: "rule", maxMode: "auto", gesture: false }
}

/** `launchedBy` without what version 1 kept to authorize (`approved`). */
const toldOnly = (launchedBy: unknown): unknown => {
  if (!isRecord(launchedBy)) return launchedBy
  const { approved: _approved, ...rest } = launchedBy
  return rest
}

/** A run of version 1 as version 2 keeps it: no `attended`, no `approved`, its `grant`. */
export const runV1toV2 = (run: unknown): unknown => {
  if (!isRecord(run)) return run
  const { attended: _attended, ...rest } = run
  return { ...rest, launchedBy: toldOnly(run.launchedBy), grant: legacyRunGrant(run) }
}

/** `runs/<id>.json`, 1 → 2. */
export const runFileV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  return { ...raw, version: 2, run: raw.run === null ? null : runV1toV2(raw.run) }
}

/** `runs.json`, 1 → 2: each line's `launchedBy` loses `approved`. */
export const runsIndexV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const runs = Array.isArray(raw.runs)
    ? raw.runs.map((line: unknown) =>
        isRecord(line) ? { ...line, launchedBy: toldOnly(line.launchedBy) } : line,
      )
    : raw.runs
  return { ...raw, version: 2, runs }
}
