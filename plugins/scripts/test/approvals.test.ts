import { FileTooNew, PluginFiles } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { Approvals } from "../src/server/application/Approvals.ts"
import { digestOfFingerprints } from "../src/server/application/folderFiles.ts"
import {
  APPROVALS_FILE,
  APPROVALS_SPEC,
  ApprovalsFile,
  admissionOf,
  approvalOf,
  changedPreview,
  changeSince,
  FILES_SHOWN,
  filesLine,
  isApproved,
  START_OPERATION,
  saveApprovalOf,
  withApproval,
} from "../src/server/domain/approvals.ts"
import type { FileFingerprint } from "../src/shared/folderDigest.ts"
import { keyOf, memoryFiles } from "./fixtures/fakes.ts"

const SAVED: ReadonlyArray<FileFingerprint> = [
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t1" },
]

/** The folder after a `git pull` that changed the program and brought a helper. */
const PULLED: ReadonlyArray<FileFingerprint> = [
  { path: "lib/helper.ts", hash: "h1" },
  { path: "script.json", hash: "j1" },
  { path: "script.ts", hash: "t2" },
]

const withApprovals = <A, E>(
  body: (files: ReturnType<typeof memoryFiles>) => Effect.Effect<A, E, Approvals>,
  seed: Readonly<Record<string, unknown>> = {},
) => {
  const files = memoryFiles(seed)
  return body(files).pipe(
    Effect.provide(Approvals.layer.pipe(Layer.provide(Layer.succeed(PluginFiles, files.service)))),
  )
}

describe("who may start a script", () => {
  it("is decided by who is behind the run, as the guards say", () => {
    // Nobody (a plugin's trigger, a plugin's rule alone, a step of either): never.
    assert.deepStrictEqual(admissionOf("nobody", false), { _tag: "refuse" })
    assert.deepStrictEqual(admissionOf("nobody", true), { _tag: "refuse" })
    // Me, from the dialog or a firing I released: it starts, and its folder is approved.
    assert.deepStrictEqual(admissionOf("me", false), { _tag: "start", record: true })
    // A step of my run starts, and approves nothing: a script launched it, not me.
    assert.deepStrictEqual(admissionOf("me", true), { _tag: "start", record: false })
    // A rule alone, and a step of its run: only as I approved it.
    assert.deepStrictEqual(admissionOf("rule", false), { _tag: "approved" })
    assert.deepStrictEqual(admissionOf("rule", true), { _tag: "approved" })
  })
})

describe("the approvals, as data", () => {
  const empty = APPROVALS_SPEC.empty
  const approved = withApproval(empty, "ready", {
    digest: digestOfFingerprints(SAVED),
    files: [...SAVED],
    at: 10,
  })

  it("approve a script as one digest of its folder, and no other", () => {
    assert.isFalse(isApproved(empty, "ready", digestOfFingerprints(SAVED)))
    assert.isTrue(isApproved(approved, "ready", digestOfFingerprints(SAVED)))
    assert.isFalse(isApproved(approved, "ready", digestOfFingerprints(PULLED)))
    assert.isFalse(isApproved(approved, "other", digestOfFingerprints(SAVED)))
    // A name that is a property of every object is not a script I approved.
    assert.isUndefined(approvalOf(approved, "constructor"))
    assert.isFalse(isApproved(approved, "__proto__", digestOfFingerprints(SAVED)))
  })

  it("keep one approval per script: the latest replaces the one before", () => {
    const again = withApproval(approved, "ready", {
      digest: digestOfFingerprints(PULLED),
      files: [...PULLED],
      at: 20,
    })
    assert.deepStrictEqual(Object.keys(again.scripts), ["ready"])
    assert.isFalse(isApproved(again, "ready", digestOfFingerprints(SAVED)))
    assert.isTrue(isApproved(again, "ready", digestOfFingerprints(PULLED)))
  })

  it("are a versioned file of the plugin's data, private to me", () => {
    assert.strictEqual(APPROVALS_FILE, "approvals.json")
    assert.strictEqual(APPROVALS_SPEC.version, 1)
    assert.strictEqual(APPROVALS_SPEC.mode, 0o600)
    assert.deepStrictEqual(Schema.decodeUnknownSync(ApprovalsFile)(approved), approved)
    assert.throws(() => Schema.decodeUnknownSync(ApprovalsFile)({ version: 2, scripts: {} }))
  })

  it("name the files that changed since, or every file of a script never approved", () => {
    assert.deepStrictEqual(changeSince(approvalOf(approved, "ready"), PULLED), {
      unseen: false,
      files: ["lib/helper.ts", "script.ts"],
    })
    assert.deepStrictEqual(changeSince(undefined, PULLED), {
      unseen: true,
      files: ["lib/helper.ts", "script.json", "script.ts"],
    })
    // A file that went counts as changed.
    assert.deepStrictEqual(
      changeSince(approvalOf(approved, "ready"), [{ path: "script.ts", hash: "t1" }]).files,
      ["script.json"],
    )
  })

  it("say what a save approves beyond what the editor shows, and what of it changed", () => {
    const shown = ["script.json", "script.ts"]
    const folder: ReadonlyArray<FileFingerprint> = [
      { path: "lib/format.ts", hash: "f1" },
      ...PULLED,
    ]
    const since = changeSince(approvalOf(approved, "ready"), folder)
    assert.deepStrictEqual(saveApprovalOf("d", folder, since, shown), {
      digest: "d",
      unseen: false,
      others: [
        { path: "lib/format.ts", changed: true },
        { path: "lib/helper.ts", changed: true },
      ],
    })
    // Approved with them: none changed since.
    const again = withApproval(approved, "ready", {
      digest: digestOfFingerprints(folder),
      files: [...folder],
      at: 2,
    })
    assert.deepStrictEqual(
      saveApprovalOf("d", folder, changeSince(approvalOf(again, "ready"), folder), shown).others,
      [
        { path: "lib/format.ts", changed: false },
        { path: "lib/helper.ts", changed: false },
      ],
    )
    // Never approved: every one is new to me.
    assert.deepStrictEqual(saveApprovalOf("d", PULLED, changeSince(undefined, PULLED), shown), {
      digest: "d",
      unseen: true,
      others: [{ path: "lib/helper.ts", changed: true }],
    })
    // Only what the editor shows: nothing more is approved.
    assert.deepStrictEqual(
      saveApprovalOf("d", SAVED, changeSince(approvalOf(approved, "ready"), SAVED), shown).others,
      [],
    )
  })

  it("list a long change in one line that says how many more there are", () => {
    const many = Array.from({ length: FILES_SHOWN + 3 }, (_, index) => `f${index}.ts`)
    assert.strictEqual(filesLine(["a.ts", "b.ts"]), "a.ts, b.ts")
    assert.isTrue(filesLine(many).endsWith(`f${FILES_SHOWN - 1}.ts, +3`))
  })

  it("draw the card a run alone waits on: what changed, and a link to the editor", () => {
    const changed = changedPreview(
      "ready",
      { unseen: false, files: ["lib/helper.ts", "script.ts"] },
      "/p/scripts/s/ready",
    )
    assert.strictEqual(changed.operation, START_OPERATION)
    assert.deepStrictEqual(changed.label, {
      key: "scripts.guard.changed",
      params: { name: "ready", files: "lib/helper.ts, script.ts" },
    })
    assert.strictEqual(changed.text, "[ready](/p/scripts/s/ready)")
    assert.deepStrictEqual(
      changed.facts.map((fact) => [keyOf(fact.label), fact.value]),
      [["scripts.guard.files", "lib/helper.ts, script.ts"]],
    )
    assert.isNull(changed.target)

    const unseen = changedPreview(
      "ready",
      { unseen: true, files: ["script.json", "script.ts"] },
      "/p/scripts/s/ready",
    )
    assert.strictEqual(keyOf(unseen.label), "scripts.guard.unseen")
  })
})

describe("the approvals, as a file of this machine", () => {
  it.effect("approves nothing until told, then exactly the folder it was given", () =>
    withApprovals((files) =>
      Effect.gen(function* () {
        const approvals = yield* Approvals
        assert.isFalse(yield* approvals.isApproved("ready", SAVED))
        assert.deepStrictEqual(yield* approvals.changeOf("ready", SAVED), {
          unseen: true,
          files: ["script.json", "script.ts"],
        })
        // Reading writes nothing.
        assert.strictEqual(files.writes.size, 0)

        yield* approvals.approve("ready", SAVED)
        assert.isTrue(yield* approvals.isApproved("ready", SAVED))
        assert.isFalse(yield* approvals.isApproved("ready", PULLED))
        assert.isFalse(yield* approvals.isApproved("other", SAVED))
        assert.deepStrictEqual(yield* approvals.changeOf("ready", PULLED), {
          unseen: false,
          files: ["lib/helper.ts", "script.ts"],
        })

        // One file, `approvals.json`: the script, the digest of every file of its folder, when.
        assert.deepStrictEqual([...files.held.keys()], [APPROVALS_FILE])
        const kept = files.held.get(APPROVALS_FILE) as ApprovalsFile
        assert.strictEqual(kept.version, 1)
        assert.strictEqual(kept.scripts.ready?.digest, digestOfFingerprints(SAVED))
        assert.deepStrictEqual(kept.scripts.ready?.files, [...SAVED])
        assert.isNumber(kept.scripts.ready?.at)
      }),
    ),
  )

  it.effect("reads what an earlier run of Daive approved", () =>
    withApprovals(
      () =>
        Effect.gen(function* () {
          const approvals = yield* Approvals
          assert.isTrue(yield* approvals.isApproved("ready", SAVED))
        }),
      {
        [APPROVALS_FILE]: {
          version: 1,
          scripts: {
            ready: { digest: digestOfFingerprints(SAVED), files: [...SAVED], at: 1 },
          },
        },
      },
    ),
  )

  it.effect("approves nothing, and overwrites nothing, when a newer Daive wrote the file", () =>
    Effect.gen(function* () {
      let opened = 0
      const tooNew = PluginFiles.of({
        file: () => {
          opened += 1
          return Effect.fail(new FileTooNew({ path: "/data/approvals.json", found: 2, known: 1 }))
        },
        remove: () => Effect.die("never removed"),
      })
      yield* Effect.gen(function* () {
        const approvals = yield* Approvals
        yield* approvals.approve("ready", SAVED)
        assert.isFalse(yield* approvals.isApproved("ready", SAVED))
        assert.isTrue((yield* approvals.changeOf("ready", SAVED)).unseen)
      }).pipe(
        Effect.provide(Approvals.layer.pipe(Layer.provide(Layer.succeed(PluginFiles, tooNew)))),
      )
      assert.strictEqual(opened, 1)
    }),
  )
})
