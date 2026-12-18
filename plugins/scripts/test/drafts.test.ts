import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type DraftSummary,
  isTextKey,
  newDraftId,
  type Refused,
  type Text,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import type { ApprovalsFile } from "../src/server/domain/approvals.ts"
import { type ScriptDraftState, ScriptRpcs } from "../src/shared/rpcs.ts"
import type { ScriptFile } from "../src/shared/script.ts"

// The real app: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const FILE: ScriptFile = {
  version: 1,
  title: "Count words",
  description: "Counts the words of its input.",
  inputs: [{ name: "text", type: "string", label: { literal: "Text" } }],
  outputs: [],
  bindings: [],
  effects: "read",
}

const CODE = "export default async function () {\n  return {}\n}\n"

const scriptsClient = pluginClient("scripts", ScriptRpcs)

interface Ctx {
  readonly scripts: Effect.Success<typeof scriptsClient>
  readonly core: Effect.Success<typeof coreClient>
  /** Daive's home: the plugin's data under `data/scripts`, my scripts under `authored/scripts`. */
  readonly home: string
}

/** The real app on a temporary home, with Scripts alone. */
const withApp = <A, E, R>(test: (ctx: Ctx) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "K-" }))
    const home = `${root}/home`
    return yield* Effect.gen(function* () {
      return yield* test({ scripts: yield* scriptsClient, core: yield* coreClient, home })
    }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The first value of `stream` that `when` accepts, within 20 seconds. */
const first = <A, E, R>(stream: Stream.Stream<A, E, R>, when: (value: A) => boolean = () => true) =>
  stream.pipe(
    Stream.filter(when),
    Stream.runHead,
    Effect.timeout("20 seconds"),
    Effect.map(Option.getOrThrow),
  )

type Draft = Extract<ScriptDraftState, { _tag: "Draft" }>

const isDraft = (state: ScriptDraftState): state is Draft => state._tag === "Draft"

const keyOf = (text: Text): string | null => (isTextKey(text) ? text.key : null)

const refusalOf = (error: Refused | { readonly _tag: string }) => {
  if (error._tag !== "Refused") return assert.fail(`not refused: ${error._tag}`)
  const refused = error as Refused
  return {
    key: keyOf(refused.message),
    issues: (refused.issues ?? []).map((one) => `${one.code}@${one.at ?? ""}`),
  }
}

describe("a draft of a new script", () => {
  it.live("is not there when its editor opens; my first change makes it, once", () =>
    withApp(({ scripts, core, home }) =>
      Effect.gen(function* () {
        const drafts = () => readdirSync(join(home, "data", "scripts", "drafts"))
        yield* scripts.SaveScript({
          previous: null,
          name: "counter",
          file: FILE,
          code: CODE,
          base: null,
          force: false,
        })
        // What the page calls as it opens, on a starter or a copy, Claude beside it.
        const source = yield* scripts.ListScriptSource({ name: "counter" })
        yield* Effect.all([
          first(scripts.WatchScripts()),
          first(scripts.WatchScriptDrafts()),
          scripts.ListScriptModules(),
          scripts.ListScriptTypes({ script: null }),
          first(core.WatchCatalog()),
          first(core.WatchSessions()),
        ])
        assert.deepStrictEqual(drafts(), [])

        // Two changes at once, or a change and my first message to Claude: one draft, whole.
        const id = newDraftId(Date.now(), Math.random())
        const asked = [CODE, `${CODE}// mine\n`].map((code) =>
          scripts.CreateScriptDraft({
            id,
            file: source.file,
            code,
            from: "counter",
            origin: "copy:counter",
          }),
        )
        const both = yield* Effect.all(asked, { concurrency: "unbounded" })
        assert.deepStrictEqual(drafts(), [id])
        assert.strictEqual(both[0]?.base, both[1]?.base)

        // Asked again once written since, it is given as it is; at its address, a reload finds it.
        const code = `${CODE}// since\n`
        yield* scripts.WriteScriptDraft({ id, file: FILE, code, base: both[0]?.base ?? null })
        const again = yield* scripts.CreateScriptDraft({
          id,
          file: FILE,
          code: CODE,
          from: null,
          origin: null,
        })
        assert.strictEqual(again.code, code)
        const reloaded = yield* first(scripts.WatchScriptDraft({ id }), isDraft)
        assert.strictEqual(isDraft(reloaded) ? reloaded.base : null, again.base)
        assert.deepStrictEqual(drafts(), [id])
      }),
    ),
  )

  it.live("is a folder Claude and the editor write, which no menu offers", () =>
    withApp(({ scripts, core, home }) =>
      Effect.gen(function* () {
        const { id } = yield* scripts.CreateScriptDraft({
          id: newDraftId(Date.now(), Math.random()),
          file: FILE,
          code: CODE,
          from: null,
          origin: "claude",
        })
        const listed = yield* first(scripts.WatchScriptDrafts(), (all) =>
          all.some((one) => one.id === id),
        )
        const summary = listed.find((one) => one.id === id) as DraftSummary
        assert.deepStrictEqual(
          [summary.title, summary.detail, summary.origin],
          ["Count words", "Counts the words of its input.", "claude"],
        )
        const opened = yield* first(scripts.WatchScriptDraft({ id }), isDraft)
        if (!isDraft(opened)) return assert.fail("gone")
        assert.deepStrictEqual(
          [opened.file, opened.code, opened.issues, opened.others],
          [FILE, CODE, [], []],
        )

        // Claude writes in its folder: a helper, and the program that imports it.
        const folder = join(home, "data", "scripts", "drafts", id)
        mkdirSync(join(folder, "lib"))
        writeFileSync(
          join(folder, "lib", "words.ts"),
          "export const words = (s: string) => s.split(/\\s+/)\n",
        )
        const code =
          'import { words } from "./lib/words.ts"\n\nexport default async (input) => ({ count: words(input.text).length })\n'
        writeFileSync(join(folder, "script.ts"), code)
        const written = yield* first(
          scripts.WatchScriptDraft({ id }),
          (state) => isDraft(state) && state.code === code,
        )
        if (!isDraft(written)) return assert.fail("gone")
        assert.deepStrictEqual(written.others, ["lib/words.ts"])

        // My autosave from what I read before Claude wrote is refused; from what it wrote, it goes.
        const stale = yield* Effect.flip(
          scripts.WriteScriptDraft({ id, file: FILE, code: CODE, base: opened.base }),
        )
        assert.strictEqual(refusalOf(stale).key, "core.draft.changed")
        const titled = { ...FILE, title: "Count the words" }
        const mine = yield* scripts.WriteScriptDraft({
          id,
          file: titled,
          code,
          base: written.base,
        })
        assert.deepStrictEqual(isDraft(mine) ? mine.file : null, titled)
        assert.include(readFileSync(join(folder, "script.json"), "utf8"), '"$schema"')

        // A draft is no action: the catalog lists none of the scripts' kind.
        const snapshot: CatalogSnapshot = yield* first(core.WatchCatalog())
        assert.deepStrictEqual(
          [...snapshot.launchables, ...snapshot.unlisted].filter(
            (one) => one.subject.kind === "script",
          ),
          [],
        )
      }),
    ),
  )

  it.live("is saved once as a script's folder, whole, approved; the draft goes", () =>
    withApp(({ scripts, home }) =>
      Effect.gen(function* () {
        const { id } = yield* scripts.CreateScriptDraft({
          id: newDraftId(Date.now(), Math.random()),
          file: FILE,
          code: CODE,
          from: null,
          origin: null,
        })
        const before = yield* first(scripts.WatchScriptDraft({ id }), isDraft)
        const folder = join(home, "data", "scripts", "drafts", id)
        writeFileSync(join(folder, "helper.ts"), "export const one = 1\n")
        const shown = yield* first(
          scripts.WatchScriptDraft({ id }),
          (state) => isDraft(state) && state.others.includes("helper.ts"),
        )
        const digest = isDraft(shown) ? shown.digest : ""
        assert.notStrictEqual(digest, isDraft(before) ? before.digest : "")

        // Refused with its problems: nothing moves.
        const refused = yield* Effect.flip(
          scripts.SaveScriptDraft({
            id,
            name: "counter",
            file: { ...FILE, description: "" },
            code: CODE,
            digest,
          }),
        )
        assert.deepStrictEqual(refusalOf(refused), {
          key: "scripts.refused.saveRefused",
          issues: ["scripts.issue.descriptionEmpty@description"],
        })
        assert.isTrue(existsSync(folder))

        // From the folder as the editor showed it before the helper: refused, the helper unseen.
        const unseen = yield* Effect.flip(
          scripts.SaveScriptDraft({
            id,
            name: "counter",
            file: FILE,
            code: CODE,
            digest: isDraft(before) ? before.digest : "",
          }),
        )
        assert.strictEqual(refusalOf(unseen).key, "scripts.refused.draftChanged")
        assert.isTrue(existsSync(folder))

        const saved = yield* scripts.SaveScriptDraft({
          id,
          name: "counter",
          file: FILE,
          code: CODE,
          digest,
        })
        assert.strictEqual(saved.name, "counter")
        assert.deepStrictEqual(saved.issues, [])
        const dir = join(home, "authored", "scripts", "counter")
        assert.deepStrictEqual(
          ["helper.ts", "script.json", "script.ts", "tsconfig.json", ".daive"].map((one) =>
            existsSync(join(dir, one)),
          ),
          [true, true, true, true, false],
        )
        assert.isFalse(existsSync(folder))
        const gone = yield* first(scripts.WatchScriptDraft({ id }))
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: "counter" })
        yield* first(scripts.WatchScripts(), (all) => all.some((one) => one.name === "counter"))
        yield* first(scripts.WatchScriptDrafts(), (all) => all.every((one) => one.id !== id))

        // My save approved the folder as it moved, the helper with it.
        const approvals = JSON.parse(
          readFileSync(join(home, "data", "scripts", "approvals.json"), "utf8"),
        ) as ApprovalsFile
        assert.strictEqual(approvals.scripts.counter?.digest, saved.digest)
        assert.deepStrictEqual(
          approvals.scripts.counter?.files.map((one) => one.path),
          ["helper.ts", "script.json", "script.ts"],
        )

        // A name taken is refused, and the draft stays.
        const again = yield* scripts.CreateScriptDraft({
          id: newDraftId(Date.now(), Math.random()),
          file: FILE,
          code: CODE,
          from: "counter",
          origin: "copy:counter",
        })
        const copied = yield* first(scripts.WatchScriptDraft({ id: again.id }), isDraft)
        assert.deepStrictEqual(isDraft(copied) ? copied.others : null, ["helper.ts"])
        const taken = yield* Effect.flip(
          scripts.SaveScriptDraft({
            id: again.id,
            name: "counter",
            file: FILE,
            code: CODE,
            digest: isDraft(copied) ? copied.digest : "",
          }),
        )
        assert.deepStrictEqual(refusalOf(taken), {
          key: "scripts.refused.nameTaken",
          issues: ["scripts.refused.nameTaken@name"],
        })

        // Thrown away: its folder goes.
        yield* scripts.DiscardScriptDraft({ id: again.id })
        const discarded = yield* first(
          scripts
            .WatchScriptDraft({ id: again.id })
            .pipe(Stream.catch(() => Stream.make({ _tag: "Gone" as const, savedAs: null }))),
        )
        assert.deepStrictEqual(discarded, { _tag: "Gone", savedAs: null })
        assert.isFalse(existsSync(join(home, "data", "scripts", "drafts", again.id)))
      }),
    ),
  )
})
