import type { ReloadNote } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * How long a write of a session waits for what Daive did with it (the swap of the plugin it
 * belongs to) before its result goes back to Claude without a word.
 */
export const AFTER_WRITE_WAIT_MS = 4_000

/**
 * What Daive did with a file a session wrote: the swap of the plugin it belongs to, which only
 * the app sees. Its adapter is in `app/` (`app/WriteNotes.ts`), filled once the plugins exist;
 * `SilentWriteNotes` says nothing of any write.
 */
export class WriteNotes extends Context.Service<
  WriteNotes,
  {
    /**
     * What Daive did with a write of `file` (absolute) at `at` (epoch ms): the swap of its plugin
     * that began after it, waited for `AFTER_WRITE_WAIT_MS` at most. `null` at once when nothing
     * reloads for it (no server watched, not a file of a plugin it reloads), `null` after the wait
     * when no swap began.
     */
    readonly noteOf: (file: string, at: number) => Effect.Effect<ReloadNote | null>
  }
>()("@daive/core/server/sessions/WriteNotes") {}
