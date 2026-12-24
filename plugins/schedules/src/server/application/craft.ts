import { type Issue, upcoming } from "@daive/sdk/contracts"
import { formatters } from "@daive/sdk/i18n"
import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Clock, Effect, Layer } from "effect"
import { actionInfoOf } from "../../shared/actions.ts"
import { scheduleIssues } from "../../shared/document.ts"
import { SchedulesPlugin } from "../../shared/plugin.ts"
import { scheduleRoute } from "../../shared/routes.ts"
import { SCHEDULE_REFERENCE } from "./Author.ts"
import { makeRemoveSchedule } from "./removal.ts"
import { ScheduleRules } from "./ScheduleRules.ts"
import { ScheduleStore } from "./ScheduleStore.ts"
import { localZone } from "./zone.ts"

const { find_actions, find_workspaces } = SchedulesPlugin.tools

/** How many next times a check gives. */
const NEXT_TIMES = 5

/** My schedules, given to Dave. One it writes is off here until I turn it on, as after a pull. */
export const ScheduleCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* ScheduleStore
    const scheduleRules = yield* ScheduleRules
    const removeSchedule = yield* makeRemoveSchedule
    yield* (yield* Crafts).register({
      name: "schedule",
      description:
        "Something that runs at a time: an agent, a script, a workflow or a new session, every few minutes, day, week or month.",
      folder: store.folder,
      files: "<name>.json",
      reference: Effect.succeed(SCHEDULE_REFERENCE),
      tools: [find_actions.fullName, find_workspaces.fullName],
      list: Effect.gen(function* () {
        yield* store.refresh
        const zone = yield* localZone
        const now = yield* Clock.currentTimeMillis
        const catalog = yield* scheduleRules.catalog
        return (yield* scheduleRules.entries)
          .filter((one) => one.state !== "gone")
          .map(({ name, document, issues, here }) => {
            const found: ReadonlyArray<Issue> =
              document === null
                ? issues
                : scheduleIssues(document, actionInfoOf(catalog, document.action), zone, now)
            return {
              name,
              label: document?.label.trim() || name,
              problems: problemsForModel(found),
              ...(here?.on === true
                ? {}
                : { waits: "The person turns it on on this machine, on its page: it is off." }),
              route: scheduleRoute(name),
            }
          })
      }),
      check: (name) =>
        Effect.gen(function* () {
          const document = (yield* store.current).find((one) => one.name === name)?.document
          if (document == null) return { next: [] }
          const zone = yield* localZone
          const words = formatters("en", { timeZone: zone })
          return {
            zone,
            next: upcoming(document.when, yield* Clock.currentTimeMillis, NEXT_TIMES, zone).map(
              (at) => `${words.longDate(at)}, ${words.time(at)}`,
            ),
          }
        }),
      remove: (name) => removeSchedule({ name, base: null, forget: false }),
    })
  }),
)
