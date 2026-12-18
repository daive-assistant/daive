import { DateTime, Effect, FileSystem, Layer, Option } from "effect"
import { zoneOfLink } from "../domain/clockFile.ts"
import { LocalZone } from "../ports/LocalZone.ts"

/** Where the machine says its zone: a link into the zone database. */
const LOCALTIME = "/etc/localtime"

/** What the platform's own `Intl` says, the zone this process started in, at worst `UTC`. */
const intlZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/**
 * The machine's zone, read again at each look from the link `/etc/localtime` (what follows
 * `zoneinfo/`), so that a change of the system's zone is seen without a restart; else what `Intl`
 * says. Never `process.env`.
 */
export const SystemZone: Layer.Layer<LocalZone, never, FileSystem.FileSystem> = Layer.effect(
  LocalZone,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return LocalZone.of({
      now: fs.readLink(LOCALTIME).pipe(
        Effect.map((target) => {
          const zone = zoneOfLink(target)
          return zone !== null && Option.isSome(DateTime.zoneMakeNamed(zone)) ? zone : intlZone()
        }),
        Effect.orElseSucceed(intlZone),
      ),
    })
  }),
)
