import { issueText, Refused, type VariableDocument, type VariableEntry } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"

// The folder of the variables is watched, on a machine that may be busy.
vi.setConfig({ testTimeout: 30_000 })

const DEVS: VariableDocument = {
  version: 1,
  name: "amplifyBackendDevs",
  description: "Who reviews the back end of Amplify.",
  type: { list: "string" },
  value: ["ada", "grace"],
}

/** The problems of a refusal, each with its place. */
const problems = (refused: { readonly _tag: string }) =>
  refused instanceof Refused
    ? (refused.issues ?? []).map((one) => [keyOf(issueText(one)), one.at])
    : []

const codes = (entry: VariableEntry) => entry.issues.map((one) => keyOf(issueText(one)))

const setup = Effect.gen(function* () {
  const { variables: folder } = yield* Home
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const client = yield* coreClient
  const fileOf = (name: string) => path.join(folder, `${name}.json`)
  /** Writes the file as a `git pull` or a hand does: not through Daive. */
  const pull = (document: VariableDocument) =>
    Effect.andThen(
      fs.makeDirectory(folder, { recursive: true }),
      fs.writeFileString(fileOf(document.name), JSON.stringify(document)),
    )
  const entryWhere = (test: (entry: VariableEntry) => boolean) =>
    Effect.map(
      first(client.WatchVariables(), (all) => all.some(test)),
      (all) => all.find(test) as VariableEntry,
    )
  return { client, fs, folder, fileOf, pull, entryWhere }
})

const provided = Effect.provide([TestApp(), NodeServices.layer])

describe("the variables of the project", () => {
  it.live("are files of the project, approved by my save, which the catalog lists", () =>
    Effect.gen(function* () {
      const { client, fs, folder, fileOf } = yield* setup
      assert.isFalse(yield* fs.exists(folder))
      const saved = yield* client.SaveVariable({ document: DEVS, previous: null, base: null })
      assert.strictEqual(saved.file, fileOf("amplifyBackendDevs"))
      assert.isTrue(saved.approved)
      const catalog = yield* first(client.WatchCatalog(), (one) => one.variables.length > 0)
      const [variable] = catalog.variables
      assert.deepInclude(variable, {
        name: DEVS.name,
        type: DEVS.type,
        value: DEVS.value,
        approved: true,
      })

      yield* client.DeleteVariable({ name: DEVS.name })
      assert.isFalse(yield* fs.exists(saved.file))
      yield* first(client.WatchCatalog(), (one) => one.variables.length === 0)
    }).pipe(Effect.scoped, provided),
  )

  it.live("changed by a git pull, are no longer approved, until I approve or it is undone", () =>
    Effect.gen(function* () {
      const { client, pull, entryWhere } = yield* setup
      yield* client.SaveVariable({ document: DEVS, previous: null, base: null })

      yield* pull({ ...DEVS, value: ["mallory"] })
      const changed = yield* entryWhere((one) => !one.approved)
      assert.deepStrictEqual(changed.approvedValue, ["ada", "grace"])
      const catalog = yield* first(client.WatchCatalog(), (one) =>
        one.variables.some((variable) => !variable.approved),
      )
      assert.deepStrictEqual(catalog.variables[0]?.value, ["mallory"])

      // Undone: my approval holds again. Its description is no part of it.
      yield* pull({ ...DEVS, description: "Other words." })
      yield* entryWhere((one) => one.approved && one.document?.description === "Other words.")

      yield* pull({ ...DEVS, value: ["mallory"] })
      const again = yield* entryWhere((one) => !one.approved)
      // A yes to what I no longer see is refused.
      yield* pull({ ...DEVS, value: ["eve"] })
      const stale = yield* Effect.flip(
        client.ApproveVariable({ name: DEVS.name, base: again.digest }),
      )
      assert.strictEqual(keyOf(stale), "core.variables.refused.changed")
      const now = yield* entryWhere((one) => JSON.stringify(one.document?.value) === '["eve"]')
      assert.isFalse(now.approved)
      yield* client.ApproveVariable({ name: DEVS.name, base: now.digest })
      yield* entryWhere((one) => one.approved && one.digest === now.digest)
    }).pipe(Effect.scoped, provided),
  )

  it.live("that I never saw on this machine are not approved", () =>
    Effect.gen(function* () {
      const { pull, entryWhere } = yield* setup
      yield* pull(DEVS)
      const entry = yield* entryWhere(() => true)
      assert.isFalse(entry.approved)
      assert.isNull(entry.approvedValue)
    }).pipe(Effect.scoped, provided),
  )

  it.live("are renamed, and never saved over a change, another one, or with a problem", () =>
    Effect.gen(function* () {
      const { client, fs, fileOf, pull } = yield* setup
      const save = (
        document: VariableDocument,
        previous: string | null = null,
        base: string | null = null,
      ) => client.SaveVariable({ document, previous, base })
      const one = yield* save(DEVS)
      yield* save({ ...DEVS, name: "other" })

      // The names of two files a Mac takes for one.
      const taken = yield* Effect.flip(save({ ...DEVS, name: "oTher" }))
      assert.deepStrictEqual(problems(taken), [["core.variables.issue.nameTaken", "name"]])
      const wrong = yield* Effect.flip(save({ ...DEVS, name: "wrong", value: "ada" }))
      assert.deepStrictEqual(problems(wrong), [["core.value.notList", "value"]])

      const renamed = yield* save({ ...DEVS, name: "backendDevs" }, DEVS.name, one.digest)
      assert.isTrue(renamed.approved)
      assert.isFalse(yield* fs.exists(fileOf(DEVS.name)))
      yield* pull({ ...DEVS, name: "backendDevs", value: ["eve"] })
      const changed = yield* Effect.flip(save(DEVS, "backendDevs", renamed.digest))
      assert.strictEqual(keyOf(changed), "core.variables.refused.changed")
    }).pipe(Effect.scoped, provided),
  )

  it.live("follow the schema of their type, whose change is not theirs to approve", () =>
    Effect.gen(function* () {
      const { client, entryWhere } = yield* setup
      const levels = (...choice: ReadonlyArray<string>) => ({
        version: 1 as const,
        name: "level",
        label: "Level",
        description: "",
        schema: { choice },
      })
      const first = yield* client.SaveSchema({
        document: levels("low", "high"),
        previous: null,
        base: null,
      })
      yield* client.SaveVariable({
        document: {
          ...DEVS,
          type: { choice: ["low", "high"], named: "schemas.level" },
          value: "high",
        },
        previous: null,
        base: null,
      })
      const second = yield* client.SaveSchema({
        document: levels("low", "severe"),
        previous: "level",
        base: first.digest,
      })
      const refused = yield* entryWhere((one) => one.issues.length > 0)
      assert.strictEqual(refused.issues[0]?.at, "value")
      assert.isTrue(refused.approved)
      yield* client.SaveSchema({
        document: levels("low", "severe", "high"),
        previous: "level",
        base: second.digest,
      })
      const fits = yield* entryWhere((one) => one.issues.length === 0)
      assert.isTrue(fits.approved)
    }).pipe(Effect.scoped, provided),
  )

  it.live("that do not read, or hold a value of another type, are listed and not given", () =>
    Effect.gen(function* () {
      const { client, fs, folder, fileOf, pull } = yield* setup
      yield* fs.makeDirectory(folder, { recursive: true })
      yield* fs.writeFileString(fileOf("broken"), "{ not json")
      yield* pull({ ...DEVS, name: "wrong", value: 3 })
      const entries = yield* first(client.WatchVariables(), (all) => all.length === 2)
      assert.deepStrictEqual(entries.map(codes), [
        ["core.variables.issue.unreadable"],
        ["core.value.notList"],
      ])
      const catalog = yield* first(client.WatchCatalog(), () => true)
      assert.deepStrictEqual(catalog.variables, [])
      const over = yield* Effect.flip(
        client.SaveVariable({
          document: { ...DEVS, name: "broken" },
          previous: "broken",
          base: null,
        }),
      )
      assert.strictEqual(keyOf(over), "core.variables.refused.unreadable")
      assert.strictEqual(yield* fs.readFileString(fileOf("broken")), "{ not json")
    }).pipe(Effect.scoped, provided),
  )
})
