import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import type { ClaudeSettingsView, Text } from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Exit, Redacted, Schedule } from "effect"
import { Redactor } from "../../../src/server/platform/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"

const SECRET = "sk-ant-claude-settings-0123456789"

const revisionOf = (view: ClaudeSettingsView) =>
  view.state._tag === "Present" ? view.state.revision : null

/** The key of a refusal's sentence; `null` for any other failure. */
const refusalOf = (error: { readonly _tag: string; readonly message: unknown }) =>
  error._tag === "Refused" ? keyOf(error.message as Text) : null

// One app for the whole file: the tests follow each other on the same settings file.
layer(TestApp(), { excludeTestServices: true })("Claude Code's settings over WebSocket", (it) => {
  describe("the user settings.json", () => {
    it.effect("is the one of the isolated home, missing at first, created by the first save", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const view = yield* first(client.WatchClaudeSettings())
        // Never the person's own: the child environment of the tests is under the test's home.
        assert.match(view.path, /daive-test-[^/]+\/user-home\/\.claude\/settings\.json$/)
        assert.strictEqual(view.state._tag, "Missing")

        const saved = yield* client.SetClaudeSettings({
          revision: null,
          change: { _tag: "Patch", patch: { model: "opus" } },
          secrets: {},
        })
        assert.strictEqual(saved.state._tag, "Present")
        assert.deepStrictEqual(saved.state._tag === "Present" ? saved.state.document : null, {
          model: "opus",
        })
        assert.strictEqual(readFileSync(view.path, "utf8"), '{\n  "model": "opus"\n}\n')
      }),
    )

    it.effect("keeps the keys Daive does not know, and never sends a secret of env", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const path = (yield* first(client.WatchClaudeSettings())).path
        writeFileSync(
          path,
          JSON.stringify({ model: "opus", env: { DEBUG: "1", ANTHROPIC_API_KEY: SECRET }, x: [1] }),
        )
        const view = yield* first(
          client.WatchClaudeSettings(),
          (one) => one.state._tag === "Present" && one.state.hidden.length === 1,
        )
        assert.notInclude(JSON.stringify(view), SECRET)
        assert.deepStrictEqual(view.state._tag === "Present" ? view.state.hidden : [], [
          "ANTHROPIC_API_KEY",
        ])

        // A change from the JSON editor: the hidden value comes back, in its place.
        const shown = view.state._tag === "Present" ? view.state.document : {}
        const saved = yield* client.SetClaudeSettings({
          revision: revisionOf(view),
          change: { _tag: "Replace", document: { ...shown, model: "sonnet" } },
          secrets: {},
        })
        assert.notInclude(JSON.stringify(saved), SECRET)
        assert.deepStrictEqual(JSON.parse(readFileSync(path, "utf8")), {
          model: "sonnet",
          env: { DEBUG: "1", ANTHROPIC_API_KEY: SECRET },
          x: [1],
        })

        // The Redactor knows it: Claude Code passes it to what it runs.
        const redactor = yield* Redactor
        assert.notInclude(yield* redactor.scrub(`key=${SECRET}`), SECRET)
      }),
    )

    it.effect("sets and removes a secret only when named", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const view = yield* first(client.WatchClaudeSettings())
        const empty = yield* Effect.exit(
          client.SetClaudeSettings({
            revision: revisionOf(view),
            change: { _tag: "Patch", patch: {} },
            secrets: { ANTHROPIC_API_KEY: Redacted.make("  ") },
          }),
        )
        assert.isTrue(Exit.isFailure(empty))
        if (Exit.isFailure(empty)) {
          const error = empty.cause.reasons[0]
          assert.strictEqual(
            error?._tag === "Fail" ? refusalOf(error.error) : null,
            "core.settings.claudeSettingsEmptySecret",
          )
        }

        const saved = yield* client.SetClaudeSettings({
          revision: revisionOf(view),
          change: { _tag: "Patch", patch: {} },
          secrets: { ANTHROPIC_API_KEY: null, NEW_TOKEN: Redacted.make("token-value-123") },
        })
        assert.deepStrictEqual(saved.state._tag === "Present" ? saved.state.hidden : [], [
          "NEW_TOKEN",
        ])
        assert.deepStrictEqual(JSON.parse(readFileSync(view.path, "utf8")).env, {
          DEBUG: "1",
          NEW_TOKEN: "token-value-123",
        })
        // The new secret reaches the Redactor too, once the file holds it.
        const redactor = yield* Redactor
        const scrubbed = yield* redactor.scrub("t=token-value-123").pipe(
          Effect.repeat({
            until: (text) => !text.includes("token-value-123"),
            schedule: Schedule.spaced("20 millis"),
          }),
          Effect.timeout("5 seconds"),
        )
        assert.notInclude(scrubbed, "token-value-123")
      }),
    )

    it.effect("refuses a change made on a file that changed since", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const view = yield* first(client.WatchClaudeSettings())
        writeFileSync(view.path, '{ "model": "haiku" }\n')
        const stale = yield* Effect.flip(
          client.SetClaudeSettings({
            revision: revisionOf(view),
            change: { _tag: "Patch", patch: { model: "opus" } },
            secrets: {},
          }),
        )
        assert.strictEqual(refusalOf(stale), "core.settings.claudeSettingsChanged")
        assert.strictEqual(readFileSync(view.path, "utf8"), '{ "model": "haiku" }\n')
      }),
    )

    it.effect("shows a broken file without its text, and never writes it", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const path = (yield* first(client.WatchClaudeSettings())).path
        const text = `{\n  "env": { "ANTHROPIC_API_KEY": "${SECRET}" },\n  oops\n}`
        // In one go, through a rename: written in place, the file could be read half written, and
        // break on another line until it is read again.
        const whole = join(dirname(dirname(path)), "settings.next.json")
        writeFileSync(whole, text)
        renameSync(whole, path)
        const view = yield* first(
          client.WatchClaudeSettings(),
          (one) => one.state._tag === "Broken",
        )
        assert.deepStrictEqual(view.state, { _tag: "Broken", line: 3, notObject: false })
        assert.notInclude(JSON.stringify(view), SECRET)
        const refused = yield* Effect.flip(
          client.SetClaudeSettings({
            revision: null,
            change: { _tag: "Patch", patch: { model: "opus" } },
            secrets: {},
          }),
        )
        assert.strictEqual(refusalOf(refused), "core.settings.claudeSettingsBroken")
        assert.strictEqual(readFileSync(path, "utf8"), text)
        rmSync(path)
        yield* first(client.WatchClaudeSettings(), (one) => one.state._tag === "Missing")
      }),
    )

    it.effect("writes through a link to its target, the link kept", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const path = (yield* first(client.WatchClaudeSettings())).path
        const dotfiles = join(dirname(dirname(path)), "dotfiles")
        mkdirSync(dotfiles, { recursive: true })
        const target = join(dotfiles, "settings.json")
        writeFileSync(target, '{ "model": "haiku" }\n', { mode: 0o640 })
        symlinkSync(target, path)
        const view = yield* first(
          client.WatchClaudeSettings(),
          (one) => one.state._tag === "Present" && one.state.document.model === "haiku",
        )
        yield* client.SetClaudeSettings({
          revision: revisionOf(view),
          change: { _tag: "Patch", patch: { model: "opus" } },
          secrets: {},
        })
        assert.isTrue(lstatSync(path).isSymbolicLink())
        assert.deepStrictEqual(JSON.parse(readFileSync(target, "utf8")), { model: "opus" })
        assert.strictEqual(statSync(target).mode & 0o777, 0o640)
        rmSync(path)
        yield* first(client.WatchClaudeSettings(), (one) => one.state._tag === "Missing")
      }),
    )

    it.effect("makes a new file that holds a secret readable by the person alone", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const path = (yield* first(client.WatchClaudeSettings())).path
        yield* client.SetClaudeSettings({
          revision: null,
          change: { _tag: "Patch", patch: { env: {} } },
          secrets: { ANTHROPIC_API_KEY: Redacted.make(SECRET) },
        })
        assert.strictEqual(statSync(path).mode & 0o777, 0o600)
        rmSync(path)
        yield* first(client.WatchClaudeSettings(), (one) => one.state._tag === "Missing")
      }),
    )

    it.effect("never gives the Redactor a value of digits alone", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const path = (yield* first(client.WatchClaudeSettings())).path
        yield* client.SetClaudeSettings({
          revision: null,
          change: { _tag: "Patch", patch: { env: {} } },
          secrets: {
            ANTHROPIC_API_KEY: Redacted.make(SECRET),
            PIN_TOKEN: Redacted.make("31415926"),
          },
        })
        const redactor = yield* Redactor
        // Once the key is known, so would the digits be.
        yield* redactor.scrub(SECRET).pipe(
          Effect.repeat({
            until: (text) => !text.includes(SECRET),
            schedule: Schedule.spaced("20 millis"),
          }),
          Effect.timeout("5 seconds"),
        )
        assert.strictEqual(yield* redactor.scrub("took 31415926 ms"), "took 31415926 ms")
        rmSync(path)
        yield* first(client.WatchClaudeSettings(), (one) => one.state._tag === "Missing")
      }),
    )
  })
})
