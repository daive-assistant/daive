import { PluginFiles } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer } from "effect"
import {
  APPROVALS_FILE,
  APPROVALS_SPEC,
  approvalOf,
  type Change,
  changeSince,
  isApproved,
  withApproval,
} from "../domain/approvals.ts"
import type { FileFingerprint } from "../domain/scriptFolder.ts"
import { digestOfFingerprints } from "./folderFiles.ts"

/**
 * The scripts I approved on this machine, kept in `approvals.json` of the plugin's data folder
 * (never in git: an approval is mine, here). This service is the one writer of that file, and
 * `approve` its one write. Two callers only: `SaveScript` (I saved it in Daive's editor) and the
 * `script` kind (I launched it, or said yes on the card of a script that changed). No call a
 * script or a session can make reaches it (`test/doors.test.ts`).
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
    /** What changed in the folder of `name`, read as `fingerprints`, since I approved it. */
    readonly changeOf: (
      name: string,
      fingerprints: ReadonlyArray<FileFingerprint>,
    ) => Effect.Effect<Change>
    /** Approves the script `name` as the folder that reads as `fingerprints`, now. */
    readonly approve: (
      name: string,
      fingerprints: ReadonlyArray<FileFingerprint>,
    ) => Effect.Effect<void>
  }
>()("@daive/plugin-scripts/Approvals") {
  static readonly layer = Layer.effect(
    Approvals,
    Effect.gen(function* () {
      const files = yield* PluginFiles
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

      return Approvals.of({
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
          const held = yield* opened
          if (held === null) return
          const at = yield* Clock.currentTimeMillis
          const digest = digestOfFingerprints(fingerprints)
          yield* held.update((current) =>
            withApproval(current, name, {
              digest,
              files: fingerprints.map(({ path, hash }) => ({ path, hash })),
              at,
            }),
          )
        }),
      })
    }),
  )
}
