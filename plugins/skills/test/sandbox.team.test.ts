import { fileURLToPath } from "node:url"
import { AgentsPlugin } from "@daive/plugin-agents/shared"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import { NO_CHOICES, plan, subjectKey, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { DEMO_REPO, REVIEW_CHANGES } from "../src/sandbox/index.ts"
import { MINE, SkillsPlugin } from "../src/shared/index.ts"

/** The team's example project, which lists Skills and Agents. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

describe("Skills in the team's sandbox", () => {
  it.live("shows each way to run a skill, a hidden one, a broken one and the read-only ones", () =>
    onReady(
      Effect.gen(function* () {
        const skills = yield* pluginClient(SkillsPlugin)
        const { skills: all, claudeFolder } = yield* until(skills.WatchSkills(), (state) =>
          state.skills.some((one) => one.placeName === DEMO_REPO),
        )
        assert.strictEqual(claudeFolder, "~/.claude")
        const line = (command: string, place: string) => {
          const one = all.find((it) => it.command === command && it.place._tag === place)
          return one === undefined
            ? null
            : [one.invocation, one.writable, one.shadowedBy, one.issues.map((issue) => issue.code)]
        }
        assert.deepStrictEqual(line(REVIEW_CHANGES, "Mine"), ["manual", true, null, []])
        assert.deepStrictEqual(line("explain-code", "Mine"), ["auto", true, null, []])
        assert.deepStrictEqual(line("naming-rules", "Mine"), ["claudeOnly", true, null, []])
        assert.deepStrictEqual(line("old-changelog", "Mine"), ["inactive", true, null, []])
        assert.deepStrictEqual(line("meeting-notes", "Mine"), ["auto", false, null, []])
        assert.deepStrictEqual(line("writing-tools:shorten", "Plugin"), ["auto", false, null, []])
        assert.deepStrictEqual(line("triage-issue", "Workspace"), ["auto", true, null, []])
        assert.deepStrictEqual(line("explain-code", "Workspace"), [
          "auto",
          true,
          "explain-code",
          [],
        ])
        assert.deepStrictEqual(line("deploy-staging", "Workspace")?.[3], [
          "skills.issue.commandNotAllowed",
        ])
        assert.deepStrictEqual(line("release-check", "Workspace")?.[3], [
          "skills.issue.invalidYaml",
        ])

        // A cue writes one more: the list follows the disk.
        const sandbox = yield* sandboxClient
        yield* sandbox.Happen({ cue: "skill-added" })
        yield* until(skills.WatchSkills(), (state) =>
          state.skills.some((one) => one.command === "release-notes"),
        )
      }),
    ),
  )

  it.live("makes a skill an agent, which runs it on its arguments", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const skills = yield* pluginClient(SkillsPlugin)
        const agents = yield* pluginClient(AgentsPlugin)
        const review = { place: MINE, folder: REVIEW_CHANGES }
        const seen = yield* skills.ListSkillAgent(review)
        const { name } = yield* skills.CreateAgentFromSkill({ ...review, base: seen.digest })
        const subject = { kind: "agent", name }
        yield* until(agents.WatchAgents(), (all) =>
          all.some((one) => one.name === name && one.issues.length === 0),
        )
        const workspaces = yield* until(core.WatchWorkspaces(), (all) =>
          all.some((one) => one.name === DEMO_REPO),
        )
        const catalog = yield* until(core.WatchCatalog(), (snapshot) =>
          snapshot.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
        )
        const launchable = catalog.launchables.find(
          (one) => subjectKey(one.subject) === subjectKey(subject),
        )
        if (launchable === undefined) return yield* Effect.die("the agent is not launchable")
        const workspace = workspaces.find((one) => one.name === DEMO_REPO)?.id ?? ""
        const found = yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
        // Planned as the launch dialog does, with what I type for its two inputs.
        const planned = plan({
          launchable,
          targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
          kinds: catalog.targetKinds,
          workspaces,
          reads: {},
          choices: {
            ...NO_CHOICES,
            inputs: { branch: "feat/login", focus: "the session cookie" },
          },
        })
        if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
        const { run } = yield* core.Launch({ request: planned.request })
        const done = yield* until(core.WatchRun({ id: run.id }), (one) => one.endedAt !== null)
        assert.strictEqual(done.status, "succeeded")
        const said = yield* until(
          core.WatchSession({ id: done.sessions[0] ?? "" }),
          (entry) => entry.event._tag === "UserMessage",
        )
        assert.strictEqual(
          "text" in said.event ? said.event.text : null,
          `/${REVIEW_CHANGES} "feat/login" "the session cookie"`,
        )
      }),
    ),
  )
})
