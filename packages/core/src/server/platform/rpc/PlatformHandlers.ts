import { PlatformRpcs } from "@daive/sdk/contracts"
import { Clock, Effect, Schedule, Stream } from "effect"
import { AppInfo } from "../AppInfo.ts"

/** How often the web is told the server is still there (its connection banner). */
export const HEARTBEAT_EVERY = "3 seconds"

/** `PlatformRpcs`: each handler hands over to a platform service. */
export const PlatformHandlers = PlatformRpcs.toLayer(
  Effect.gen(function* () {
    const info = yield* AppInfo
    return PlatformRpcs.of({
      ListAppInfo: () =>
        Effect.succeed({
          mode: info.mode,
          version: info.version,
          project: info.project,
          home: info.home,
          port: info.port,
          startedAt: info.startedAt,
        }),
      WatchHeartbeat: () =>
        Stream.fromEffectSchedule(
          Effect.map(Clock.currentTimeMillis, (at) => ({ at })),
          Schedule.spaced(HEARTBEAT_EVERY),
        ),
    })
  }),
)
