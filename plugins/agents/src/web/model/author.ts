import { draftOfLabel, isUnderWay, type Session } from "@daive/sdk/contracts"

/** The origin of the author's sessions: this plugin, kind `author`. */
const AUTHOR = { plugin: "agents", kind: "author" } as const

/** The drafts one of the author's sessions is in a turn in, by id. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (one.origin?.plugin !== AUTHOR.plugin || one.origin.kind !== AUTHOR.kind) return []
      const draft = draftOfLabel(one.origin.label)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )
