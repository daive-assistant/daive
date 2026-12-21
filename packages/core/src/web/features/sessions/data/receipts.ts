import { type KnownChecks, VOCABULARY_ONLY } from "@daive/sdk/contracts"
import { DaiveClient } from "@daive/sdk/web"
import { Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { preferencesAtom } from "../../settings/index.ts"
import { sessionAtom } from "./sessions.ts"

const SEPARATOR = "\u0000"

/** One read of what the folder of a session calls its checks (`ListReceiptChecks`), by its key. */
const readAtom = Atom.family((key: string) =>
  DaiveClient.query("ListReceiptChecks", { id: key.slice(0, key.indexOf(SEPARATOR)) }),
)

/**
 * What the folder of the session `id` calls its checks, beyond the vocabulary: the scripts of its
 * `package.json`, and my own list (Settings › Sessions). It is read again when my list changes
 * and when the session starts or ends a turn (`updatedAt`), so a script added meanwhile counts
 * and a receipt already on screen follows. The vocabulary alone until the first read, and what was
 * read last while the next one is on its way. The very same object while nothing changed.
 */
export const receiptChecksAtom = Atom.family((id: string) =>
  Atom.make((get): KnownChecks => {
    const preferences = get(preferencesAtom)
    const mine = AsyncResult.isSuccess(preferences)
      ? JSON.stringify(preferences.value.sessions.checks)
      : ""
    const session = get(sessionAtom(id))
    const read = get(readAtom(`${id}${SEPARATOR}${mine}${SEPARATOR}${session?.updatedAt ?? 0}`))
    const before = Option.getOrUndefined(get.self<KnownChecks>())
    if (!AsyncResult.isSuccess(read)) return before ?? VOCABULARY_ONLY
    return before !== undefined && JSON.stringify(before) === JSON.stringify(read.value)
      ? before
      : read.value
  }),
)
