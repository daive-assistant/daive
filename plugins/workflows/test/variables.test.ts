import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import type { VariableDocument } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { WorkflowDocument } from "../src/shared/document.ts"
import { WorkflowsPlugin } from "../src/shared/plugin.ts"
import { documentDigest } from "../src/shared/writes.ts"
import {
  answer,
  card,
  commentsPosted,
  ended,
  homeOf,
  launch,
  MERGE_REQUEST,
  offered,
  place,
  question,
  runWhen,
  withHome,
} from "./fixtures/sandbox.ts"

/** The team's example project: it lists Scripts, which runs a step's code. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onTeam = <A, E, R>(home: string, body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready", vault: "file", home })),
    Effect.scoped,
  )

const DEVS: VariableDocument = {
  version: 1,
  name: "backendDevs",
  description: "Who reviews the back end.",
  type: { list: { record: { login: "string" } } },
  value: [{ login: "ada" }, { login: "grace" }],
}

/** Writes the variable as a `git pull` does: not through Daive. */
const pull = (home: string, document: VariableDocument) => {
  const folder = join(home, "authored", "variables")
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${document.name}.json`), JSON.stringify(document))
}

/** Reads the variable by a reference, a condition and a step's code, before and after a question. */
const ASK_THEM: WorkflowDocument = {
  version: 1,
  label: "Ask them",
  bindings: [{ kind: MERGE_REQUEST.kind }],
  writes: ["gitlab.post_comment"],
  steps: [
    {
      id: "post",
      kind: "function",
      function: "gitlab.post_comment",
      inputs: { body: "Please review: {{ vars.backendDevs.login }}" },
    },
    { id: "sure", kind: "ask", question: "Go on?", choices: [{ name: "yes", label: "Yes" }] },
    {
      id: "enough",
      kind: "if",
      cases: [
        {
          when: "vars.backenddevs.count>1",
          steps: [
            {
              id: "first",
              kind: "code",
              code: [
                'import { backendDevs } from "daive:variables"',
                "export default () => ({ login: backendDevs[0].login })",
              ],
              outputs: [
                {
                  name: "login",
                  type: "string",
                  label: { literal: "Login" },
                  description: "The first one.",
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  outputs: { first: "{{ first.login }}" },
}

describe("the variables of the project in a workflow", () => {
  it.live(
    "are read as I approved them, kept by a run, and make its writes ask once changed",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const run = yield* onTeam(
            home,
            Effect.gen(function* () {
              const core = yield* coreClient
              const workflows = yield* pluginClient(WorkflowsPlugin)
              yield* core.SaveVariable({ document: DEVS, previous: null, base: null })
              yield* until(core.WatchCatalog(), (one) => one.variables.length === 1)
              place(yield* homeOf, "ask-them", ASK_THEM)
              const { launchables } = yield* offered("ask-them")
              assert.deepStrictEqual(
                launchables.find((one) => one.subject.name === "ask-them")?.variables,
                ["backendDevs"],
              )
              yield* workflows.ApproveWrites({
                name: "ask-them",
                digest: documentDigest(ASK_THEM),
              })

              // Approved, the document and the value: the write leaves without a card.
              const run = yield* launch("ask-them")
              yield* question(run, "sure")
              const [comment] = yield* commentsPosted
              assert.include(JSON.stringify(comment), "ada")

              // Changed by someone else, while the run waits for me.
              pull(home, { ...DEVS, value: [{ login: "mallory" }] })
              yield* until(core.WatchCatalog(), (one) =>
                one.variables.some((variable) => !variable.approved),
              )
              return run
            }),
          )

          // The first run goes on after a restart with the values it began with.
          yield* onTeam(
            home,
            Effect.gen(function* () {
              const core = yield* coreClient
              const cut = yield* runWhen(
                run,
                (it) => it.status === "interrupted" || it.waits.length > 0,
              )
              if (cut.status === "interrupted") yield* core.ResumeRun({ id: run })
              yield* question(run, "sure")
              yield* answer(run, "sure", "yes")
              const over = yield* ended(run)
              assert.strictEqual(over.status, "succeeded", JSON.stringify(over.error))
              assert.strictEqual(over.outputs.first, "ada")

              // A new run asks before the write, and shows the value of now.
              const later = yield* launch("ask-them")
              assert.include(JSON.stringify(yield* card(later)), "mallory")
              assert.isFalse(JSON.stringify(yield* commentsPosted).includes("mallory"))
              yield* core.AbandonRun({ id: later })
              yield* ended(later)

              // Approved again, in Settings › Variables: its writes leave as before.
              const [entry] = yield* until(core.WatchVariables(), (all) => all.length === 1)
              yield* core.ApproveVariable({ name: DEVS.name, base: entry?.digest ?? "" })
              yield* until(core.WatchCatalog(), (one) => one.variables.every((v) => v.approved))
              const again = yield* launch("ask-them")
              yield* question(again, "sure")
              assert.include(JSON.stringify(yield* commentsPosted), "mallory")
            }),
          )
        }),
      ),
    120_000,
  )

  it.live(
    "keep a workflow that reads one the project lacks from starting",
    () =>
      withHome((home) =>
        onTeam(
          home,
          Effect.gen(function* () {
            const core = yield* coreClient
            place(yield* homeOf, "ask-them", ASK_THEM)
            const { launchables } = yield* until(core.WatchCatalog(), (one) =>
              one.launchables.some((it) => it.subject.name === "ask-them"),
            )
            const found = launchables.find((one) => one.subject.name === "ask-them")
            assert.include(
              (found?.issues ?? []).map((one) => one.code),
              "core.variables.issue.unknown",
            )
          }),
        ),
      ),
    60_000,
  )
})
