import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  type SeedContext,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path, Schema } from "effect"
import { ScheduleMessages } from "../messages.ts"
import { DOCUMENT_VERSION, type ScheduleDocument, textOf } from "../shared/document.ts"
import { momentOf } from "../shared/entry.ts"
import { type Here, MACHINE_FILE_NAME, type MachineFile } from "../shared/machine.ts"
import { SchedulesPlugin } from "../shared/plugin.ts"

/** The folder every seeded schedule runs in: the workspace `api` of the core's `ready` seed. */
const API = { repo: null, name: "api" } as const

const EVERY_DAY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

/**
 * « Weekly digest »: the script `weekly-digest` every Monday at 09:00. The team's seed `schedules`
 * brings that script, its folder never approved here: its runs started alone wait for me. With
 * `ready` alone, the script is not there and the schedule says so.
 */
export const WEEKLY_DIGEST: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Weekly digest",
  when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
  action: "script:weekly-digest",
  inputs: { since: "7 days" },
  workspace: API,
}

/** « Merged yesterday »: a new session every day at 08:00, its message the whole task. */
export const MERGED_YESTERDAY: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Merged yesterday",
  when: { _tag: "Days", days: [...EVERY_DAY], at: ["08:00"] },
  action: "session:new",
  inputs: { message: "Summarize what merged yesterday in this repository, one line per change." },
  workspace: API,
}

/**
 * « Tidy the changelog »: the agent `tidy-the-changelog` every 15 minutes from 08:00 to 19:00, on
 * weekdays. The team's seed `schedules` brings that agent; with `ready` alone it is not there.
 */
export const TIDY_THE_CHANGELOG: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Tidy the changelog",
  when: {
    _tag: "Every",
    minutes: 15,
    between: ["08:00", "19:00"],
    days: ["mon", "tue", "wed", "thu", "fri"],
  },
  action: "agent:tidy-the-changelog",
  inputs: {},
  workspace: API,
}

/**
 * « Audit dependencies »: a teammate's, come with the repository. Off here until I turn it on: a
 * new session whose message I did not write.
 */
export const AUDIT_DEPENDENCIES: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Audit dependencies",
  when: { _tag: "Days", days: ["mon"], at: ["08:00"] },
  action: "session:new",
  inputs: {
    message:
      "List the dependencies of this repository that are out of date, with the version we use and the latest one. Change nothing.",
  },
  workspace: API,
}

/** « Release notes »: what a teammate pushes (`schedules/teammate-pushes`), off here. */
export const RELEASE_NOTES: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Release notes",
  when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["18:00"] },
  action: "session:new",
  inputs: { message: "Draft the release notes of what merged today, for the team." },
  workspace: API,
}

/** The schedules the seed writes, by name: the three on here, then the teammate's. */
export const SEEDED: Readonly<Record<string, ScheduleDocument>> = {
  "weekly-digest": WEEKLY_DIGEST,
  "merged-yesterday": MERGED_YESTERDAY,
  "tidy-the-changelog": TIDY_THE_CHANGELOG,
  "audit-dependencies": AUDIT_DEPENDENCIES,
}

/** The schedules the seed turns on here. */
export const ON_HERE: ReadonlyArray<string> = [
  "weekly-digest",
  "merged-yesterday",
  "tidy-the-changelog",
]

/** A schedule whose file a merge left in conflict: unreadable, with why. */
export const BROKEN = "nightly-tidy"

const BROKEN_TEXT = `{
  "version": 1,
  "label": "Nightly tidy",
<<<<<<< HEAD
  "when": { "_tag": "Days", "days": ["mon", "tue", "wed", "thu", "fri"], "at": ["07:00"] },
=======
  "when": { "_tag": "Days", "days": ["mon", "tue", "wed", "thu", "fri"], "at": ["06:30"] },
>>>>>>> main
  "action": "session:new",
  "inputs": { "message": "Tidy the branches merged this week." }
}
`

/** The name of the file the teammate pushes and edits. */
export const PUSHED = "release-notes"

/** Where `branch-without` keeps the folder while the other branch is checked out. */
const ELSEWHERE = "sandbox-other-branch"

/** `document` written as the plugin writes it, in `folder`. */
const writeSchedule = (folder: string, name: string, document: ScheduleDocument) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(folder, { recursive: true })
    yield* fs.writeFileString(path.join(folder, `${name}.json`), textOf(document))
  })

const encodeMachine = (file: MachineFile) => `${JSON.stringify(file, null, 2)}\n`

/**
 * The files of the schedules in the folder of what I write, and `machine.json` in the plugin's
 * data: three turned on here at the seed's time, one come with the repository (off here), one
 * whose file is broken. Written before the plugin's server reads them.
 */
const writeSeed = (seed: SeedContext<typeof SchedulesPlugin>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const now = yield* Clock.currentTimeMillis
    for (const [name, document] of Object.entries(SEEDED)) {
      yield* writeSchedule(seed.authoredDirectory, name, document)
    }
    yield* fs.writeFileString(path.join(seed.authoredDirectory, `${BROKEN}.json`), BROKEN_TEXT)
    const schedules: Record<string, Here> = {}
    for (const name of ON_HERE) {
      const document = SEEDED[name]
      if (document !== undefined) {
        schedules[name] = { on: true, from: now, when: momentOf(document.when) }
      }
    }
    yield* fs.makeDirectory(seed.dataDirectory, { recursive: true })
    yield* fs.writeFileString(
      path.join(seed.dataDirectory, MACHINE_FILE_NAME),
      encodeMachine({ version: 1, schedules }),
    )
  })

/** A teammate's schedule, pulled from git: it shows here, off, with Turn on here. */
const teammatePushes = defineCue({
  name: "teammate-pushes",
  description: ScheduleMessages.text("cue.teammatePushes"),
  routes: ["/*"],
  run: (_args: unknown, cue) => writeSchedule(cue.authoredDirectory, PUSHED, RELEASE_NOTES),
})

/**
 * The teammate moves « Merged yesterday » from 08:00 to 09:00, pulled from git: it rings from now
 * on, never late for the time it no longer has, and a yes to start it alone is asked again.
 */
const teammateEdits = defineCue({
  name: "teammate-edits",
  description: ScheduleMessages.text("cue.teammateEdits"),
  routes: ["/*"],
  run: (_args: unknown, cue) =>
    writeSchedule(cue.authoredDirectory, "merged-yesterday", {
      ...MERGED_YESTERDAY,
      when: { _tag: "Days", days: [...EVERY_DAY], at: ["09:00"] },
    }),
})

/**
 * A branch without the folder `schedules/` is checked out: every schedule's file is gone, its rule
 * kept, disabled. `{ "back": true }` checks the first branch out again: all comes back as it was.
 */
const branchWithout = defineCue({
  name: "branch-without",
  description: ScheduleMessages.text("cue.branchWithout"),
  args: Schema.Struct({ back: Schema.optionalKey(Schema.Boolean) }),
  routes: ["/*"],
  run: ({ back }, cue) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const elsewhere = path.join(cue.dataDirectory, ELSEWHERE)
      const [from, to] =
        back === true ? [elsewhere, cue.authoredDirectory] : [cue.authoredDirectory, elsewhere]
      if (!(yield* fs.exists(from))) return
      yield* fs.remove(to, { recursive: true }).pipe(Effect.ignore)
      yield* fs.makeDirectory(path.dirname(to), { recursive: true })
      yield* fs.rename(from, to)
    }),
})

/** What Claude proposes in `propose-schedule`: a new session every Friday at 17:00, in `api`. */
export const FRIDAY_WRAP_UP = {
  label: "Friday wrap-up",
  when: "every friday at 17:00",
  message: "List what I left unfinished this week, one line for each.",
  workspace: "api",
} as const

/**
 * Claude proposes a schedule (`/conversation propose-schedule`): it shows as a card with its next
 * times and the week it would have had; nothing exists until I click Create.
 */
export const PROPOSE_CONVERSATION = conversation("propose-schedule", {
  turns: [
    [
      step.say("You could have this written down as a schedule."),
      step.callDaive(SchedulesPlugin.tools.propose_schedule, FRIDAY_WRAP_UP),
      step.say("It is not created yet: create it from the card, or open it to change it."),
    ],
  ],
})

/** What Claude writes first in `propose-schedule-again`: a moment that says no time. */
export const UNCLEAR_WHEN = "whenever it suits me"

/**
 * Claude proposes a moment that says no time, reads the examples the tool answers with, and says it
 * again (`/conversation propose-schedule-again`).
 */
export const PROPOSE_AGAIN_CONVERSATION = conversation("propose-schedule-again", {
  turns: [
    [
      step.callDaive(SchedulesPlugin.tools.propose_schedule, {
        ...FRIDAY_WRAP_UP,
        when: UNCLEAR_WHEN,
      }),
      step.say("That time is not one Daive reads; I say it again."),
      step.callDaive(SchedulesPlugin.tools.propose_schedule, FRIDAY_WRAP_UP),
    ],
  ],
})

/** What the author writes in the draft: a new session every weekday at 18:00, in `api`. */
export const EVENING_LIST: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Evening list",
  when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["18:00"] },
  action: "session:new",
  inputs: { message: "List what I left unfinished today, one line for each. Change nothing." },
  workspace: API,
}

/**
 * Claude writing a new schedule with me, docked beside the editor, as every session of the
 * schedules' author plays it in the sandbox: it reads what there is to run and where, writes the
 * draft, and checks it. It creates nothing: I do, from the form.
 */
export const AUTHOR_CONVERSATION = conversation("schedule-author", {
  plays: { origin: { plugin: "schedules", kind: "author" } },
  turns: [
    [
      step.callDaive(SchedulesPlugin.tools.find_actions, {}),
      step.callDaive(SchedulesPlugin.tools.find_workspaces, {}),
      step.say("No action of the project does this: a new session does, with the whole task."),
      step.writeFile("schedule.json", textOf(EVENING_LIST)),
      step.callDaive(SchedulesPlugin.tools.check_schedule, {}),
      step.say("The form is filled in: every weekday at 18:00, in api. Read it, then create it."),
    ],
  ],
})

/** The cues of the schedules' sandbox, as `daive happen schedules/<name>` plays them. */
export const CUES = { teammatePushes, teammateEdits, branchWithout } as const

/** Only the sandbox loads this: the schedules of a team's project, and what a teammate does. */
export default defineSandboxPlugin(SchedulesPlugin, {
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready") return
      yield* writeSeed(seed)
    }),
  cues: [teammatePushes, teammateEdits, branchWithout],
  conversations: [AUTHOR_CONVERSATION, PROPOSE_CONVERSATION, PROPOSE_AGAIN_CONVERSATION],
})
