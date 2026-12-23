import type { Connection } from "@daive/sdk/server"
import { PluginSettings } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import type { NotionState, OpenedPage } from "../../shared/index.ts"
import type { NotionConnection } from "../adapters/rest.ts"
import { SHOWN_FOR_MS } from "../domain/shown.ts"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import type { Notes } from "./notes.ts"
import { readSettings } from "./settings.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"

/**
 * What `WatchNotion` says: every part of the plugin gathered, on every change of one. It keeps
 * nothing of its own.
 */
export const makeState = (input: {
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly drifts: Drifts
  readonly notes: Notes
}): Effect.Effect<Stream.Stream<NotionState>, never, PluginSettings> =>
  Effect.gen(function* () {
    const { connection, follows, shown, sources, drifts, notes } = input
    const settings = yield* PluginSettings

    /** What is shown because I opened it: a page I follow is shown by that, for good. */
    const mineAlone = () =>
      shown.opened().filter(({ page }) => shown.why(page)?._tag !== "Followed")

    const opened = Effect.suspend(() =>
      Effect.forEach(mineAlone(), ({ page: id, at }) =>
        Effect.map(sources.held(id), (held): OpenedPage => {
          const why = shown.why(id)
          return {
            id,
            title: held?.page.title ?? null,
            icon: held?.page.icon ?? null,
            key: held?.page.key ?? null,
            at,
            until: why?._tag === "Opened" ? why.until : at + SHOWN_FOR_MS,
          }
        }),
      ),
    )

    const now = Effect.gen(function* () {
      if ((yield* connection.optional) === null) return { _tag: "NotConfigured" } as const
      const { allowWrites } = yield* Effect.provideService(readSettings, PluginSettings, settings)
      const account = sources.account()
      return {
        _tag: "Ready",
        me: account?.user ?? null,
        workspace: account?.workspace.name ?? null,
        failure: sources.failure(),
        followed: yield* sources.states,
        opened: yield* opened,
        notes: { follow: follows.notes()?.id ?? null, drafts: notes.drafts() },
        drifted: drifts.drifted(),
        writes: allowWrites,
      } as const
    })

    return Stream.mergeAll(
      [
        connection.changes,
        follows.changes,
        shown.changes,
        sources.changes,
        drifts.changes,
        notes.changes,
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.debounce("50 millis"),
      Stream.mapEffect(() => now),
    )
  })
