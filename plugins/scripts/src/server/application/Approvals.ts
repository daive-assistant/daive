import { Refused } from "@daive/sdk/contracts"
import { PluginFiles, Sessions } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, type Stream, SubscriptionRef } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { approvalOfFolder, type FileFingerprint } from "../../shared/folderDigest.ts"
import {
  APPROVALS_FILE,
  APPROVALS_SPEC,
  approvalOf,
  type Change,
  changeSince,
  isApproved,
  withApproval,
} from "../domain/approvals.ts"
import { authorWorking } from "./Author.ts"
import { digestOfFingerprints, sha256 } from "./folderFiles.ts"

/**
 * The scripts I approved on this machine, kept in `approvals.json` of the plugin's data folder
 * (never in git: an approval is mine, here). This service is the one writer of that file, and
 * `approve` its one write. Two callers only: `SaveScript` (I saved it in Daive's editor) and the
 * `script` kind (I launched it, or said yes on the card of a script that changed). No call a
 * script or a session can make reaches it (`test/doors.test.ts`).
 *
 * Nothing is approved while Claude is in a turn in the script's folder (its Author, docked beside
 * the editor): what it writes then, I have not seen. `approve` refuses, whichever gesture of mine
 * asked, and says why.
 *
 * What reads an approval beside a run (the catalog's `waitsAlone`) follows `changes`: it tells at
 * once, and again after each approval, since this service is the file's one writer.
 *
 * A file a newer Daive wrote is never overwritten: nothing is then approved, and nothing is
 * recorded, so that a rule alone asks me each time.
 */
export class Approvals extends Context.Service<
  Approvals,
  {
    /** Whether the script `name` is approved as the folder that reads as `fingerprints`. */
    readonly isApproved: (
      name: string,
      fingerprints: ReadonlyArray<FileFingerprint>,
    ) => Effect.Effect<boolean>
    /**
     * Whether the script `name` is approved as the folder of digest `digest` (`Scripts`'s own: that of
     * its fingerprints).
     */
    readonly isApprovedAs: (name: string, digest: string) => Effect.Effect<boolean>
    /**
     * Tells at once, then after each approval: the approvals changed, read them again. The value is
     * a count, and says nothing else.
     */
    readonly changes: Stream.Stream<number>
    /** What changed in the folder of `name`, read as `fingerprints`, since I approved it. */
    readonly changeOf: (
      name: string,
      fingerprints: ReadonlyArray<FileFingerprint>,
    ) => Effect.Effect<Change>
    /**
     * Approves the script `name` as the folder that reads as `fingerprints`, now. Refused while
     * one of its Author's conversations is in a turn.
     */
    readonly approve: (
      name: string,
      fingerprints: ReadonlyArray<FileFingerprint>,
    ) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-scripts/Approvals") {
  static readonly layer = Layer.effect(
    Approvals,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const sessions = yield* Sessions
      // Opened at its first use, not at start, so that a sandbox's seed can write it before.
      const opened = yield* Effect.cached(
        files.file(APPROVALS_FILE, APPROVALS_SPEC).pipe(
          Effect.tapError((tooNew) =>
            Effect.logWarning(
              `The scripts' approvals were written by a newer Daive (${tooNew.path}): no script starts alone.`,
            ),
          ),
          Effect.option,
          Effect.map((file) => (file._tag === "Some" ? file.value : null)),
        ),
      )

      const revision = yield* SubscriptionRef.make(0)

      return Approvals.of({
        changes: SubscriptionRef.changes(revision),
        isApprovedAs: Effect.fn("scripts.Approvals.isApprovedAs")(function* (
          name: string,
          digest: string,
        ) {
          const held = yield* opened
          if (held === null) return false
          return isApproved(yield* held.read, name, digest)
        }),
        isApproved: Effect.fn("scripts.Approvals.isApproved")(function* (
          name: string,
          fingerprints: ReadonlyArray<FileFingerprint>,
        ) {
          const held = yield* opened
          if (held === null) return false
          return isApproved(yield* held.read, name, digestOfFingerprints(fingerprints))
        }),
        changeOf: Effect.fn("scripts.Approvals.changeOf")(function* (
          name: string,
          fingerprints: ReadonlyArray<FileFingerprint>,
        ) {
          const held = yield* opened
          const approval = held === null ? undefined : approvalOf(yield* held.read, name)
          return changeSince(approval, fingerprints)
        }),
        approve: Effect.fn("scripts.Approvals.approve")(function* (
          name: string,
          fingerprints: ReadonlyArray<FileFingerprint>,
        ) {
          if (authorWorking(yield* sessions.list, name)) {
            return yield* new Refused({ message: ScriptMessages.text("guard.authorWriting") })
          }
          const held = yield* opened
          if (held === null) return
          const at = yield* Clock.currentTimeMillis
          const approval = approvalOfFolder(fingerprints, at, sha256)
          yield* held.update((current) => withApproval(current, name, approval))
          yield* SubscriptionRef.update(revision, (count) => count + 1)
        }),
      })
    }),
  )
}
