import {
  type ActionDef,
  type LabelledRef,
  newDraftId,
  Refused,
  type Subject,
} from "@daive/sdk/contracts"
import { Catalog, DRAFT_DAIVE_FOLDER, PluginContext, Runs } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Random,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { ScriptMessages } from "../../messages.ts"
import { exampleTargetOf } from "../../shared/example.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import {
  actionDefOfScript,
  SCRIPT_FILE,
  SCRIPT_KIND,
  SCRIPT_PROGRAM,
  type ScriptFile,
  type ScriptInfo,
} from "../../shared/script.ts"
import { scriptDraftRoute, scriptEditorRoute } from "../domain/routes.ts"
import { foreignEntriesOf, scriptJsonOf } from "../domain/scriptFolder.ts"
import { scriptIssues } from "../domain/scriptIssues.ts"
import {
  keepsCopy,
  LIVE_STATUSES,
  TEST_PREFIX,
  TESTS_FOLDER,
  testIdOf,
  testNameOf,
} from "../domain/tests.ts"
import { functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { digestOfFingerprints } from "./folderFiles.ts"
import { ScriptDrafts } from "./ScriptDrafts.ts"
import { readScriptFolder, Scripts } from "./Scripts.ts"

/** What a test is made of: what the editor shows, of my script `script` or of the draft `draft`. */
export interface TestInput {
  readonly script: string | null
  readonly draft: string | null
  readonly file: ScriptFile
  readonly code: string
  /** On a made-up target when it is launched on targets (`exampleTargetOf`). */
  readonly example?: boolean
}

/** A test as it was made: its frozen copy, and what it was made from. */
export interface ScriptTest {
  /** Its name, `~test-<id>`: its action's and its runs'. */
  readonly name: string
  readonly script: string | null
  readonly draft: string | null
  /** Its copy, `<data>/tests/<id>/`. */
  readonly folder: string
  /** The copy as it was written: the only files its process loads, with their content. */
  readonly fingerprints: ReadonlyArray<FileFingerprint>
  readonly file: ScriptFile
  /** The made-up target it runs on, in no workspace; `null`: it is launched as the script is. */
  readonly target: LabelledRef | null
  /** The variables of the project its files import, by name. */
  readonly variables: ReadonlyArray<string>
  /** When it was made, by this start of the server. */
  readonly madeAt: number
}

/**
 * The tests of what the editor shows ("Test"): each a frozen copy of the folder, made of the
 * editor's `script.json` and `script.ts` and the folder's other files as they are on disk, kept in
 * `<data>/tests/<id>/` and offered as an action of its own that only I launch, by hand
 * (`ActionKind.unlisted`), as the script's would run: same runner, limits, page and log, its title
 * saying it is a test. It is judged as a saved script is, refused with its issues; it approves
 * nothing, and every write it makes asks me, declared or not (`scriptKind`).
 *
 * The copies are cleared when a test is made and when the server starts, keeping one while a run
 * of it may still load a file of it, and for an hour after it was made, for its launch
 * (`keepsCopy`): a test of an earlier start, whose action is gone, is kept only for its runs.
 */
export class ScriptTests extends Context.Service<
  ScriptTests,
  {
    /** A new test of what the editor shows: the subject to open the launch dialog on. */
    readonly make: (input: TestInput) => Effect.Effect<Subject, Refused>
    /** The tests made by this start of the server, as actions only I launch. */
    readonly unlisted: Stream.Stream<ReadonlyArray<ActionDef>>
    /** The test named `name`; `null`: none, or its copy was cleared. */
    readonly get: (name: string) => Effect.Effect<ScriptTest | null>
    /** The editor of what the test `name` was made from (`ActionKind.editorOf`); `null`: none. */
    readonly editorOf: (name: string) => string | null
    /** Clears the copies nothing needs any more (`keepsCopy`). */
    readonly sweep: Effect.Effect<void>
  }
>()("@daive/plugin-scripts/ScriptTests") {
  static readonly layer = Layer.effect(
    ScriptTests,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const scripts = yield* Scripts
      const drafts = yield* ScriptDrafts
      const catalog = yield* Catalog
      const runs = yield* Runs
      const root = path.join(context.dataDirectory, TESTS_FOLDER)
      // Changed under `clearing` alone; held as a map too for `editorOf`, which is read at once.
      let held: ReadonlyMap<string, ScriptTest> = new Map()
      const tests = yield* SubscriptionRef.make(held)
      const setTests = (next: ReadonlyMap<string, ScriptTest>) =>
        Effect.suspend(() => {
          held = next
          return SubscriptionRef.set(tests, next)
        })
      const clearing = yield* Semaphore.make(1)

      /** The folder the test is made from, and the entries of it a test leaves aside. */
      const sourceOf = (input: TestInput) =>
        input.draft !== null
          ? Effect.map(drafts.drafts.folderOf(input.draft), (folder) => ({
              folder,
              aside: [DRAFT_DAIVE_FOLDER],
            }))
          : input.script !== null
            ? Effect.map(scripts.folderOf(input.script), (folder) => ({
                folder,
                aside: [] as ReadonlyArray<string>,
              }))
            : Effect.fail(new Refused({ message: ScriptMessages.text("refused.testNothing") }))

      const clear = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const live = new Set(
          (yield* runs.list({
            subject: `${SCRIPT_KIND}:${TEST_PREFIX}`,
            status: LIVE_STATUSES,
            limit: 1000,
          })).map((run) => run.subject.name),
        )
        const ids = yield* fs.readDirectory(root).pipe(Effect.orElseSucceed(() => []))
        const cleared = new Set<string>()
        for (const id of ids) {
          const name = testNameOf(id)
          const madeAt = held.get(name)?.madeAt ?? null
          if (keepsCopy({ madeAt, live: live.has(name), now })) continue
          yield* fs.remove(path.join(root, id), { recursive: true, force: true }).pipe(
            Effect.tap(() => Effect.sync(() => cleared.add(name))),
            Effect.catch((error) =>
              Effect.logWarning("A test's copy could not be cleared", error.message),
            ),
          )
        }
        if (cleared.size > 0) {
          yield* setTests(new Map([...held].filter(([name]) => !cleared.has(name))))
        }
      })
      const sweep = Effect.withSpan(clearing.withPermits(1)(clear), "scripts.ScriptTests.sweep")

      const make = Effect.fn("scripts.ScriptTests.make")(function* (input: TestInput) {
        const source = yield* sourceOf(input)
        // Judged as a saved script is: its fields, its folder, the writes it declares.
        const judged = input.script ?? "draft"
        const read = yield* readScriptFolder(
          fs,
          path,
          judged,
          source.folder,
          yield* scripts.schemas.now,
          source.aside,
        )
        const issues = withWritesIssues(
          {
            name: judged,
            file: input.file,
            digest: read.script.digest,
            issues: scriptIssues(judged, input.file, {
              hasProgram: true,
              ...foreignEntriesOf(read.fingerprints),
            }),
          },
          yield* functionsNow(catalog),
        ).issues
        if (issues.length > 0) {
          return yield* new Refused({ message: ScriptMessages.text("refused.testRefused"), issues })
        }
        // Under the lock: a clearing never sees a copy half written, nor a test not yet held.
        return yield* clearing.withPermits(1)(written(input, source, judged, read))
      })

      const written = (
        input: TestInput,
        source: { readonly folder: string },
        judged: string,
        read: {
          readonly fingerprints: ReadonlyArray<FileFingerprint>
          readonly raw: Readonly<Record<string, unknown>>
        },
      ) =>
        Effect.gen(function* () {
          yield* clear
          const id = newDraftId(yield* Clock.currentTimeMillis, yield* Random.next)
          const name = testNameOf(id)
          const folder = path.join(root, id)
          const copy = yield* Effect.gen(function* () {
            yield* fs.makeDirectory(folder, { recursive: true })
            for (const one of read.fingerprints) {
              if (one.path === SCRIPT_FILE || one.path === SCRIPT_PROGRAM) continue
              const to = path.join(folder, one.path)
              yield* fs.makeDirectory(path.dirname(to), { recursive: true })
              yield* fs.copyFile(path.join(source.folder, one.path), to)
            }
            yield* fs.writeFileString(
              path.join(folder, SCRIPT_FILE),
              scriptJsonOf(input.file, read.raw),
            )
            yield* fs.writeFileString(path.join(folder, SCRIPT_PROGRAM), input.code)
            return yield* readScriptFolder(fs, path, judged, folder, yield* scripts.schemas.now)
          }).pipe(
            Effect.mapError(
              (error) =>
                new Refused({
                  message: ScriptMessages.text("refused.writeFailed", { reason: error.message }),
                }),
            ),
          )
          const test: ScriptTest = {
            name,
            script: input.script,
            draft: input.draft,
            folder,
            fingerprints: copy.fingerprints,
            file: input.file,
            target: input.example === true ? exampleTargetOf(input.file) : null,
            variables: copy.script.variables ?? [],
            madeAt: yield* Clock.currentTimeMillis,
          }
          yield* setTests(new Map([...held, [name, test]]))
          return { kind: SCRIPT_KIND, name } satisfies Subject
        })

      const get = Effect.fn("scripts.ScriptTests.get")((name: string) =>
        Effect.sync(() => (testIdOf(name) === null ? null : (held.get(name) ?? null))),
      )

      const editorOf = (name: string) => {
        const test = held.get(name)
        if (test === undefined) return null
        return test.draft !== null
          ? scriptDraftRoute(test.draft)
          : test.script !== null
            ? scriptEditorRoute(test.script)
            : null
      }

      // What an earlier start of the server left: nobody can launch those tests any more.
      yield* sweep

      return ScriptTests.of({
        make,
        unlisted: SubscriptionRef.changes(tests).pipe(
          Stream.map((all) => [...all.values()].map(testDefOf)),
        ),
        get,
        editorOf,
        sweep,
      })
    }),
  )
}

/**
 * The action of a test: the script's, under the test's name, its title saying it is a test. On a
 * made-up target, it is launched on nothing and in no workspace, its inputs all given.
 */
export const testDefOf = (test: ScriptTest): ActionDef => {
  const info: ScriptInfo = {
    name: test.name,
    file: test.file,
    digest: digestOfFingerprints(test.fingerprints),
    issues: [],
    variables: test.variables,
  }
  const { button: _button, ...def } = actionDefOfScript(info)
  const title = test.file.title?.trim() || (test.script ?? "")
  const label =
    title === ""
      ? ScriptMessages.text("test.labelNew")
      : ScriptMessages.text("test.label", { title })
  if (test.target === null) return { ...def, label }
  // Its target exists nowhere: no kind to pick one of, no field of it to read, no folder it is in.
  const { workspaces: _workspaces, ...anywhere } = def
  return {
    ...anywhere,
    label: ScriptMessages.text("test.onExample", { test: label }),
    bindings: [],
    placement: { _tag: "NoWorkspace" },
  }
}
