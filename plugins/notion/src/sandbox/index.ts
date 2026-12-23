import { hintOfWorkspace } from "@daive/sdk/contracts"
import { toolOf } from "@daive/sdk/plugin"
import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
  type SeedContext,
  step,
} from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Layer, Path, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { NotionMessages as M } from "../messages.ts"
import { NotionPlugin } from "../shared/index.ts"
import {
  CONFORMANCE_CUES,
  CUE_PAGE,
  changed,
  down,
  emptied,
  limited,
  MANY_AT_MOST,
  many,
  pageEdited,
  propertyRemoved,
  propertyRenamed,
  READ_PAGE,
  rowTrashed,
  statusMoved,
  TRASHED_PAGE,
  unansweredNext,
  unshared,
  up,
} from "./cues.ts"
import { answer } from "./fake.ts"
import {
  ASKED_KEY,
  Asked,
  askedWith,
  FakeNotion,
  NOTHING_ASKED,
  pageNamed,
  Unanswered,
  userMention,
  WORLD_KEY,
} from "./state.ts"
import { ANA, FAKE_TOKEN, initialWorld, SALARY_ADDRESS, seededFollows, TASKS } from "./world.ts"

/** The fake's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis
  return yield* (yield* FakeStore).ref(WORLD_KEY, FakeNotion, () => initialWorld(now))
})

/** What the fake was asked, counted by route: what the tests read. */
const asked = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref(ASKED_KEY, Asked, () => NOTHING_ASKED)
})

/** Changes the world, then has the plugin read Notion again: what a cue shows, it shows now. */
const change = (f: (held: FakeNotion, now: number) => FakeNotion) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    yield* SubscriptionRef.update(yield* world, (held) => f(held, now))
    yield* (yield* SandboxControl).refreshSources(NotionPlugin.id)
  })

/**
 * The fake Notion: one route that answers every path of the API from the world (`fake.ts`). Each
 * request is counted by its route; a write it keeps, even one it answers with a 503, is recorded in
 * `FakeWrites` for the Devtools, on its page. The real one tells nobody of a write: neither does it.
 */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const log = yield* asked
    const writes = yield* FakeWrites
    return HttpRouter.add("*", "/v1/*", (request) =>
      Effect.gen(function* () {
        const body =
          request.method === "GET"
            ? null
            : yield* request.json.pipe(Effect.orElseSucceed(() => null))
        const now = yield* Clock.currentTimeMillis
        const found = yield* SubscriptionRef.modify(held, (current) => {
          const result = answer(current, {
            method: request.method,
            url: request.url,
            authorization: request.headers.authorization ?? null,
            version: request.headers["notion-version"] ?? null,
            body,
            now,
          })
          return [result, result.world]
        })
        yield* SubscriptionRef.update(log, (all) => askedWith(all, found.asked))
        if (found.wrote !== null) {
          yield* writes.record({
            kind: found.wrote.kind,
            entity: NotionPlugin.entityOf("page", found.wrote.page),
            body,
          })
        }
        return HttpServerResponse.jsonUnsafe(found.body, {
          status: found.status,
          headers: found.headers,
        })
      }),
    )
  }),
)

/** Writes a file of the plugin's data, as the plugin would. */
const writeData = (seed: SeedContext<typeof NotionPlugin>, name: string, value: unknown) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const file = (yield* Path.Path).join(seed.dataDirectory, name)
    yield* fs.makeDirectory((yield* Path.Path).dirname(file), { recursive: true })
    yield* fs.writeFileString(file, `${JSON.stringify(value, null, 2)}\n`)
  })

/** The pages the cues concern. */
const ROUTES = ["/*"]

const PageNamed = Schema.String.annotate({
  description: "A page of the fake Notion: its key (TASK-31) or its id.",
})

/** Ana edits `TASK-31` while Claude works on it: what `reads-and-waits` waits for. */
const edited = defineCue({
  name: "page-edited",
  routes: ROUTES,
  description: M.text("cue.pageEdited", { page: CUE_PAGE }),
  args: Schema.Struct({
    page: Schema.optional(PageNamed),
    text: Schema.optional(Schema.String.annotate({ description: "The line Ana adds." })),
  }),
  run: (args) => change((held, now) => pageEdited(held, now, args)),
})

/** What Claude reads first in the conversations about `TASK-31`. */
const readTask = step.callDaive(NotionPlugin.tools.read_page, { page: CUE_PAGE })

/**
 * Notion in the sandbox: a fake workspace on 127.0.0.1, three databases and a few pages. `ready`
 * points the plugin at it with a made-up token, writing on (each write of Claude's still asks), and
 * follows « Sprint board » and « Notes », as I would have. The work of the board goes to the folder
 * `dashboard`, where a session has read `TASK-33`. `empty` leaves Notion to be connected.
 */
export default defineSandboxPlugin(NotionPlugin, {
  remote: { routes },
  seed: (seed) =>
    Effect.gen(function* () {
      const held = yield* SubscriptionRef.get(yield* world)
      if (seed.profile !== "ready" || seed.remoteUrl === null) return
      const folder = yield* seed.repos.create({
        name: "dashboard",
        group: "acme",
        files: {
          "README.md": "# dashboard\n\nThe reports the tasks of « Sprint board » are about.\n",
          "src/export.ts":
            "export const toCsv = (rows: ReadonlyArray<ReadonlyArray<string>>) =>\n  rows.map((row) => row.join(',')).join('\\n')\n",
        },
      })
      const workspace = yield* seed.workspaces.add({ path: folder, name: "dashboard" })
      yield* writeData(seed, "follows.json", {
        version: 1,
        account: null,
        items: seededFollows(hintOfWorkspace(workspace)),
      })
      // What that session was given of the page, so that a change of it is told (the cue `change`).
      const session = yield* seed.sessions.create({
        workspace: workspace.id,
        title: `${READ_PAGE} Fix time zones`,
        isolated: true,
      })
      const page = pageNamed(held, READ_PAGE)
      yield* writeData(seed, `reads/${page.id}.json`, {
        version: 1,
        page: page.id,
        title: page.title,
        status: page.properties[TASKS.status],
        text: page.markdown,
        at: yield* Clock.currentTimeMillis,
        sessions: [session],
        toRun: false,
        drift: null,
      })
      // Connected last: nothing is read before what I follow is there.
      yield* seed.settings.save({ url: seed.remoteUrl, allowWrites: true })
      yield* seed.settings.secret(NotionPlugin.settings.token, FAKE_TOKEN)
    }),
  cues: [
    edited,
    defineCue({
      name: "status-moved",
      routes: ROUTES,
      description: M.text("cue.statusMoved", { page: CUE_PAGE }),
      args: Schema.Struct({
        page: Schema.optional(PageNamed),
        status: Schema.optional(
          Schema.String.annotate({ description: "Its new status; the next one when absent." }),
        ),
      }),
      run: (args) => change((held, now) => statusMoved(held, now, args)),
    }),
    defineCue({
      name: "row-trashed",
      routes: ROUTES,
      description: M.text("cue.rowTrashed", { page: TRASHED_PAGE }),
      args: Schema.Struct({ page: Schema.optional(PageNamed) }),
      run: (args) => change((held, now) => rowTrashed(held, now, args)),
    }),
    defineCue({
      name: "property-removed",
      routes: ROUTES,
      description: M.text("cue.propertyRemoved"),
      run: () => change(propertyRemoved),
    }),
    defineCue({
      name: "property-renamed",
      routes: ROUTES,
      description: M.text("cue.propertyRenamed"),
      run: () => change(propertyRenamed),
    }),
    defineCue({
      name: "unshared",
      routes: ROUTES,
      description: M.text("cue.unshared"),
      args: Schema.Struct({ page: Schema.optional(PageNamed) }),
      run: (args) => change((held) => unshared(held, args)),
    }),
    defineCue({
      name: "notion-limited",
      routes: ROUTES,
      description: M.text("cue.limited"),
      args: Schema.Struct({
        status: Schema.optional(Schema.Literals([429, 529])),
        seconds: Schema.optional(
          Schema.Int.annotate({ description: "How long it asks to wait; 60 when absent." }),
        ),
      }),
      run: (args) => change((held, now) => limited(held, now, args)),
    }),
    defineCue({
      name: "notion-503-saved",
      routes: ROUTES,
      description: M.text("cue.unanswered"),
      args: Schema.Struct({
        as: Schema.optional(
          Unanswered.annotate({
            description:
              "saved: it is kept, and the answer says so; saved-untold: kept, untold; lost: not kept.",
          }),
        ),
      }),
      run: (args) => change((held) => unansweredNext(held, args.as)),
    }),
    defineCue({
      name: "notion-down",
      routes: ROUTES,
      description: M.text("cue.down"),
      run: () => change(down),
    }),
    defineCue({
      name: "notion-up",
      routes: ROUTES,
      description: M.text("cue.up"),
      run: () => change(up),
    }),
    // What `remoteConformance` plays, `many` besides.
    defineCue({
      name: CONFORMANCE_CUES.many.name,
      routes: ROUTES,
      description: M.text("cue.many"),
      args: Schema.Struct({
        count: Schema.optional(
          Schema.Int.annotate({ description: `How many rows, 0 to ${MANY_AT_MOST}.` }),
        ),
      }),
      run: (args) => change((held, now) => many(held, now, args)),
    }),
    defineCue({
      name: CONFORMANCE_CUES.empty.name,
      routes: ROUTES,
      description: M.text("cue.empty"),
      run: () => change(emptied),
    }),
    defineCue({
      name: CONFORMANCE_CUES.change.name,
      routes: ROUTES,
      description: M.text("cue.change", { page: READ_PAGE }),
      args: Schema.Struct({
        text: Schema.String.annotate({ description: "What Ana writes, and the new title." }),
      }),
      run: (args) => change((held, now) => changed(held, now, args)),
    }),
  ],
  conversations: [
    // Started on a page: Claude reads it, then works until Ana edits it.
    conversation("reads-and-waits", {
      plays: { action: "session:isolated" },
      turns: [
        [
          step.say("I will read the task first."),
          readTask,
          step.say("I am writing the export."),
          step.waitCue(edited),
          step.say("The export writes every column. Shall I go on?"),
        ],
        [step.say("I read the task again."), readTask, step.say("Now I follow what it says.")],
      ],
    }),
    // Two reads I have not shown: a page by its address, then a search of all my Notion.
    conversation("reads-elsewhere", {
      turns: [
        [
          step.say("I need another page."),
          step.callDaive(NotionPlugin.tools.read_page, { page: SALARY_ADDRESS }),
          step.callDaive(NotionPlugin.tools.search_pages, {
            words: "export rules",
            everywhere: true,
          }),
          step.say("That is all I could read."),
        ],
      ],
    }),
    conversation("writes-decisions", {
      turns: [
        [
          readTask,
          step.say("I will note the decisions in the task."),
          step.callDaive(toolOf("notion", "add_to_page"), {
            target: CUE_PAGE,
            text: "- Visible columns only, in the order of the screen.\n- UTF-8 with a byte order mark, for Excel.",
            after: "Decisions",
          }),
          step.say("Done with the decisions."),
        ],
      ],
    }),
    // It mentions Ana, whom I did not ask to notify: her name leaves as text.
    conversation("writes-a-mention", {
      turns: [
        [
          readTask,
          step.callDaive(toolOf("notion", "add_to_page"), {
            target: CUE_PAGE,
            text: `${userMention(ANA)} asked for the visible columns only.`,
          }),
          step.say("Done with the page."),
        ],
      ],
    }),
    // A note I asked for: no `in`, so it goes to my notes.
    conversation("keeps-a-note", {
      turns: [
        [
          step.say("I will keep a note of it."),
          step.callDaive(toolOf("notion", "create_page"), {
            title: "The export skips the archived rows",
            text: "Seen while working on TASK-31. The API already leaves them out.",
          }),
          step.say("Done with the note."),
        ],
      ],
    }),
  ],
})
